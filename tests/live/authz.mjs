// Live authorization and tenancy (TRD §8.3, §8.4, §13.1, §13.4, §17.3; PRD FR-001, FR-003)
// plus HTTP edge cases, against the deployed API. Demo sessions only offer TECHNICIAN,
// SHIFT_LEAD and SUPERVISOR; ADMIN is covered in the emulator (coverage-gaps.test.ts).
//
//   node tests/live/authz.mjs
//
// Expired-token check: set MORVEN_TOKEN_FILE to a private file path (e.g. in a scratch
// directory). The first run stores a fresh ID token there; a run more than an hour later
// replays it as a genuinely expired token. The file is never printed.
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { API, SITE, call, check, claim, newId, newUser, rawFetch, read, shutdown, skip, submit, wat, writeReport } from './lib.mjs';

const A = await newUser('authz_a');
const B = await newUser('authz_b');
const sa = (await A.call('startDemoSession', { role: 'TECHNICIAN', scenario: 'BASELINE' })).result;
const sb = (await B.call('startDemoSession', { role: 'SUPERVISOR', scenario: 'BASELINE' })).result;
const orgA = sa.orgId;
const created = [orgA, sb.orgId];
const as = async (role) => {
  const r = await A.call('switchDemoRole', { orgId: orgA, role });
  if (r.status !== 200) throw new Error(`switchDemoRole failed ${JSON.stringify(r.body)}`);
};

// --- Role × command matrix (TRD §13.1, BACKEND.md callable table) ----------------
// Each probe is otherwise valid but points at something missing, so an allowed role gets
// a specific non-authorization error (or a harmless result) and a denied role gets 403.
const probes = {
  createHandover: { allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 404, data: (o) => ({ orgId: o, siteId: SITE, assetIds: ['NOPE-1'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: newId('k') }) },
  assignAction: { allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 404, data: (o) => ({ orgId: o, handoverId: 'ho_missing_000', assetId: 'FACP-02', assigneeUid: 'synthetic_shift_lead', expectedRevision: 1 }) },
  acknowledgeAction: { allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 404, data: (o) => ({ orgId: o, handoverId: 'ho_missing_000', actionId: 'act_FACP-02', acceptResponsibility: true, expectedRevision: 1 }) },
  finalizeHandover: { allowed: ['SUPERVISOR'], ok: 404, data: (o) => ({ orgId: o, handoverId: 'ho_missing_000', mode: 'CLOSE_VERIFIED', expectedRevision: 1, idempotencyKey: newId('k') }) },
  recordVerification: { allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 409, data: (o) => ({ orgId: o, assetId: 'FACP-02', expectedCheckRunId: '999_FIRE_PANEL_RESTORE_v1', citedEvidenceIds: ['evt_x'], confirmation: true }) },
  recordReviewDecision: { allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 404, data: (o) => ({ orgId: o, assetId: 'NOPE-1', kind: 'REQUEST_CLARIFICATION', reason: 'probe', eventIds: [], idempotencyKey: newId('k') }) },
  'recordReviewDecision:CONFIRM_CORRECTION': { name: 'recordReviewDecision', allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 404, data: (o) => ({ orgId: o, assetId: 'NOPE-1', kind: 'CONFIRM_CORRECTION', reason: 'probe', eventIds: ['evt_x'], idempotencyKey: newId('k') }) },
  exportEvidenceBundle: { allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 404, data: (o) => ({ orgId: o, handoverId: 'ho_missing_000' }) },
  ingest: { allowed: ['TECHNICIAN', 'SHIFT_LEAD', 'SUPERVISOR'], ok: 200, data: (o) => ({ orgId: o, clientEventId: newId('none') }) },
  sweep: { allowed: ['SHIFT_LEAD', 'SUPERVISOR'], ok: 200, data: (o) => ({ orgId: o }) },
};
const matrix = {};
for (const role of ['TECHNICIAN', 'SHIFT_LEAD', 'SUPERVISOR']) {
  await as(role);
  for (const [key, p] of Object.entries(probes)) {
    const r = await A.call(p.name ?? key, p.data(orgA));
    const allowed = p.allowed.includes(role);
    const ok = allowed ? r.status === p.ok && r.code !== 'INSUFFICIENT_ROLE' : r.status === 403 && r.code === 'INSUFFICIENT_ROLE';
    (matrix[key] ??= {})[role] = `${r.status}${r.code ? ` ${r.code}` : ''}${ok ? '' : ' ✗'}`;
  }
}
const bad = Object.entries(matrix).flatMap(([k, v]) => Object.entries(v).filter(([, x]) => x.endsWith('✗')).map(([r, x]) => `${k}/${r}: ${x}`));
check(['§13.1', '§8.3', 'FR-001', '§17.3'], 'every command enforces the role matrix server-side (10 commands × 3 roles)', bad.length === 0, { bad, matrix });
console.log(JSON.stringify(matrix, null, 1));
skip(['§13.1 ADMIN'], 'ADMIN column', 'demo sessions cannot hold ADMIN; covered in tests/integration/coverage-gaps.test.ts');

// switchDemoRole / requestDemoReset / startDemoSession: any signed-in owner.
const again = await A.call('startDemoSession', { role: 'SHIFT_LEAD', scenario: 'BASELINE' });
check(['§13.5', 'FR-001'], 'startDemoSession is idempotent per user (same org, created: false)', again.status === 200 && again.result?.orgId === orgA && again.result?.created === false, again.body);
const adminRole = await A.call('switchDemoRole', { orgId: orgA, role: 'ADMIN' });
const adminStart = await B.call('startDemoSession', { role: 'ADMIN' });
check(['§13.5', '§13.4'], 'a demo user cannot make themselves ADMIN', adminRole.status === 400 && adminRole.code === 'INVALID_ARGUMENT' && adminStart.status === 400, { adminRole: adminRole.body, adminStart: adminStart.body });

// --- Cross-tenant (FR-003, I-08) ---------------------------------------------------
const cross = {};
for (const [key, p] of Object.entries(probes)) {
  const r = await B.call(p.name ?? key, p.data(orgA));
  cross[key] = `${r.status} ${r.code}`;
}
const sw = await B.call('switchDemoRole', { orgId: orgA, role: 'SUPERVISOR' });
const rs = await B.call('requestDemoReset', { sessionId: sa.sessionId, scenario: 'BASELINE' });
cross.switchDemoRole = `${sw.status} ${sw.code}`;
cross.requestDemoReset = `${rs.status} ${rs.code}`;
const crossOk = Object.entries(cross).every(([k, v]) => (k === 'switchDemoRole' || k === 'requestDemoReset' ? v === '403 NOT_DEMO_SESSION' : v === '403 INSUFFICIENT_ROLE'));
check(['FR-003', 'I-08', '§17.3'], 'a member of org B is denied every command against org A', crossOk, cross);

// A staged event in org A cannot be ingested by B either (and nothing is written).
await as('TECHNICIAN');
const stagedA = await submit(A, orgA, { originalText: 'tenant A note', clientEventId: newId('xt') });
const bIngest = await B.call('ingest', { orgId: orgA, clientEventId: stagedA.env.clientEventId });
check(['FR-003'], 'org B cannot trigger ingestion in org A', bIngest.status === 403 && bIngest.code === 'INSUFFICIENT_ROLE', bIngest.body);

// --- Roles or authors claimed in the payload are ignored (§13.4) -------------------
const claimed = [
  await A.call('finalizeHandover', { ...probes.finalizeHandover.data(orgA), role: 'SUPERVISOR' }),
  await A.call('createHandover', { ...probes.createHandover.data(orgA), actorRole: 'SUPERVISOR' }),
  await A.call('recordVerification', { ...probes.recordVerification.data(orgA), uid: 'synthetic_supervisor' }),
];
const techFinal = await A.call('finalizeHandover', probes.finalizeHandover.data(orgA));
check(['§13.4', '§17.3'], 'payload role/actor/uid fields are rejected (strict schemas) and never grant access', claimed.every((r) => r.status === 400 && r.code === 'INVALID_ARGUMENT') && techFinal.status === 403, { claimed: claimed.map((r) => `${r.status} ${r.code}`), techFinal: techFinal.code });
const ev = await read(A.db, `orgs/${orgA}/events/evt_${stagedA.env.clientEventId}`);
check(['§13.4', 'I-07'], 'the canonical author role comes from membership, not the client', ev?.authorRole === 'TECHNICIAN', ev?.authorRole);

// --- CONFIRM_CORRECTION cannot be confirmed by its own author (FR-051) --------------
{
  // A technician disputes the seeded DOOR-04 claim by synthetic_technician: pending.
  const corrText = 'Previous entry wrong: maglock not yet replaced';
  const corr = await submit(A, orgA, { assetId: 'DOOR-04', sourceType: 'CORRECTION', originalText: corrText, observedAt: wat('15:15'), observedAtAuthority: 'USER_ENTERED', supersedesEventId: 'evt_door04_claim' });
  const corrId = `evt_${corr.env.clientEventId}`;
  const door = await read(A.db, `orgs/${orgA}/assets/DOOR-04`);
  await as('SHIFT_LEAD');
  const self = await A.call('recordReviewDecision', { orgId: orgA, assetId: 'DOOR-04', kind: 'CONFIRM_CORRECTION', reason: 'confirming my own correction', eventIds: [corrId], idempotencyKey: newId('cc') });
  const notCorr = await A.call('recordReviewDecision', { orgId: orgA, assetId: 'DOOR-04', kind: 'CONFIRM_CORRECTION', reason: 'not a correction', eventIds: ['evt_door04_claim'], idempotencyKey: newId('cc') });
  const ghost = await A.call('recordReviewDecision', { orgId: orgA, assetId: 'DOOR-04', kind: 'CONFIRM_CORRECTION', reason: 'invented', eventIds: ['evt_made_up_by_model'], idempotencyKey: newId('cc') });
  const doorAfter = await read(A.db, `orgs/${orgA}/assets/DOOR-04`);
  check(['FR-051', 'finding-2'], 'the correction author cannot confirm it, even after switching to a verifier role', corr.result?.status === 'PROCESSED' && self.status === 400 && self.code === 'INVALID_ARGUMENT' && doorAfter.revision === door.revision, { corr: corr.result?.status, self: self.body });
  check(['FR-051', 'P-010', '§8.4'], 'CONFIRM_CORRECTION of a non-correction or an unknown event is rejected', notCorr.code === 'INVALID_ARGUMENT' && ghost.status === 400 && ghost.code === 'BAD_SOURCE_REFERENCE', { notCorr: notCorr.body, ghost: ghost.body });
}

// --- ID tokens (§8.4 EXPIRED_SESSION, §17.8) -----------------------------------------
{
  const data = probes.ingest.data(orgA);
  const none = await call('ingest', data, null);
  const garbage = await call('ingest', data, 'not-a-jwt');
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const nowS = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: 'https://securetoken.google.com/morven-7e7aa', aud: 'morven-7e7aa', sub: A.uid, user_id: A.uid, iat: nowS, exp: nowS + 3600, auth_time: nowS })}.`;
  const forged = await call('ingest', data, unsigned);
  const tampered = await call('ingest', data, (await A.token()).replace(/\.[^.]+$/, '.AAAA'));
  const basic = await rawFetch('/api/ingest', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic dXNlcjpwYXNz' }, body: JSON.stringify({ data }) });
  const unsignedPadded = await call('ingest', data, `${unsigned}x`);
  const all = [none, garbage, unsignedPadded, tampered, { status: basic.status, code: basic.body?.error?.details?.code }];
  check(['§8.4', 'EXPIRED_SESSION', '§17.8'], 'missing, malformed, unsigned (bad signature), tampered and non-Bearer tokens => 401 EXPIRED_SESSION', all.every((r) => r.status === 401 && r.code === 'EXPIRED_SESSION'), all.map((r) => `${r.status} ${r.code}`));
  // An `alg: none` JWT with an empty signature is stopped by Vercel's edge firewall before it
  // reaches the function: 403 with x-vercel-mitigated: deny, not the app's typed 401.
  const mitigated = forged.headers.get('x-vercel-mitigated');
  check(['§8.4', 'platform'], 'an alg:none JWT is denied (Vercel edge firewall: 403 x-vercel-mitigated=deny, or the app: 401)', (forged.status === 403 && mitigated === 'deny') || (forged.status === 401 && forged.code === 'EXPIRED_SESSION'), { status: forged.status, mitigated, code: forged.code });

  const file = process.env.MORVEN_TOKEN_FILE;
  if (!file) {
    skip(['§17.8 expired token'], 'genuinely expired ID token', 'set MORVEN_TOKEN_FILE to enable');
  } else {
    let old = null;
    try {
      const st = await stat(file);
      if (Date.now() - st.mtimeMs > 65 * 60 * 1000) old = (await readFile(file, 'utf8')).trim();
      else skip(['§17.8 expired token'], 'genuinely expired ID token', `stored token is only ${Math.round((Date.now() - st.mtimeMs) / 60000)} min old; rerun after it is 65+ min old`);
    } catch {
      await writeFile(file, await A.token(), { mode: 0o600 });
      await chmod(file, 0o600);
      skip(['§17.8 expired token'], 'genuinely expired ID token', 'stored a fresh token; rerun in 65+ minutes');
    }
    if (old) {
      const exp = JSON.parse(Buffer.from(old.split('.')[1], 'base64url').toString()).exp;
      const r = await call('ingest', data, old);
      check(['§8.4', 'EXPIRED_SESSION', '§17.8 expired token'], `a real ID token that expired ${Math.round((Date.now() / 1000 - exp) / 60)} min ago => 401 EXPIRED_SESSION`, exp * 1000 < Date.now() && r.status === 401 && r.code === 'EXPIRED_SESSION', `${r.status} ${r.code}`);
    }
  }
}

// --- sweep (BACKEND.md; TRD §11.2 repair) --------------------------------------------
{
  await as('TECHNICIAN');
  const tech = await A.call('sweep', { orgId: orgA });
  await as('SHIFT_LEAD');
  const lead = await A.call('sweep', { orgId: orgA });
  const getNoSecret = await rawFetch('/api/sweep');
  const getWrong = await rawFetch('/api/sweep', { headers: { Authorization: 'Bearer this-is-not-the-cron-secret-000000' } });
  const getUser = await rawFetch('/api/sweep', { headers: { Authorization: `Bearer ${await A.token()}` } });
  check(['sweep', '§13.1'], 'POST sweep: technician 403, shift lead 200 with a complete report', tech.status === 403 && lead.status === 200 && lead.result?.complete === true && lead.result?.failed === 0, { tech: tech.code, lead: lead.result });
  check(['sweep', 'cron'], 'GET /api/sweep without the cron secret (none, wrong, or a user token) => 403', [getNoSecret, getWrong, getUser].every((r) => r.status === 403), [getNoSecret, getWrong, getUser].map((r) => r.status));
}

// --- HTTP edge cases ------------------------------------------------------------------
{
  const tok = await A.token();
  const post = (path, body, headers = {}) => rawFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}`, ...headers }, body });
  const health = await rawFetch('/api/health');
  const unknownGet = await rawFetch('/api/doesNotExist');
  const unknownPost = await post('/api/doesNotExist', '{"data":{}}');
  const nested = await rawFetch('/api/ingest/extra');
  const getOnPost = await rawFetch('/api/createHandover');
  const badJson = await post('/api/ingest', '{"data": ');
  const noData = await post('/api/ingest', '{"payload": {}}');
  const notObject = await post('/api/ingest', '"just a string"');
  const nullData = await post('/api/ingest', '{"data": null}');
  const huge = await post('/api/ingest', JSON.stringify({ data: { orgId: orgA, clientEventId: 'x_huge_000', pad: 'x'.repeat(300 * 1024) } }));
  const preflight = await rawFetch('/api/createHandover', { method: 'OPTIONS', headers: { Origin: 'https://example.test', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type, x-firebase-appcheck' } });
  const errCors = unknownPost.headers.get('access-control-allow-origin');
  const rows = {
    health: [health.status, health.body?.result?.ok],
    unknownGet: [unknownGet.status, unknownGet.body?.error?.status],
    unknownPost: [unknownPost.status, unknownPost.body?.error?.status],
    nested: [nested.status, typeof nested.body === 'object' ? nested.body?.error?.status ?? 'json' : 'non-json'],
    getOnPost: [getOnPost.status, getOnPost.body?.error?.message],
    badJson: [badJson.status, badJson.body?.error?.message],
    noData: [noData.status, noData.body?.error?.message],
    notObject: [notObject.status, notObject.body?.error?.message],
    nullData: [nullData.status, nullData.body?.error?.details?.code],
    huge: [huge.status, huge.body?.error?.message],
    preflight: [preflight.status, preflight.headers.get('access-control-allow-origin'), preflight.headers.get('access-control-allow-methods'), preflight.headers.get('access-control-allow-headers')],
    errorCors: errCors,
    noStore: health.headers.get('cache-control'),
  };
  console.log(JSON.stringify(rows, null, 1));
  check(['/api/health'], 'GET /api/health => 200 {"result":{"ok":true}}, no-store', health.status === 200 && health.body?.result?.ok === true && /no-store/.test(rows.noStore ?? ''), rows.health);
  check(['HTTP 404'], 'unknown route => 404 NOT_FOUND (GET and POST); deeper paths are not routed', unknownGet.status === 404 && unknownGet.body?.error?.status === 'NOT_FOUND' && unknownPost.status === 404 && nested.status === 404, { unknownGet: rows.unknownGet, unknownPost: rows.unknownPost, nested: rows.nested });
  check(['HTTP method'], 'GET on a POST route => 400 INVALID_ARGUMENT ("Use POST", as Firebase callables do)', getOnPost.status === 400 && getOnPost.body?.error?.status === 'INVALID_ARGUMENT', rows.getOnPost);
  check(['HTTP body'], 'malformed JSON, a body without {data} and a non-object body => 400', [badJson, noData, notObject].every((r) => r.status === 400 && r.body?.error?.status === 'INVALID_ARGUMENT'), { badJson: rows.badJson, noData: rows.noData, notObject: rows.notObject });
  check(['HTTP body', '§13.4'], '{"data": null} fails schema validation => 400 INVALID_ARGUMENT', nullData.status === 400 && rows.nullData[1] === 'INVALID_ARGUMENT', rows.nullData);
  check(['HTTP body'], 'a 300 KiB body (over the 256 KiB cap) => 400 "Request too large."', huge.status === 400 && /too large/i.test(huge.body?.error?.message ?? ''), rows.huge);
  check(['CORS'], 'CORS preflight => 204 with allow-origin, POST and the requested headers; errors carry allow-origin too', preflight.status === 204 && rows.preflight[1] === '*' && /POST/.test(rows.preflight[2] ?? '') && /x-firebase-appcheck/i.test(rows.preflight[3] ?? '') && errCors === '*', { preflight: rows.preflight, errCors });
}

// Reset both orgs.
const ra = await A.call('requestDemoReset', { sessionId: sa.sessionId, scenario: 'BASELINE' });
const rb = await B.call('requestDemoReset', { sessionId: sb.sessionId, scenario: 'BASELINE' });
check(['§13.5'], 'both authz orgs reset to BASELINE', ra.status === 200 && rb.status === 200, [ra.status, rb.status]);
await writeReport('authz', { api: API, createdOrgs: created, matrix, crossTenant: cross, finalState: Object.fromEntries(created.map((o) => [o, 'BASELINE (reset)'])) });
await shutdown();
