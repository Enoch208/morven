// Live ingestion contract (TRD §8.1, §8.2, §11; PRD FR-020…FR-024, FR-033, FR-045, FR-060)
// and the backend rows of the fault-injection matrix (TRD §17.8) against the deployed API.
// Staging goes through the client SDK under security rules; ingestion through POST /api/ingest.
//
//   node tests/live/ingestion-contract.mjs
import {
  Bytes,
  JPEG,
  PNG,
  SITE,
  attachmentDoc,
  uploadCounted,
  attachmentPath,
  check,
  claim,
  envelope,
  newId,
  newUser,
  read,
  readAll,
  shutdown,
  skip,
  stage,
  submit,
  tryDelete,
  trySet,
  tryUpdate,
  wat,
  writeReport,
} from './lib.mjs';

const U = await newUser('contract');
const s = await U.call('startDemoSession', { role: 'TECHNICIAN', scenario: 'BASELINE' });
const orgId = s.result.orgId;
const created = [orgId];
const asset = (id) => read(U.db, `orgs/${orgId}/assets/${id}`);
const ingest = (clientEventId) => U.call('ingest', { orgId, clientEventId });

/** Expect a REJECTED result with this reason, a matching processing doc and no canonical event. */
async function expectRejected(ids, label, sub, reason, { eventMayExist = false } = {}) {
  const id = sub.env.clientEventId;
  const proc = await read(U.db, `orgs/${orgId}/processing/${id}`);
  const ev = await read(U.db, `orgs/${orgId}/events/evt_${id}`);
  return check(ids, label, sub.staged === 'ALLOWED' && sub.result?.status === 'REJECTED' && sub.result?.reasonCode === reason && proc?.status === 'REJECTED' && proc?.reasonCode === reason && (eventMayExist || ev === null), { staged: sub.staged, result: sub.res?.body, proc, ev: Boolean(ev) });
}

// --- Idempotency (P-011, FR-060, §11.2) ------------------------------------------
const text = 'FACP-02 Zone 3 fault cleared; ready for handover';
const env1 = envelope(U, { originalText: text, observedAt: wat('16:12'), observedAtAuthority: 'USER_ENTERED', candidateClaims: [claim(text, 'Zone 3 fault cleared', 'FACP-02')] });
check(['§11.1'], 'technician stages a well-formed envelope', (await stage(U, orgId, env1)) === 'ALLOWED');
const first = await ingest(env1.clientEventId);
const second = await ingest(env1.clientEventId);
const burst = await Promise.all([1, 2, 3].map(() => ingest(env1.clientEventId)));
const all = [first, second, ...burst].map((r) => r.result);
check(['P-011', 'FR-060', '§11.2'], 'sequential and concurrent replays return the same PROCESSED result', all.every((r) => r?.status === 'PROCESSED' && r.eventId === `evt_${env1.clientEventId}` && r.assetRevision === 1), all.map((r) => r && [r.status, r.assetRevision, r.projection?.created]));
check(['P-011', '§11.4'], 'replays reuse the check run (no duplicate evaluation effect)', all.slice(1).every((r) => r?.projection?.created === false), all.map((r) => r?.projection));
const overwrite = await stage(U, orgId, env1);
const changed = await stage(U, orgId, { ...env1, originalText: 'something else' });
check(['§11.2', 'FR-022'], 're-staging the same clientEventId (same or different payload) is denied', overwrite === 'permission-denied' && changed === 'permission-denied', { overwrite, changed });

// Concurrent *first* delivery: four calls race before any has finished.
const env2 = envelope(U, { assetId: 'GEN-01', originalText: 'GEN-01 visual check, no leaks.', observedAt: wat('14:50'), observedAtAuthority: 'USER_ENTERED' });
const genBefore = await asset('GEN-01');
await stage(U, orgId, env2);
const race = await Promise.all([1, 2, 3, 4].map(() => ingest(env2.clientEventId)));
const genAfter = await asset('GEN-01');
check(['P-011', 'FR-060', '§17.8 duplicate trigger'], 'four racing first deliveries: one canonical event, revision +1 exactly', race.every((r) => r.result?.status === 'PROCESSED' && r.result.assetRevision === genBefore.revision + 1) && genAfter.revision === genBefore.revision + 1 && genAfter.evaluatedRevision === genAfter.revision, { before: genBefore.revision, after: genAfter.revision, results: race.map((r) => r.result?.assetRevision ?? r.body) });

// --- Every reason code (TRD §8.2) ------------------------------------------------
const never = await ingest(newId('never'));
check(['§8.2', 'BAD_SCHEMA'], 'ingesting an ID that was never staged is REJECTED (BAD_SCHEMA) and writes nothing', never.result?.status === 'REJECTED' && never.result?.reasonCode === 'BAD_SCHEMA', never.body);
await expectRejected(['BAD_SCHEMA', '§8.1'], 'observedAt that is not ISO-8601 => BAD_SCHEMA', await submit(U, orgId, { observedAt: 'yesterday afternoon', observedAtAuthority: 'USER_ENTERED' }), 'BAD_SCHEMA');
await expectRejected(['BAD_SCHEMA', '§8.1'], 'a claim with an unknown enum value => BAD_SCHEMA', await submit(U, orgId, { originalText: 'Panel ok', candidateClaims: [{ ...claim('Panel ok', 'Panel ok', 'FACP-02'), claimType: 'VERIFIED' }] }), 'BAD_SCHEMA');
await expectRejected(['INVALID_ASSET', 'FR-010'], 'unknown asset => INVALID_ASSET', await submit(U, orgId, { assetId: 'NOPE-99' }), 'INVALID_ASSET');
await expectRejected(['INVALID_ASSET', 'FR-010'], 'asset on a different site => INVALID_ASSET', await submit(U, orgId, { siteId: 'south_dock' }), 'INVALID_ASSET');

const spanText = 'Zone 3 fault cleared';
await expectRejected(['BAD_CLAIM_SPAN', '§8.1', '§17.3'], 'span that does not match originalText.slice => BAD_CLAIM_SPAN', await submit(U, orgId, { originalText: spanText, candidateClaims: [{ ...claim(spanText, 'Zone 3 fault', 'FACP-02'), sourceSpan: { start: 1, end: 13, exactQuote: 'Zone 3 fault' } }] }), 'BAD_CLAIM_SPAN');
await expectRejected(['BAD_CLAIM_SPAN', '§8.1'], 'claim naming a different asset than the envelope => BAD_CLAIM_SPAN', await submit(U, orgId, { originalText: spanText, candidateClaims: [claim(spanText, spanText, 'GEN-01')] }), 'BAD_CLAIM_SPAN');

// Attachments: path binding, missing uploads and forged types.
{
  const id = newId('wrongpath');
  const otherId = newId('other');
  await uploadCounted(U, attachmentDoc(orgId, otherId, 'p1.jpg'), { authorUid: U.uid, contentType: 'image/jpeg', data: Bytes.fromUint8Array(JPEG()) });
  await expectRejected(['INVALID_EVIDENCE_PATH', 'FR-021'], 'attachment path bound to a different clientEventId => INVALID_EVIDENCE_PATH', await submit(U, orgId, { clientEventId: id, declaredAttachmentPaths: [attachmentPath(orgId, otherId, 'p1.jpg')] }), 'INVALID_EVIDENCE_PATH');
  await expectRejected(['INVALID_EVIDENCE_PATH', 'I-08'], 'attachment path in another org => INVALID_EVIDENCE_PATH', await submit(U, orgId, { declaredAttachmentPaths: [attachmentPath('demo_ds_0000000000000000', 'x_other_01', 'p1.jpg')] }), 'INVALID_EVIDENCE_PATH');
  const forged = newId('forged');
  const w = await uploadCounted(U, attachmentDoc(orgId, forged, 'p1.png'), { authorUid: U.uid, contentType: 'image/png', data: Bytes.fromUint8Array(JPEG()) });
  check(['§17.3'], 'rules accept JPEG bytes declared as .png/image/png (only the server can see the bytes)', w === 'ALLOWED', w);
  await expectRejected(['INVALID_EVIDENCE_PATH', 'FR-021', '§17.3'], 'JPEG bytes declared as PNG => INVALID_EVIDENCE_PATH (magic bytes checked)', await submit(U, orgId, { clientEventId: forged, declaredAttachmentPaths: [attachmentPath(orgId, forged, 'p1.png')] }), 'INVALID_EVIDENCE_PATH');
}
{
  // Interrupted upload (TRD §17.8): declared but never written.
  const id = newId('interrupted');
  const sub = await submit(U, orgId, { clientEventId: id, assetId: 'DOOR-04', originalText: 'Photo of the maglock', declaredAttachmentPaths: [attachmentPath(orgId, id, 'maglock.jpg')] });
  await expectRejected(['MISSING_ATTACHMENT', '§17.8 upload interruption', 'FR-021'], 'declared attachment that was never uploaded => MISSING_ATTACHMENT', sub, 'MISSING_ATTACHMENT');
  const late = await uploadCounted(U, attachmentDoc(orgId, id, 'maglock.jpg'), { authorUid: U.uid, contentType: 'image/jpeg', data: Bytes.fromUint8Array(JPEG()) });
  const again = await ingest(id);
  check(['§8.2', 'BACKEND §7'], 'REJECTED is final: uploading the file afterwards does not revive the same clientEventId', late === 'ALLOWED' && again.result?.status === 'REJECTED' && again.result?.reasonCode === 'MISSING_ATTACHMENT', { late, again: again.body });
  const retryId = newId('retry');
  await uploadCounted(U, attachmentDoc(orgId, retryId, 'maglock.jpg'), { authorUid: U.uid, contentType: 'image/jpeg', data: Bytes.fromUint8Array(JPEG(48)) });
  const retry = await submit(U, orgId, { clientEventId: retryId, assetId: 'DOOR-04', originalText: 'Photo of the maglock', declaredAttachmentPaths: [attachmentPath(orgId, retryId, 'maglock.jpg')] });
  const rev = await read(U.db, `orgs/${orgId}/events/evt_${retryId}`);
  check(['§11.5', 'FR-021'], 'resubmitting under a new clientEventId with the upload done is PROCESSED with server-observed size and MD5', retry.result?.status === 'PROCESSED' && rev?.attachments?.[0]?.size === 48 && rev?.attachments?.[0]?.contentType === 'image/jpeg' && typeof rev?.attachments?.[0]?.md5Hash === 'string', { result: retry.res?.body, attachments: rev?.attachments });
}

// TOO_LARGE: the rules refuse these at staging, before ingestion can see them.
{
  const big = await stage(U, orgId, envelope(U, { originalText: 'x'.repeat(4001) }));
  const claims = await stage(U, orgId, envelope(U, { originalText: 'ok ok', candidateClaims: Array.from({ length: 13 }, () => claim('ok ok', 'ok', 'FACP-02')) }));
  const id = newId('many');
  const files = await stage(U, orgId, envelope(U, { clientEventId: id, declaredAttachmentPaths: [1, 2, 3, 4, 5].map((n) => attachmentPath(orgId, id, `p${n}.jpg`)) }));
  const fat = await uploadCounted(U, attachmentDoc(orgId, newId('fat'), 'p1.jpg'), { authorUid: U.uid, contentType: 'image/jpeg', data: Bytes.fromUint8Array(JPEG(200 * 1024 + 1)) });
  check(['TOO_LARGE', '§17.3', 'FR-021'], 'text > 4000 chars, > 12 claims, > 4 attachments and a 200 KiB + 1 B image (demo-org cap) are denied at staging', [big, claims, files, fat].every((x) => x === 'permission-denied'), { big, claims, files, fat });
  skip(['TOO_LARGE'], 'TOO_LARGE as an ingestion reasonCode', 'unreachable through the client SDK because the rules reject first; exercised with server-staged envelopes in tests/integration/coverage-gaps.test.ts');
}

// POLICY_REJECTED variants.
await expectRejected(['POLICY_REJECTED', 'FR-033', '§8.1'], 'structured fields on a HUMAN_NOTE => POLICY_REJECTED', await submit(U, orgId, { originalText: 'bypass is off', structuredFields: { bypassStatus: 'OFF' } }), 'POLICY_REJECTED');
await expectRejected(['POLICY_REJECTED', '§8.1'], 'a field the asset policy does not recognise (bypassStatus on GEN-01) => POLICY_REJECTED', await submit(U, orgId, { assetId: 'GEN-01', sourceType: 'INSPECTION_RECORD', originalText: 'bypass off', observedAt: wat('14:55'), observedAtAuthority: 'USER_ENTERED', structuredFields: { bypassStatus: 'OFF' } }), 'POLICY_REJECTED');
await expectRejected(['POLICY_REJECTED', 'FR-022'], 'a non-CORRECTION that sets supersedesEventId => POLICY_REJECTED', await submit(U, orgId, { supersedesEventId: `evt_${env1.clientEventId}` }), 'POLICY_REJECTED');
await expectRejected(['POLICY_REJECTED', 'FR-022'], 'a CORRECTION of an event on another asset => POLICY_REJECTED', await submit(U, orgId, { sourceType: 'CORRECTION', originalText: 'correcting', supersedesEventId: 'evt_gen01_claim' }), 'POLICY_REJECTED');
{
  const sub = await submit(U, orgId, { clientEventId: 'gen01_claim', assetId: 'GEN-01', originalText: 'collide' });
  await expectRejected(['POLICY_REJECTED', 'finding-8', '§11.2'], 'clientEventId whose canonical ID collides with a seeded event => POLICY_REJECTED', sub, 'POLICY_REJECTED', { eventMayExist: true });
  const seeded = await read(U.db, `orgs/${orgId}/events/evt_gen01_claim`);
  check(['I-01', 'finding-8'], 'the seeded event is untouched by the collision', seeded?.originalText === 'GEN-01 fuel return line replaced. Generator ready after repair.', seeded?.originalText);
}
skip(['NO_MEMBERSHIP', '§17.3'], 'NO_MEMBERSHIP / disabled member with an earlier staged event', 'no public API can deactivate a member; covered in the emulator (backend-flow, http-api, coverage-gaps)');
skip(['RATE_LIMITED'], 'RATE_LIMITED after 500 staged submissions per member per day', 'would spend ~2,500 Firestore writes; covered in the emulator (review-findings)');

// --- synthetic label (interpretation 10) ----------------------------------------
{
  const t = await submit(U, orgId, { synthetic: true, originalText: 'client says synthetic' });
  const f = await submit(U, orgId, { synthetic: false, originalText: 'client says real' });
  const et = await read(U.db, `orgs/${orgId}/events/evt_${t.env.clientEventId}`);
  const ef = await read(U.db, `orgs/${orgId}/events/evt_${f.env.clientEventId}`);
  check(['interp-10', 'FR-002', 'I-09'], 'a demo tenant stores synthetic: true whatever the client sends', et?.synthetic === true && ef?.synthetic === true, { t: et?.synthetic, f: ef?.synthetic });
}

// --- AI-only claims and structured fields (FR-033, FR-045, §17.3) -------------------
{
  const g0 = await asset('GEN-01');
  const aiText = 'Generator may have a fuel leak again';
  await submit(U, orgId, { assetId: 'GEN-01', originalText: aiText, observedAt: wat('14:58'), observedAtAuthority: 'USER_ENTERED', candidateClaims: [claim(aiText, 'fuel leak', 'GEN-01', 'FAULT_REPORTED', 'FAULT_PRESENT', { inferenceSource: 'ON_DEVICE', humanConfirmed: false })] });
  const g1 = await asset('GEN-01');
  check(['FR-045', 'I-02', 'FR-033'], 'an unconfirmed on-device fault claim is stored but does not change GEN-01 (still PASS)', g0.checkOutcome === 'PASS' && g1.checkOutcome === 'PASS' && g1.revision === g0.revision + 1, { before: g0.checkOutcome, after: g1.checkOutcome });

  const d0 = await asset('DOOR-04');
  const noteText = 'Door test passed, all good';
  await submit(U, orgId, { assetId: 'DOOR-04', originalText: noteText, observedAt: wat('15:20'), observedAtAuthority: 'USER_ENTERED', candidateClaims: [claim(noteText, 'Door test passed', 'DOOR-04', 'TEST_RESULT', 'TEST_PASSED', { inferenceSource: 'IN_CLOUD', humanConfirmed: true })] });
  await submit(U, orgId, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Open/close test PASS', observedAt: wat('15:21'), observedAtAuthority: 'USER_ENTERED', structuredFields: null });
  const d1 = await asset('DOOR-04');
  check(['FR-045', 'FR-033', 'FR-041', '§17.3'], 'a confirmed claim of a pass, or a test record without structured fields, never satisfies the test', d0.checkOutcome === 'UNKNOWN' && d1.checkOutcome === 'UNKNOWN', { before: d0.checkOutcome, after: d1.checkOutcome });

  // A photo alone is never a test (FR-021).
  const pid = newId('photo');
  await uploadCounted(U, attachmentDoc(orgId, pid, 'door.jpg'), { authorUid: U.uid, contentType: 'image/jpeg', data: Bytes.fromUint8Array(JPEG()) });
  const photoText = 'Photo: door closes and latches';
  const photo = await submit(U, orgId, { clientEventId: pid, assetId: 'DOOR-04', originalText: photoText, observedAt: wat('15:22'), observedAtAuthority: 'USER_ENTERED', declaredAttachmentPaths: [attachmentPath(orgId, pid, 'door.jpg')], candidateClaims: [claim(photoText, 'door closes and latches', 'DOOR-04', 'TEST_RESULT', 'TEST_PASSED')] });
  const d2 = await asset('DOOR-04');
  check(['FR-021'], 'a photo with a confirmed "passed" claim is accepted but never counts as a test', photo.result?.status === 'PROCESSED' && d2.checkOutcome === 'UNKNOWN', { result: photo.result?.status, outcome: d2.checkOutcome });
}

// --- Observed vs recorded time (P-005, P-007, P-008, FR-024, FR-042) -------------------
{
  // DOOR-04's seeded restoration claim was observed at 15:10.
  const early = await submit(U, orgId, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Open/close test PASS (from this morning)', observedAt: wat('14:00'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'PASS' } });
  const e = await read(U.db, `orgs/${orgId}/events/evt_${early.env.clientEventId}`);
  let d = await asset('DOOR-04');
  check(['P-005', 'P-007', 'FR-024'], 'a PASS observed before the claim but uploaded now does not satisfy the requirement', early.result?.status === 'PROCESSED' && e?.observedAt === wat('14:00') && e?.recordedAt > '2026-11-28' && d.checkOutcome === 'UNKNOWN', { outcome: d.checkOutcome, observedAt: e?.observedAt, recordedAt: e?.recordedAt });
  await submit(U, orgId, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Open/close test PASS (time not noted)', observedAt: null, observedAtAuthority: 'UNKNOWN', structuredFields: { testResult: 'PASS' } });
  const authUnknown = await submit(U, orgId, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Open/close test PASS (clock unsure)', observedAt: wat('15:40'), observedAtAuthority: 'UNKNOWN', structuredFields: { testResult: 'PASS' } });
  const future = await submit(U, orgId, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Open/close test PASS (device clock ahead)', observedAt: '2027-01-15T10:00:00+01:00', observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'PASS' } });
  d = await asset('DOOR-04');
  const ua = await read(U.db, `orgs/${orgId}/events/evt_${authUnknown.env.clientEventId}`);
  check(['P-008', 'I-05', 'FR-024'], 'PASS with unknown time, UNKNOWN authority or a clock far ahead of receipt stays UNKNOWN (recordedAt is never substituted)', future.result?.status === 'PROCESSED' && ua?.observedAtAuthority === 'UNKNOWN' && d.checkOutcome === 'UNKNOWN', { outcome: d.checkOutcome });
  const good = await submit(U, orgId, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Open/close test PASS after maglock swap', observedAt: wat('15:30'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'PASS' } });
  d = await asset('DOOR-04');
  check(['FR-041', 'P-004'], 'a properly timed PASS after the claim satisfies DOOR-04 => ELIGIBLE', good.result?.status === 'PROCESSED' && d.checkOutcome === 'PASS' && d.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION', { outcome: d.checkOutcome, state: d.currentState });
  const oldFail = await submit(U, orgId, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Old photo log: door failed to latch', observedAt: wat('13:30'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'FAIL' } });
  d = await asset('DOOR-04');
  check(['P-007', 'FR-042', '§10.5'], 'a late-uploaded failure observed before the repair is historical context, not a new failure', oldFail.result?.status === 'PROCESSED' && d.checkOutcome === 'PASS', { outcome: d.checkOutcome });

  const g0 = await asset('GEN-01');
  await submit(U, orgId, { assetId: 'GEN-01', sourceType: 'FUNCTIONAL_TEST', originalText: 'Run test FAIL (time not noted)', observedAt: null, observedAtAuthority: 'UNKNOWN', structuredFields: { testResult: 'FAIL' } });
  const g1 = await asset('GEN-01');
  check(['P-008', 'finding-1', '§10.3'], 'an untimed failing test received after the PASS makes GEN-01 UNKNOWN (claim pending => CLAIMED_RESTORED), never PASS', g0.checkOutcome === 'PASS' && g1.checkOutcome === 'UNKNOWN' && g1.currentState === 'CLAIMED_RESTORED', { before: g0.checkOutcome, after: g1.checkOutcome, state: g1.currentState });
}

// --- Attachment rules (FR-021, §17.3) ---------------------------------------------
{
  const id = newId('att');
  const p = (f) => attachmentDoc(orgId, id, f);
  const ok = { authorUid: U.uid, contentType: 'image/jpeg', data: Bytes.fromUint8Array(JPEG()) };
  const results = {
    jpeg: await uploadCounted(U, p('a.jpg'), ok),
    png: await uploadCounted(U, p('b.png'), { authorUid: U.uid, contentType: 'image/png', data: Bytes.fromUint8Array(PNG()) }),
    maxSize: await uploadCounted(U, p('max.jpg'), { ...ok, data: Bytes.fromUint8Array(JPEG(200 * 1024)) }),
    overSize: await uploadCounted(U, p('over.jpg'), { ...ok, data: Bytes.fromUint8Array(JPEG(200 * 1024 + 1)) }),
    uncounted: await trySet(U.db, p('u.jpg'), ok),
    gif: await uploadCounted(U, p('c.gif'), { authorUid: U.uid, contentType: 'image/gif', data: Bytes.fromUint8Array(JPEG()) }),
    typeMismatch: await uploadCounted(U, p('d.jpg'), { ...ok, contentType: 'image/png' }),
    otherAuthor: await uploadCounted(U, p('e.jpg'), { ...ok, authorUid: 'synthetic_supervisor' }),
    empty: await uploadCounted(U, p('f.jpg'), { ...ok, data: Bytes.fromUint8Array(new Uint8Array(0)) }),
    notBytes: await uploadCounted(U, p('g.jpg'), { ...ok, data: 'ffd8ff' }),
    extraField: await uploadCounted(U, p('h.jpg'), { ...ok, verified: true }),
    badName: await uploadCounted(U, p('../x.jpg'), ok),
    overwrite: await uploadCounted(U, p('a.jpg'), ok),
    update: await tryUpdate(U.db, p('a.jpg'), { contentType: 'image/png' }),
    delete: await tryDelete(U.db, p('a.jpg')),
  };
  const allowed = ['jpeg', 'png', 'maxSize'];
  check(['FR-021', '§17.3', 'I-01'], 'attachments (counted uploads): JPEG/PNG 1 B–200 KiB accepted in demo orgs; over the cap, uncounted, wrong type, mismatch, other author, empty, extra fields, bad names, overwrite, update and delete denied', Object.entries(results).every(([k, v]) => (allowed.includes(k) ? v === 'ALLOWED' : v !== 'ALLOWED')), results);
  const sub = await submit(U, orgId, { clientEventId: id, assetId: 'DOOR-04', originalText: 'Two photos of the door', declaredAttachmentPaths: [attachmentPath(orgId, id, 'a.jpg'), attachmentPath(orgId, id, 'b.png')] });
  const ev = await read(U.db, `orgs/${orgId}/events/evt_${id}`);
  check(['FR-021', 'FR-022'], 'an event with a JPEG and a PNG is PROCESSED and keeps both references', sub.result?.status === 'PROCESSED' && ev?.attachments?.map((x) => x.contentType).join() === 'image/jpeg,image/png', ev?.attachments);
}

// --- incomingEvents are create-only ------------------------------------------------
{
  const p = `orgs/${orgId}/incomingEvents/${env1.clientEventId}`;
  const r = [await tryUpdate(U.db, p, { originalText: 'x' }), await tryDelete(U.db, p)];
  check(['FR-022', '§13.2'], 'staged envelopes cannot be updated or deleted', r.every((x) => x === 'permission-denied'), r);
  const imp = await stage(U, orgId, { ...envelope(U), authorUid: 'synthetic_supervisor' });
  const role = await stage(U, orgId, { ...envelope(U), authorRole: 'SUPERVISOR' });
  check(['§17.3', '§13.4'], 'staging as another author or with a claimed role field is denied', imp === 'permission-denied' && role === 'permission-denied', { imp, role });
}

// --- Ledger integrity after every fault above (TRD §17.8) ---------------------------
{
  const events = await readAll(U.db, `orgs/${orgId}/events`);
  const problems = [];
  for (const id of ['FACP-02', 'GEN-01', 'DOOR-04']) {
    const a = await asset(id);
    const revs = events.filter((e) => e.assetId === id).map((e) => e.assetRevision).sort((x, y) => x - y);
    const contiguous = revs.every((r, i) => r === i + 1);
    if (!contiguous || revs.length !== a.revision || a.evaluatedRevision !== a.revision) problems.push({ id, revs, revision: a.revision, evaluated: a.evaluatedRevision });
    if (a.currentState === 'RECORDED_VERIFIED') problems.push({ id, verified: true });
  }
  const hashes = events.every((e) => /^[0-9a-f]{64}$/.test(e.recordHash));
  check(['§17.8', 'I-01', '§11.4'], 'after duplicates, rejections and interrupted uploads: one event per revision, projections current, nothing verified', problems.length === 0 && hashes, problems);
}

// --- Upload quota (Spark protection): 12 counted photos per member in a demo org ----------
{
  const W = await newUser('quota');
  const ws = await W.call('startDemoSession', { role: 'TECHNICIAN', scenario: 'BASELINE' });
  const wOrg = ws.result.orgId;
  created.push(wOrg);
  const qid = newId('quota');
  const data = { authorUid: W.uid, contentType: 'image/jpeg', data: Bytes.fromUint8Array(JPEG()) };
  const first12 = [];
  for (let n = 1; n <= 12; n++) first12.push(await uploadCounted(W, attachmentDoc(wOrg, qid, `q${n}.jpg`), data));
  const thirteenth = await uploadCounted(W, attachmentDoc(wOrg, qid, 'q13.jpg'), data);
  const counter = await read(W.db, `orgs/${wOrg}/uploadQuota/${W.uid}`);
  const resetAttempt = await trySet(W.db, `orgs/${wOrg}/uploadQuota/${W.uid}`, { count: 0, lastFile: 'x/y.jpg' });
  check(['Spark quota', '§17.3'], 'a member gets exactly 12 counted photo uploads in a demo org; the 13th is denied and the counter cannot be reset', first12.every((x) => x === 'ALLOWED') && thirteenth === 'permission-denied' && counter?.count === 12 && resetAttempt === 'permission-denied', { first12, thirteenth, count: counter?.count, resetAttempt });
  const wr = await W.call('requestDemoReset', { sessionId: ws.result.sessionId, scenario: 'BASELINE' });
  check(['§13.5'], 'quota org reset to BASELINE', wr.status === 200, wr.body);
}

const reset = await U.call('requestDemoReset', { sessionId: s.result.sessionId, scenario: 'BASELINE' });
check(['§13.5'], 'contract org reset to BASELINE', reset.status === 200, reset.body);
await writeReport('ingestion-contract', { createdOrgs: created, finalState: Object.fromEntries(created.map((o) => [o, 'BASELINE (reset)'])) });
await shutdown();
