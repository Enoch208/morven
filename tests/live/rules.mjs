// Live Firestore security rules (TRD §13.2, §17.3) on the deployed project, through the
// client SDK. Mirrors tests/rules/security-rules.test.ts so a difference between the
// emulator and production would show that the deployed rules are stale.
//
//   node tests/live/rules.mjs
import { anonymousClient, check, newUser, read, shutdown, tryDelete, tryList, tryRead, trySet, tryUpdate, writeReport } from './lib.mjs';

const M = await newUser('rules_member');
const O = await newUser('rules_other');
const sm = (await M.call('startDemoSession', { role: 'TECHNICIAN', scenario: 'FACP02_DISCREPANCY' })).result;
const so = (await O.call('startDemoSession', { role: 'SUPERVISOR', scenario: 'FACP02_DISCREPANCY' })).result;
const org = sm.orgId;
const other = so.orgId;
const created = [org, other];
const DENIED = 'permission-denied';
const ok = (v) => v === 'ALLOWED';

// --- Server-only state: no client writes, whatever the role (I-01, §13.2) ---------
const serverOnly = [
  `orgs/${org}`,
  `orgs/${org}/members/${M.uid}`,
  `orgs/${org}/members/synthetic_supervisor`,
  `orgs/${org}/sites/north_quay`,
  `orgs/${org}/policyVersions/FIRE_PANEL_RESTORE_v1`,
  `orgs/${org}/assets/FACP-02`,
  `orgs/${org}/assets/FACP-02/checkRuns/99_FIRE_PANEL_RESTORE_v1`,
  `orgs/${org}/assets/FACP-02/verifications/ver_x`,
  `orgs/${org}/assets/FACP-02/reviews/rev_x`,
  `orgs/${org}/events/evt_claim`,
  `orgs/${org}/events/evt_client_written`,
  `orgs/${org}/processing/lv_proc_000`,
  `orgs/${org}/handovers/ho_x`,
  `orgs/${org}/handovers/ho_x/actions/act_FACP-02`,
  `orgs/${org}/handovers/ho_x/decisions/dec_0001`,
  `orgs/${org}/usage/${M.uid}_2026-11-28`,
  `orgs/${org}/demoSessions/${sm.sessionId}`,
  `orgs/${org}/unlisted/x`,
  `orgs/demo_ds_ffffffffffffffff`,
  `system/demoSessions_2026-11-28`,
];
const writes = {};
for (const role of ['TECHNICIAN', 'SUPERVISOR']) {
  await M.call('switchDemoRole', { orgId: org, role });
  for (const p of serverOnly) {
    const res = [await trySet(M.db, p, { role: 'ADMIN', active: true, outcome: 'PASS', currentState: 'RECORDED_VERIFIED' }), await tryUpdate(M.db, p, { currentState: 'RECORDED_VERIFIED' }), await tryDelete(M.db, p)];
    if (!res.every((x) => x === DENIED)) writes[`${role} ${p}`] = res;
  }
}
check(['I-01', '§13.2', '§17.3', 'FR-022'], `no client set/update/delete on ${serverOnly.length} server-only paths, as technician or supervisor`, Object.keys(writes).length === 0, writes);
const member = await read(M.db, `orgs/${org}/members/${M.uid}`);
const ev = await read(M.db, `orgs/${org}/events/evt_claim`);
check(['§17.3', '§13.4'], 'self-promotion and ledger edits had no effect', member?.role === 'SUPERVISOR' && ev?.originalText?.startsWith('FACP-02 Zone 3 fault cleared'), { role: member?.role });

// --- Reads inside the tenant ------------------------------------------------------
await M.call('switchDemoRole', { orgId: org, role: 'TECHNICIAN' });
const own = {
  org: await tryRead(M.db, `orgs/${org}`),
  site: await tryRead(M.db, `orgs/${org}/sites/north_quay`),
  policy: await tryRead(M.db, `orgs/${org}/policyVersions/FIRE_PANEL_RESTORE_v1`),
  assets: await tryList(M.db, `orgs/${org}/assets`),
  checkRuns: await tryList(M.db, `orgs/${org}/assets/FACP-02/checkRuns`),
  events: await tryList(M.db, `orgs/${org}/events`),
  handovers: await tryList(M.db, `orgs/${org}/handovers`),
  processing: await tryRead(M.db, `orgs/${org}/processing/none_000`),
  ownMember: await tryRead(M.db, `orgs/${org}/members/${M.uid}`),
  ownDemoSession: await tryRead(M.db, `orgs/${org}/demoSessions/${sm.sessionId}`),
};
check(['FR-001', '§13.2'], 'a member reads their own org, site, policy, assets, check runs, events, handovers, processing and own session', Object.values(own).every(ok), own);
const techRoster = await tryRead(M.db, `orgs/${org}/members/synthetic_supervisor`);
await M.call('switchDemoRole', { orgId: org, role: 'SHIFT_LEAD' });
const leadRoster = await tryRead(M.db, `orgs/${org}/members/synthetic_supervisor`);
check(['§13.2', 'interp-5'], 'technicians read only their own membership; shift leads read the roster', techRoster === DENIED && ok(leadRoster), { techRoster, leadRoster });
const hidden = {
  usageDoc: await tryRead(M.db, `orgs/${org}/usage/${M.uid}_2026-11-28`),
  usageList: await tryList(M.db, `orgs/${org}/usage`),
  demoSessionsList: await tryList(M.db, `orgs/${org}/demoSessions`),
  unlisted: await tryRead(M.db, `orgs/${org}/unlisted/x`),
  system: await tryRead(M.db, 'system/demoSessions_2026-11-28'),
  orgsList: await tryList(M.db, 'orgs'),
};
check(['§13.2', 'BACKEND usage'], 'usage/*, listing demo sessions, unlisted subcollections, system/* and the org list are not readable', Object.values(hidden).every((x) => x === DENIED), hidden);

// --- Other tenants (FR-003, I-08) ----------------------------------------------------
const cross = {
  org: await tryRead(M.db, `orgs/${other}`),
  asset: await tryRead(M.db, `orgs/${other}/assets/FACP-02`),
  assets: await tryList(M.db, `orgs/${other}/assets`),
  events: await tryList(M.db, `orgs/${other}/events`),
  event: await tryRead(M.db, `orgs/${other}/events/evt_claim`),
  checkRuns: await tryList(M.db, `orgs/${other}/assets/FACP-02/checkRuns`),
  handovers: await tryList(M.db, `orgs/${other}/handovers`),
  processing: await tryRead(M.db, `orgs/${other}/processing/none_000`),
  evidence: await tryRead(M.db, `orgs/${other}/evidence/x_event_01/files/a.jpg`),
  members: await tryList(M.db, `orgs/${other}/members`),
  demoSession: await tryRead(M.db, `orgs/${other}/demoSessions/${so.sessionId}`),
  stage: await trySet(M.db, `orgs/${other}/incomingEvents/lv_cross_0001`, { schemaVersion: 1 }),
};
check(['FR-003', 'I-08', '§17.3'], "a member of one demo org can't read or stage anything in another, including its demo session", Object.values(cross).every((x) => x === DENIED), cross);

// --- Unauthenticated and non-member access to the shared demo tenant ------------------
const anon = anonymousClient('rules_anon');
const unauth = {
  demoOrg: await tryRead(anon.db, 'orgs/demo_morven_01'),
  demoAssets: await tryList(anon.db, 'orgs/demo_morven_01/assets'),
  demoEvents: await tryList(anon.db, 'orgs/demo_morven_01/events'),
  sessionOrg: await tryRead(anon.db, `orgs/${org}`),
  sessionAsset: await tryRead(anon.db, `orgs/${org}/assets/FACP-02`),
  orgs: await tryList(anon.db, 'orgs'),
  stage: await trySet(anon.db, `orgs/${org}/incomingEvents/lv_anon_0001`, { schemaVersion: 1 }),
  attach: await trySet(anon.db, `orgs/${org}/evidence/lv_anon_0001/files/a.jpg`, { authorUid: 'x', contentType: 'image/jpeg' }),
};
check(['§17.3', 'FR-001'], 'unauthenticated users read and write nothing (incl. demo_morven_01); unauthenticated writes fail', Object.values(unauth).every((x) => x === DENIED), unauth);
const nonMember = { org: await tryRead(O.db, 'orgs/demo_morven_01'), assets: await tryList(O.db, 'orgs/demo_morven_01/assets') };
check(['FR-003', '§17.3'], 'a signed-in non-member cannot read demo_morven_01', Object.values(nonMember).every((x) => x === DENIED), nonMember);

const r1 = await M.call('requestDemoReset', { sessionId: sm.sessionId, scenario: 'FACP02_DISCREPANCY' });
const r2 = await O.call('requestDemoReset', { sessionId: so.sessionId, scenario: 'FACP02_DISCREPANCY' });
check(['§13.5'], 'rules orgs reset to FACP02_DISCREPANCY', r1.status === 200 && r2.status === 200, [r1.status, r2.status]);
await writeReport('rules', { createdOrgs: created, finalState: Object.fromEntries(created.map((o) => [o, 'FACP02_DISCREPANCY (reset)'])) });
await shutdown();
