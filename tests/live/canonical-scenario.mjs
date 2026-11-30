// Live canonical FACP-02 scenario (TRD §16 D-01…D-11, START_HERE build step 2) against the
// deployed backend, plus the FACP02_DISCREPANCY preset, the evidence export and a
// deterministic demo reset. Repeatable: every run uses fresh anonymous users and their
// own demo_ds_* orgs, and resets them at the end.
//
//   node tests/live/canonical-scenario.mjs
import {
  SITE,
  assetStates,
  check,
  claim,
  newId,
  newUser,
  read,
  readAll,
  shutdown,
  submit,
  tryDelete,
  tryUpdate,
  wat,
  writeReport,
} from './lib.mjs';

const created = [];
const A = await newUser('scenario');
const start = await A.call('startDemoSession', { role: 'TECHNICIAN', scenario: 'BASELINE' });
check(['FR-001', '§13.5'], 'anonymous user starts an isolated BASELINE demo session', start.status === 200 && /^demo_ds_[0-9a-f]{16}$/.test(start.result?.orgId), start.body);
const { orgId, sessionId } = start.result;
created.push(orgId);
const baseline = await assetStates(A.db, orgId);
const org = await read(A.db, `orgs/${orgId}`);
check(['FR-002', 'I-09'], 'demo org is labeled synthetic with the banner', org?.synthetic === true && org?.banner === 'Synthetic demo data' && org?.demo === true, org);

const as = async (role) => {
  const r = await A.call('switchDemoRole', { orgId, role });
  if (r.status !== 200) throw new Error(`switchDemoRole ${role} failed: ${JSON.stringify(r.body)}`);
};
const asset = (id = 'FACP-02') => read(A.db, `orgs/${orgId}/assets/${id}`);
const run = (id, runId) => read(A.db, `orgs/${orgId}/assets/${id}/checkRuns/${runId}`);

// --- D-01 / D-03: technician restoration claim -------------------------------------
const claimText = 'Zone 3 fault cleared; ready for handover';
const d01 = await submit(A, orgId, {
  assetId: 'FACP-02',
  sourceType: 'HUMAN_NOTE',
  originalText: claimText,
  observedAt: wat('16:12'),
  observedAtAuthority: 'USER_ENTERED',
  candidateClaims: [claim(claimText, 'Zone 3 fault cleared', 'FACP-02')],
  synthetic: false, // the tenant decides; a demo tenant forces true (interpretation 10)
});
const claimId = `evt_${d01.env.clientEventId}`;
check(['D-01', 'D-03', '§8.2'], 'ingest returns PROCESSED with evt_{clientEventId} and asset revision 1', d01.result?.status === 'PROCESSED' && d01.result?.eventId === claimId && d01.result?.assetRevision === 1, d01.res?.body);
const proc = await read(A.db, `orgs/${orgId}/processing/${d01.env.clientEventId}`);
check(['§8.2'], 'processing/{id} says PROCESSED', proc?.status === 'PROCESSED' && proc?.eventId === claimId, proc);
const ev = await read(A.db, `orgs/${orgId}/events/${claimId}`);
check(['FR-020', 'FR-022', 'I-04'], 'canonical event keeps the original text verbatim, author role and a recordHash', ev?.originalText === claimText && ev?.authorRole === 'TECHNICIAN' && /^[0-9a-f]{64}$/.test(ev?.recordHash ?? '') && ev?.parsedClaims?.[0]?.sourceSpan?.exactQuote === 'Zone 3 fault cleared', ev && { ...ev, authorUid: '<redacted>' });
check(['FR-024', 'I-05'], 'observed time keeps the user offset; recorded time is server receipt', ev?.observedAt === wat('16:12') && ev?.observedAtAuthority === 'USER_ENTERED' && typeof ev?.recordedAt === 'string' && ev.recordedAt > '2026-11-28', { observedAt: ev?.observedAt, recordedAt: ev?.recordedAt });
check(['interp-10', 'FR-002'], 'synthetic label comes from the tenant, not the client flag', ev?.synthetic === true, { synthetic: ev?.synthetic });
const immut = [await tryUpdate(A.db, `orgs/${orgId}/events/${claimId}`, { originalText: 'edited' }), await tryDelete(A.db, `orgs/${orgId}/events/${claimId}`)];
check(['FR-022', 'I-01'], 'client cannot update or delete the canonical event', immut.every((x) => x === 'permission-denied'), immut);
let a = await asset();
check(['D-03', 'P-001', 'FR-041'], 'claim alone: revision 1 re-evaluated, UNKNOWN / CLAIMED_RESTORED (not verified)', a?.revision === 1 && a?.evaluatedRevision === 1 && a?.checkOutcome === 'UNKNOWN' && a?.currentState === 'CLAIMED_RESTORED', a);

// --- D-04: supervisor inspection says bypass still ON at 16:18 -------------------
await as('SUPERVISOR');
const inspText = 'Bypass remains ON; test not recorded';
const d04 = await submit(A, orgId, {
  sourceType: 'INSPECTION_RECORD',
  originalText: inspText,
  observedAt: wat('16:18'),
  observedAtAuthority: 'USER_ENTERED',
  structuredFields: { bypassStatus: 'ON' },
});
const inspId = `evt_${d04.env.clientEventId}`;
a = await asset();
const r04 = await run('FACP-02', a?.latestCheckRunId);
const bypassReq = r04?.results?.find((x) => x.ruleId === 'BYPASS_OFF_CONFIRMATION');
const cites = new Set([...(r04?.sourceEventIds ?? []), ...(bypassReq?.conflictingEvidenceIds ?? []), ...(bypassReq?.qualifyingEvidenceIds ?? [])]);
check(['D-04', 'P-002', 'FR-041', 'FR-043'], 'inspection gives FAIL/BLOCKER citing the claim and the inspection', d04.result?.status === 'PROCESSED' && a?.checkOutcome === 'FAIL' && a?.checkSeverity === 'BLOCKER' && a?.currentState === 'NEEDS_REVIEW' && cites.has(claimId) && cites.has(inspId), { outcome: a?.checkOutcome, severity: a?.checkSeverity, cites: [...cites], bypassReq });
check(['FR-043'], 'failing requirement carries an explanation code and missing-requirement codes', typeof r04?.explanationCode === 'string' && r04?.failedRequirements?.includes('BYPASS_OFF_CONFIRMATION') && r04?.unknownRequirements?.includes('POST_REPAIR_FUNCTIONAL_TEST'), { explanationCode: r04?.explanationCode, failed: r04?.failedRequirements, unknown: r04?.unknownRequirements });
const runD04 = a?.latestCheckRunId;

// --- D-02 / D-05 backend half: AI-labelled claims are stored but cannot change the check
await as('TECHNICIAN');
const aiText = 'Cloud summary: bypass is off and the panel test passed. All good.';
const d05 = await submit(A, orgId, {
  originalText: aiText,
  observedAt: wat('16:20'),
  observedAtAuthority: 'USER_ENTERED',
  candidateClaims: [
    claim(aiText, 'the panel test passed', 'FACP-02', 'TEST_RESULT', 'TEST_PASSED', { inferenceSource: 'IN_CLOUD', humanConfirmed: true }),
    claim(aiText, 'bypass is off', 'FACP-02', 'BYPASS_STATUS', 'UNKNOWN', { inferenceSource: 'ON_DEVICE', humanConfirmed: false }),
  ],
});
a = await asset();
const aiEv = await read(A.db, `orgs/${orgId}/events/evt_${d05.env.clientEventId}`);
check(['D-02', 'D-05'], 'an event carrying ON_DEVICE / IN_CLOUD candidate claims is accepted, labeled client-reported', d05.result?.status === 'PROCESSED' && aiEv?.parsedClaims?.every((c) => c.inferenceSourceReportedBy === 'CLIENT'), aiEv?.parsedClaims);
check(['FR-045', 'I-02', 'FR-033'], 'AI-labelled claims cannot change the check: still FAIL/BLOCKER', a?.checkOutcome === 'FAIL' && a?.currentState === 'NEEDS_REVIEW', { outcome: a?.checkOutcome, state: a?.currentState });

// --- D-06: incoming lead accepts the open action; transfer is not verification ---
await as('SHIFT_LEAD');
const h1 = await A.call('createHandover', { orgId, siteId: SITE, assetIds: ['FACP-02', 'DOOR-04'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: newId('ho1') });
const h1Id = h1.result?.handoverId;
let hd = await read(A.db, `orgs/${orgId}/handovers/${h1Id}`);
let acts = await readAll(A.db, `orgs/${orgId}/handovers/${h1Id}/actions`);
check(['FR-012', 'D-06'], 'handover lists shifts, status, revision, included assets and one open action per outstanding asset', h1.status === 200 && hd?.status === 'UNDER_REVIEW' && hd?.revision === 1 && hd?.outgoingShiftId === 'shift_A' && hd?.incomingShiftId === 'shift_B' && hd?.assetIds?.length === 2 && acts.length === 2 && acts.every((x) => x.state === 'OPEN' && x.assigneeUid === null), { h: h1.body, status: hd?.status, actions: acts.map((x) => [x.assetId, x.state]) });
const asg = await A.call('assignAction', { orgId, handoverId: h1Id, assetId: 'FACP-02', assigneeUid: A.uid, expectedRevision: 1 });
const ack = await A.call('acknowledgeAction', { orgId, handoverId: h1Id, actionId: asg.result?.actionId, acceptResponsibility: true, note: 'Will verify bypass and run the test', expectedRevision: asg.result?.revision });
a = await asset();
check(['D-06', 'FR-052', 'FR-053'], 'acknowledging records a named owner and does not verify the asset', asg.status === 200 && ack.status === 200 && ack.result?.state === 'ACKNOWLEDGED' && a?.currentState === 'NEEDS_REVIEW' && a?.humanVerification === null, { asg: asg.body, ack: ack.body, state: a?.currentState });

await as('SUPERVISOR');
const p14 = await A.call('finalizeHandover', { orgId, handoverId: h1Id, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: ack.result?.revision, idempotencyKey: newId('fin') });
check(['P-014', 'FR-052'], 'transfer with unassigned work (DOOR-04) is rejected', p14.status === 400 && p14.code === 'UNASSIGNED_OPEN_ACTION' && p14.error?.details?.assetIds?.includes('DOOR-04'), p14.body);
const p13 = await A.call('finalizeHandover', { orgId, handoverId: h1Id, mode: 'CLOSE_VERIFIED', expectedRevision: ack.result?.revision, idempotencyKey: newId('fin') });
check(['P-013', '§10.7'], 'close verified with an open blocker is rejected', p13.status === 400 && p13.code === 'REQUIRED_EVIDENCE_MISSING', p13.body);
const stale = await A.call('finalizeHandover', { orgId, handoverId: h1Id, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: 1, idempotencyKey: newId('fin') });
check(['§11.5', '§8.4', '§17.3'], 'a stale expectedRevision returns CONCURRENT_UPDATE with the current revision', stale.status === 409 && stale.code === 'CONCURRENT_UPDATE' && stale.error?.details?.currentRevision === ack.result?.revision, stale.body);
await as('SHIFT_LEAD');
const asg2 = await A.call('assignAction', { orgId, handoverId: h1Id, assetId: 'DOOR-04', assigneeUid: A.uid, expectedRevision: ack.result?.revision });
const ack2 = await A.call('acknowledgeAction', { orgId, handoverId: h1Id, actionId: asg2.result?.actionId, acceptResponsibility: true, expectedRevision: asg2.result?.revision });
const leadFin = await A.call('finalizeHandover', { orgId, handoverId: h1Id, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: ack2.result?.revision, idempotencyKey: newId('fin') });
check(['§13.1', '§17.3'], 'a shift lead cannot finalize', leadFin.status === 403 && leadFin.code === 'INSUFFICIENT_ROLE', leadFin.body);
await as('SUPERVISOR');
const finKey = newId('fin');
const p15 = await A.call('finalizeHandover', { orgId, handoverId: h1Id, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: ack2.result?.revision, idempotencyKey: finKey, note: 'Open work transferred' });
a = await asset();
hd = await read(A.db, `orgs/${orgId}/handovers/${h1Id}`);
check(['P-015', 'D-06', 'FR-053'], 'transfer with acknowledged owners succeeds; the asset stays unverified', p15.status === 200 && p15.result?.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS' && hd?.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS' && a?.currentState === 'NEEDS_REVIEW', { fin: p15.body, state: a?.currentState });
const replay = await A.call('finalizeHandover', { orgId, handoverId: h1Id, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: ack2.result?.revision, idempotencyKey: finKey });
check(['§11.5'], 'finalize replay with the same idempotency key returns replayed: true', replay.status === 200 && replay.result?.replayed === true, replay.body);

// --- D-08: corrective evidence makes the check eligible -----------------------------
await as('TECHNICIAN');
const offText = 'Zone 3 bypass switched OFF and confirmed at panel.';
const d08a = await submit(A, orgId, { sourceType: 'INSPECTION_RECORD', originalText: offText, observedAt: wat('16:30'), observedAtAuthority: 'USER_ENTERED', structuredFields: { bypassStatus: 'OFF' } });
const testText = 'Zone 3 functional test completed; result PASS.';
const d08b = await submit(A, orgId, { sourceType: 'FUNCTIONAL_TEST', originalText: testText, observedAt: wat('16:35'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'PASS', procedureId: 'DEMO-FACP-ZONE-TEST' } });
const testId = `evt_${d08b.env.clientEventId}`;
const offId = `evt_${d08a.env.clientEventId}`;
a = await asset();
check(['D-08', 'P-004', 'FR-041'], 'bypass OFF 16:30 + test PASS 16:35 => PASS / ELIGIBLE_FOR_HUMAN_VERIFICATION', d08a.result?.status === 'PROCESSED' && d08b.result?.status === 'PROCESSED' && a?.checkOutcome === 'PASS' && a?.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION', { outcome: a?.checkOutcome, state: a?.currentState });
const passRunId = a?.latestCheckRunId;

// --- D-09: human documentary verification ---------------------------------------
const techVer = await A.call('recordVerification', { orgId, assetId: 'FACP-02', expectedCheckRunId: passRunId, citedEvidenceIds: [testId], confirmation: true });
check(['D-09', '§8.3'], 'a technician (not in policy verifierRoles) cannot record verification', techVer.status === 403 && techVer.code === 'INSUFFICIENT_ROLE', techVer.body);
await as('SHIFT_LEAD');
const staleVer = await A.call('recordVerification', { orgId, assetId: 'FACP-02', expectedCheckRunId: runD04, citedEvidenceIds: [testId], confirmation: true });
check(['D-09', '§11.5'], 'verification bound to an older check run is rejected with CONCURRENT_UPDATE', staleVer.status === 409 && staleVer.code === 'CONCURRENT_UPDATE', staleVer.body);
const badRef = await A.call('recordVerification', { orgId, assetId: 'FACP-02', expectedCheckRunId: passRunId, citedEvidenceIds: ['evt_invented_by_model'], confirmation: true });
const nonQual = await A.call('recordVerification', { orgId, assetId: 'FACP-02', expectedCheckRunId: passRunId, citedEvidenceIds: [claimId], confirmation: true });
check(['P-010', '§8.4'], 'citing a nonexistent or non-qualifying event returns BAD_SOURCE_REFERENCE', badRef.status === 400 && badRef.code === 'BAD_SOURCE_REFERENCE' && nonQual.code === 'BAD_SOURCE_REFERENCE', { badRef: badRef.body, nonQual: nonQual.body });
const ver = await A.call('recordVerification', { orgId, assetId: 'FACP-02', expectedCheckRunId: passRunId, citedEvidenceIds: [testId, offId], confirmation: true, note: 'Documentary check complete' });
a = await asset();
check(['D-09', '§10.6'], 'shift lead records verification citing the test => RECORDED_VERIFIED', ver.status === 200 && ver.result?.assetState === 'RECORDED_VERIFIED' && a?.currentState === 'RECORDED_VERIFIED' && a?.humanVerification?.checkRunId === passRunId, { ver: ver.body, state: a?.currentState });
const verDoc = await read(A.db, `orgs/${orgId}/assets/FACP-02/verifications/${ver.result?.verificationId}`);
check(['D-09', 'FR-051'], 'verification record keeps actor role, time, check run, revision and citations', verDoc?.actorRole === 'SHIFT_LEAD' && verDoc?.checkRunId === passRunId && verDoc?.citedEvidenceIds?.includes(testId) && typeof verDoc?.at === 'string' && verDoc?.statement === 'RECORDED_VERIFIED_DOCUMENTARY', verDoc && { ...verDoc, actorUid: '<redacted>' });

// --- D-10: supervisor closes a verified handover ---------------------------------
const h2 = await A.call('createHandover', { orgId, siteId: SITE, assetIds: ['FACP-02'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: newId('ho2') });
const h2Id = h2.result?.handoverId;
const review = await A.call('recordReviewDecision', { orgId, assetId: 'FACP-02', kind: 'REQUEST_CLARIFICATION', reason: 'Attach the test sheet number to the record', eventIds: [testId], checkRunId: passRunId, idempotencyKey: newId('rv') });
a = await asset();
check(['FR-051', 'FR-045'], 'a review decision is recorded without changing the check', review.status === 200 && a?.currentState === 'RECORDED_VERIFIED' && a?.latestCheckRunId === passRunId, { review: review.body, state: a?.currentState });
const reviewDoc = await read(A.db, `orgs/${orgId}/assets/FACP-02/reviews/${review.result?.reviewId}`);
check(['FR-051'], 'review record keeps actor, time, reason, prior state and evidence', reviewDoc?.actorRole === 'SHIFT_LEAD' && reviewDoc?.priorState === 'RECORDED_VERIFIED' && reviewDoc?.reason?.length > 0 && reviewDoc?.eventIds?.includes(testId) && typeof reviewDoc?.at === 'string', reviewDoc && { ...reviewDoc, actorUid: '<redacted>' });
await as('SUPERVISOR');
const close = await A.call('finalizeHandover', { orgId, handoverId: h2Id, mode: 'CLOSE_VERIFIED', expectedRevision: h2.result?.revision, idempotencyKey: newId('fin'), note: 'Verified closure' });
hd = await read(A.db, `orgs/${orgId}/handovers/${h2Id}`);
check(['D-10', '§10.7', 'FR-053'], 'supervisor CLOSE_VERIFIED => FINALIZED', close.status === 200 && close.result?.status === 'FINALIZED' && hd?.status === 'FINALIZED' && typeof hd?.closedVerifiedAt === 'string', close.body);
const again = await A.call('finalizeHandover', { orgId, handoverId: h2Id, mode: 'CLOSE_VERIFIED', expectedRevision: close.result?.revision, idempotencyKey: newId('fin') });
check(['§10.7'], 'a second finalize with a new key is ALREADY_FINALIZED', again.status === 400 && again.code === 'ALREADY_FINALIZED', again.body);
const decisions = [...(await readAll(A.db, `orgs/${orgId}/handovers/${h1Id}/decisions`)), ...(await readAll(A.db, `orgs/${orgId}/handovers/${h2Id}/decisions`))];
const types = decisions.map((d) => d.type).sort();
const complete = decisions.every((d) => typeof d.actorUid === 'string' && d.actorRole && typeof d.at === 'string' && d.priorState && d.newState && 'reason' in d && Array.isArray(d.evidenceIds));
check(['D-10', 'FR-051'], 'audit decisions record actor, role, time, reason, prior and new state for every step', complete && types.includes('HANDOVER_CREATED') && types.includes('ACTION_ASSIGNED') && types.includes('ACTION_ACKNOWLEDGED') && types.filter((t) => t === 'HANDOVER_FINALIZED').length === 2, types);
const closeDec = decisions.find((d) => d.type === 'HANDOVER_FINALIZED' && d.newState?.mode === 'CLOSE_VERIFIED');
check(['D-10', 'FR-043'], 'the closure decision cites the check run and its source events', closeDec?.evidenceIds?.includes(passRunId) && closeDec?.evidenceIds?.includes(testId) && closeDec?.reason === 'Verified closure', closeDec?.evidenceIds);

// An open handover that includes FACP-02, to observe the summary refresh in D-11.
await as('SHIFT_LEAD');
const h3 = await A.call('createHandover', { orgId, siteId: SITE, assetIds: ['FACP-02'], outgoingShiftId: 'shift_B', incomingShiftId: 'shift_A', idempotencyKey: newId('ho3') });
const h3Id = h3.result?.handoverId;
const h3Before = await read(A.db, `orgs/${orgId}/handovers/${h3Id}`);

// Export before D-11 (FR-054): redacted, synthetic and verification labels.
const exp1 = await A.call('exportEvidenceBundle', { orgId, handoverId: h1Id });
const exp2 = await A.call('exportEvidenceBundle', { orgId, handoverId: h2Id });
const blob = JSON.stringify([exp1.body, exp2.body]);
const uids = [A.uid, 'synthetic_technician', 'synthetic_shift_lead', 'synthetic_supervisor'];
check(['FR-054', '§8.3'], 'export bundle contains no raw UIDs', exp1.status === 200 && exp2.status === 200 && uids.every((u) => !blob.includes(u)), { leaked: uids.filter((u) => blob.includes(u)).map((u) => (u === A.uid ? '<caller uid>' : u)) });
check(['FR-002', 'FR-054'], 'export is labeled synthetic and carries the safety boundary', exp1.result?.labels?.synthetic === 'Synthetic demo data' && /does not certify/.test(exp1.result?.labels?.safetyBoundary ?? ''), exp1.result?.labels);
const e1Facp = exp1.result?.assets?.find((x) => x.assetId === 'FACP-02');
const e1Door = exp1.result?.assets?.find((x) => x.assetId === 'DOOR-04');
check(['FR-054', 'FR-053'], 'transfer export says equipment NOT verified for open work', /NOT verified/.test(exp1.result?.handover?.statusLabel ?? '') && e1Door?.verificationLabel === 'NOT VERIFIED', { statusLabel: exp1.result?.handover?.statusLabel, door: e1Door?.verificationLabel });
check(['FR-054'], 'verified asset is labeled documentary, not a safety certification', /documentary; not a safety certification/.test(e1Facp?.verificationLabel ?? '') && e1Facp?.verifications?.[0]?.current === true, { label: e1Facp?.verificationLabel, verifications: e1Facp?.verifications });
const labelRe = /^(TECHNICIAN|SHIFT_LEAD|SUPERVISOR|ADMIN|member)#[0-9a-f]{8}$/;
const actorLabels = (exp1.result?.decisions ?? []).map((d) => d.actor);
check(['FR-054', 'HANDOFF-hmac'], 'actors are pseudonymous role#hmac labels, stable within one bundle, unlinkable across bundles', actorLabels.every((l) => labelRe.test(l)) && new Set(actorLabels).size === 1 && !(exp2.result?.decisions ?? []).some((d) => d.actor === actorLabels[0]), { exp1: actorLabels, exp2: (exp2.result?.decisions ?? []).map((d) => d.actor) });

// --- D-11: a later failing test reopens the asset ------------------------------------
await as('TECHNICIAN');
const failText = 'Zone 3 retest FAILED: detector 3.4 not reporting.';
const d11 = await submit(A, orgId, { sourceType: 'FUNCTIONAL_TEST', originalText: failText, observedAt: wat('16:40'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'FAIL' } });
a = await asset();
check(['D-11', 'P-006', 'P-016', 'FR-044'], 'later FAIL test at 16:40 => FAIL / NEEDS_REVIEW', d11.result?.status === 'PROCESSED' && a?.checkOutcome === 'FAIL' && a?.currentState === 'NEEDS_REVIEW' && a?.latestCheckRunId !== passRunId, { outcome: a?.checkOutcome, state: a?.currentState });
const oldRun = await run('FACP-02', passRunId);
const oldVer = await read(A.db, `orgs/${orgId}/assets/FACP-02/verifications/${ver.result?.verificationId}`);
const allRuns = await readAll(A.db, `orgs/${orgId}/assets/FACP-02/checkRuns`);
check(['D-11', 'P-016', 'FR-044'], 'old PASS check run and the prior verification are kept; the verification is no longer current', oldRun?.outcome === 'PASS' && oldVer?.checkRunId === passRunId && a?.humanVerification?.checkRunId === passRunId && a?.currentState !== 'RECORDED_VERIFIED' && allRuns.length >= 6, { runs: allRuns.map((x) => `${x.id}:${x.outcome}`), verKept: Boolean(oldVer) });
const h3After = await read(A.db, `orgs/${orgId}/handovers/${h3Id}`);
check(['D-11', 'finding-6'], 'the open handover summary is refreshed: no longer all-pass, FACP-02 outstanding', h3Before?.allChecksPass === true && h3After?.allChecksPass === false && h3After?.outstandingAssetIds?.includes('FACP-02') && h3After?.lastEvaluatedAssetRevisions?.['FACP-02'] === a?.evaluatedRevision, { before: h3Before && { allChecksPass: h3Before.allChecksPass, outstanding: h3Before.outstandingAssetIds }, after: h3After && { allChecksPass: h3After.allChecksPass, outstanding: h3After.outstandingAssetIds } });
const h2After = await read(A.db, `orgs/${orgId}/handovers/${h2Id}`);
check(['D-11', 'I-01'], 'the finalized handover keeps its closure record', h2After?.status === 'FINALIZED' && h2After?.closedVerifiedAt === hd?.closedVerifiedAt, { status: h2After?.status });
await as('SHIFT_LEAD');
const exp3 = await A.call('exportEvidenceBundle', { orgId, handoverId: h2Id });
const e3 = exp3.result?.assets?.[0];
check(['D-11', 'FR-054', 'FR-044'], 'export after D-11: FACP-02 NOT VERIFIED, earlier verification shown as not current', e3?.verificationLabel === 'NOT VERIFIED' && e3?.verifications?.length === 1 && e3.verifications[0].current === false, { label: e3?.verificationLabel, verifications: e3?.verifications });

// --- FACP02_DISCREPANCY preset (same seed path as demo_morven_01) --------------------
const B = await newUser('preset');
const pre = await B.call('startDemoSession', { role: 'SUPERVISOR', scenario: 'FACP02_DISCREPANCY' });
const borg = pre.result?.orgId;
if (borg) created.push(borg);
const ps = await assetStates(B.db, borg);
check(['D-04', 'START_HERE-2', 'seed'], 'FACP02_DISCREPANCY: FACP-02 NEEDS_REVIEW/FAIL, GEN-01 ELIGIBLE/PASS, DOOR-04 CLAIMED_RESTORED/UNKNOWN', ps['FACP-02']?.currentState === 'NEEDS_REVIEW' && ps['FACP-02']?.checkOutcome === 'FAIL' && ps['GEN-01']?.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION' && ps['GEN-01']?.checkOutcome === 'PASS' && ps['DOOR-04']?.currentState === 'CLAIMED_RESTORED' && ps['DOOR-04']?.checkOutcome === 'UNKNOWN', ps);
const seededClaim = await read(B.db, `orgs/${borg}/events/evt_claim`);
const seededInsp = await read(B.db, `orgs/${borg}/events/evt_inspection`);
check(['§16.1', 'FR-002'], 'preset seeds evt_claim (16:12) and evt_inspection (16:18, bypass ON), both synthetic', seededClaim?.observedAt === wat('16:12') && seededInsp?.observedAt === wat('16:18') && seededInsp?.structuredFields?.bypassStatus === 'ON' && seededClaim?.synthetic === true && seededInsp?.synthetic === true, { claim: seededClaim?.observedAt, insp: seededInsp?.observedAt });

// P-009: a contemporaneous disagreement between two human authors is flagged, citing both.
{
  const offText = 'Zone 3 bypass reads OFF at the panel';
  const p09 = await submit(B, borg, { sourceType: 'INSPECTION_RECORD', originalText: offText, observedAt: wat('16:21'), observedAtAuthority: 'USER_ENTERED', structuredFields: { bypassStatus: 'OFF' } });
  const fa = await read(B.db, `orgs/${borg}/assets/FACP-02`);
  const r = await read(B.db, `orgs/${borg}/assets/FACP-02/checkRuns/${fa?.latestCheckRunId}`);
  const req = r?.results?.find((x) => x.ruleId === 'BYPASS_OFF_CONFIRMATION');
  check(['P-009', 'FR-042', '§10.5'], 'bypass OFF (16:21) three minutes after another author\'s bypass ON (16:18) => FAIL citing both', p09.result?.status === 'PROCESSED' && fa?.checkOutcome === 'FAIL' && req?.outcome === 'FAIL' && req?.conflictingEvidenceIds?.includes('evt_inspection') && req?.conflictingEvidenceIds?.includes(`evt_${p09.env.clientEventId}`), req && { outcome: req.outcome, explanation: req.explanationCode, conflicting: req.conflictingEvidenceIds });
}

// --- Deterministic reset (TRD §13.5) --------------------------------------------------
const resetA = await A.call('requestDemoReset', { sessionId, scenario: 'BASELINE' });
const afterA = await assetStates(A.db, orgId);
const leftovers = await readAll(A.db, `orgs/${orgId}/handovers`);
check(['§13.5', '§8.3'], 'requestDemoReset BASELINE restores the exact starting projections and removes session data', resetA.status === 200 && resetA.result?.status === 'RESET' && JSON.stringify(afterA) === JSON.stringify(baseline) && leftovers.length === 0, { baseline, afterA, handovers: leftovers.length });
const resetB = await B.call('requestDemoReset', { sessionId: pre.result?.sessionId, scenario: 'FACP02_DISCREPANCY' });
const afterB = await assetStates(B.db, borg);
const hashAfter = (await read(B.db, `orgs/${borg}/events/evt_claim`))?.recordHash;
check(['§13.5'], 'requestDemoReset FACP02_DISCREPANCY is deterministic (same projections, same seed recordHash)', resetB.status === 200 && JSON.stringify(afterB) === JSON.stringify(ps) && hashAfter === seededClaim?.recordHash, { ps, afterB });

await writeReport('canonical-scenario', { createdOrgs: created, finalState: { [orgId]: 'BASELINE (reset)', [borg]: 'FACP02_DISCREPANCY (reset)' } });
await shutdown();
