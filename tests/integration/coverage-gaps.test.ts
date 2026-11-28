import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { IncomingEventV1 } from '@morven/domain';
import { COMMANDS, INGEST_COMMANDS } from '../../functions/src/commands';
import { createRouter, type HttpRequest } from '../../functions/src/http/router';
import * as demo from '../../functions/src/services/demo';
import { sha256Hex } from '../../functions/src/services/ingest-core';

/**
 * Emulator tests for gaps found in the session-4 coverage audit (docs/BACKEND.md "Test
 * report"): site scoping, the ADMIN column and cross-tenant denial for every command,
 * CONFIRM_CORRECTION replay re-evaluation, the tenant-only synthetic label, HMAC export
 * labels, TOO_LARGE / NO_MEMBERSHIP through the HTTP ingest path and demo-quota 429s.
 * Everything goes through the real router and services; only token checks are faked.
 */
const ORG = 'it_gaps';
const REAL = 'it_gaps_real';
const OTHER = 'it_gaps_other';
const TECH = 'g_tech';
const LEAD = 'g_lead';
const SUP = 'g_sup';
const ADMIN = 'g_admin';
const FAR = 'g_far_lead'; // a shift lead assigned only to another site
const GONE = 'g_gone'; // deactivated after staging
const OUT = 'g_outsider'; // member of OTHER only
const now = () => new Date().toISOString();
const T = (hhmm: string) => `2026-11-22T${hhmm}:00+01:00`;
let db: Firestore;
let handle: ReturnType<typeof createRouter>;
let seq = 0;

const call = async (name: string, uid: string | null, data: unknown) => {
  const req: HttpRequest = { method: 'POST', url: `/api/${name}`, headers: uid ? { authorization: `Bearer uid:${uid}` } : {}, body: JSON.stringify({ data }) };
  const res = await handle(req);
  const body = JSON.parse(res.body) as { result?: any; error?: any };
  return { status: res.status, ...body, code: body.error?.details?.code as string | undefined };
};

function envelope(uid: string, over: Partial<IncomingEventV1> = {}): IncomingEventV1 {
  return {
    schemaVersion: 1,
    clientEventId: `g_evt_${String(++seq).padStart(4, '0')}`,
    authorUid: uid,
    assetId: 'FACP-02',
    siteId: 'north_quay',
    sourceType: 'HUMAN_NOTE',
    originalText: 'note',
    observedAt: null,
    observedAtAuthority: 'UNKNOWN',
    declaredAttachmentPaths: [],
    candidateClaims: [],
    structuredFields: null,
    supersedesEventId: null,
    synthetic: true,
    ...over,
  };
}
/** Server-side staging (Admin SDK), so envelopes the rules would refuse can reach ingestion. */
async function stage(org: string, raw: Record<string, unknown>) {
  await db.doc(`orgs/${org}/incomingEvents/${raw.clientEventId as string}`).create(raw);
  return raw.clientEventId as string;
}
async function submit(org: string, uid: string, over: Partial<IncomingEventV1> = {}, caller = uid) {
  const id = await stage(org, envelope(uid, over));
  return (await call('ingest', caller, { orgId: org, clientEventId: id })).result;
}
const member = (uid: string, role: string, siteIds = ['north_quay'], active = true) => ({ orgId: ORG, memberId: uid, role, active, siteIds, displayName: uid, synthetic: true, updatedAt: now() });

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run via `pnpm test:integration`.');
  initializeApp({ projectId: 'demo-morven' }, 'coverage-gaps');
  db = getFirestore(getApps().find((a) => a.name === 'coverage-gaps')!);
  db.settings({ ignoreUndefinedProperties: true });
  for (const o of [ORG, REAL, OTHER]) await db.recursiveDelete(db.doc(`orgs/${o}`));
  await demo.seedOrg(db, {
    orgId: ORG,
    name: 'Gaps site',
    scenario: 'FACP02_DISCREPANCY',
    members: [
      { uid: TECH, role: 'TECHNICIAN', displayName: 'Tech', synthetic: true },
      { uid: LEAD, role: 'SHIFT_LEAD', displayName: 'Lead', synthetic: true },
      { uid: SUP, role: 'SUPERVISOR', displayName: 'Sup', synthetic: true },
      { uid: ADMIN, role: 'ADMIN', displayName: 'Admin', synthetic: true },
      { uid: GONE, role: 'TECHNICIAN', displayName: 'Gone', synthetic: true },
    ],
  }, now);
  await db.doc(`orgs/${ORG}/members/${FAR}`).set(member(FAR, 'SHIFT_LEAD', ['south_dock']));
  await demo.seedOrg(db, { orgId: REAL, name: 'Real tenant', scenario: 'BASELINE', members: [{ uid: TECH, role: 'TECHNICIAN', displayName: 'Tech', synthetic: false }] }, now);
  // A non-demo tenant: the seed helper always writes synthetic: true, so flip it.
  await db.doc(`orgs/${REAL}`).update({ synthetic: false, demo: false });
  await demo.seedOrg(db, { orgId: OTHER, name: 'Other tenant', scenario: 'BASELINE', members: [{ uid: OUT, role: 'SUPERVISOR', displayName: 'Out', synthetic: true }] }, now);
  handle = createRouter({
    db: () => db,
    verify: {
      idToken: async (t) => {
        if (!t.startsWith('uid:')) throw new Error('bad token');
        return { uid: t.slice(4) };
      },
      appCheck: async () => ({}),
    },
    commands: { ...COMMANDS, ...INGEST_COMMANDS },
    now,
    enforceAppCheck: false,
    allowedOrigins: '*',
  });
});

afterAll(async () => {
  await Promise.all(getApps().filter((a) => a.name === 'coverage-gaps').map((a) => deleteApp(a)));
});

/** Otherwise-valid probes that point at missing things: allowed roles get a non-role error. */
const probes = (org: string) => ({
  createHandover: { data: { orgId: org, siteId: 'north_quay', assetIds: ['NOPE-1'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: `k_${++seq}_xx` }, ok: 404 },
  assignAction: { data: { orgId: org, handoverId: 'ho_missing_000', assetId: 'FACP-02', assigneeUid: LEAD, expectedRevision: 1 }, ok: 404 },
  acknowledgeAction: { data: { orgId: org, handoverId: 'ho_missing_000', actionId: 'act_FACP-02', acceptResponsibility: true, expectedRevision: 1 }, ok: 404 },
  finalizeHandover: { data: { orgId: org, handoverId: 'ho_missing_000', mode: 'CLOSE_VERIFIED', expectedRevision: 1, idempotencyKey: `k_${++seq}_xx` }, ok: 404 },
  recordVerification: { data: { orgId: org, assetId: 'FACP-02', expectedCheckRunId: '999_FIRE_PANEL_RESTORE_v1', citedEvidenceIds: ['evt_x'], confirmation: true }, ok: 409 },
  recordReviewDecision: { data: { orgId: org, assetId: 'NOPE-1', kind: 'REQUEST_CLARIFICATION', reason: 'probe', eventIds: [], idempotencyKey: `k_${++seq}_xx` }, ok: 404 },
  exportEvidenceBundle: { data: { orgId: org, handoverId: 'ho_missing_000' }, ok: 404 },
  ingest: { data: { orgId: org, clientEventId: 'g_none_000' }, ok: 200 },
  sweep: { data: { orgId: org }, ok: 200 },
});

describe('authorization matrix (TRD §13.1, §8.3)', () => {
  it('ADMIN may ingest and sweep but cannot run lead/supervisor commands (TRD §8.3 roles)', async () => {
    const allowed = new Set(['ingest', 'sweep']);
    for (const [name, p] of Object.entries(probes(ORG))) {
      const r = await call(name, ADMIN, p.data);
      if (allowed.has(name)) expect([name, r.status]).toEqual([name, p.ok]);
      else expect([name, r.status, r.code]).toEqual([name, 403, 'INSUFFICIENT_ROLE']);
    }
  });

  it('a member of another org is denied every org-scoped command (FR-003)', async () => {
    for (const [name, p] of Object.entries(probes(ORG))) {
      const r = await call(name, OUT, p.data);
      expect([name, r.status, r.code]).toEqual([name, 403, 'INSUFFICIENT_ROLE']);
    }
    expect((await call('switchDemoRole', OUT, { orgId: ORG, role: 'SUPERVISOR' })).code).toBe('NOT_DEMO_SESSION');
  });

  it('unauthenticated calls to every command are 401 EXPIRED_SESSION', async () => {
    for (const name of [...Object.keys(COMMANDS), ...Object.keys(INGEST_COMMANDS)]) {
      const r = await call(name, null, {});
      expect([name, r.status, r.code]).toEqual([name, 401, 'EXPIRED_SESSION']);
    }
  });
});

describe('site scoping (requireSite, TRD §13.4)', () => {
  it('a shift lead assigned to another site is refused on every site-scoped command', async () => {
    // A real handover on north_quay, created by an in-site lead.
    const h = await call('createHandover', LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['FACP-02'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: 'site_scope_h1' });
    expect(h.status).toBe(200);
    const handoverId = h.result.handoverId as string;
    const run = (await db.doc(`orgs/${ORG}/assets/FACP-02`).get()).get('latestCheckRunId');
    const attempts = {
      createHandover: await call('createHandover', FAR, { orgId: ORG, siteId: 'north_quay', assetIds: ['FACP-02'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: 'site_scope_far' }),
      assignAction: await call('assignAction', FAR, { orgId: ORG, handoverId, assetId: 'FACP-02', assigneeUid: LEAD, expectedRevision: 1 }),
      acknowledgeAction: await call('acknowledgeAction', FAR, { orgId: ORG, handoverId, actionId: 'act_FACP-02', acceptResponsibility: true, expectedRevision: 1 }),
      recordVerification: await call('recordVerification', FAR, { orgId: ORG, assetId: 'FACP-02', expectedCheckRunId: run, citedEvidenceIds: ['evt_inspection'], confirmation: true }),
      recordReviewDecision: await call('recordReviewDecision', FAR, { orgId: ORG, assetId: 'FACP-02', kind: 'REQUEST_CLARIFICATION', reason: 'x', eventIds: ['evt_claim'], idempotencyKey: 'site_scope_rv' }),
      exportEvidenceBundle: await call('exportEvidenceBundle', FAR, { orgId: ORG, handoverId }),
    };
    for (const [name, r] of Object.entries(attempts)) {
      expect([name, r.status, r.code, r.error?.details?.siteId]).toEqual([name, 403, 'INSUFFICIENT_ROLE', 'north_quay']);
    }
    // Nothing was written by the refused calls.
    expect((await db.doc(`orgs/${ORG}/handovers/${handoverId}`).get()).get('revision')).toBe(1);
    expect((await db.collection(`orgs/${ORG}/assets/FACP-02/reviews`).get()).size).toBe(0);
  });

  it('a site-scoped author cannot ingest evidence for another site (INVALID_ASSET)', async () => {
    const r = await submit(ORG, FAR, { originalText: 'out of my site' });
    expect(r).toMatchObject({ status: 'REJECTED', reasonCode: 'INVALID_ASSET' });
    expect((await db.doc(`orgs/${ORG}/processing/${r.clientEventId}`).get()).get('detail')).toMatch(/not assigned to this site/);
  });
});

describe('ingestion reason codes through POST /api/ingest', () => {
  it('TOO_LARGE for text, claims and attachment counts the rules would also refuse', async () => {
    const text = 'x'.repeat(4001);
    const claims = Array.from({ length: 13 }, () => ({ claimType: 'OTHER', proposedState: 'UNKNOWN', assetId: 'FACP-02', sourceSpan: { start: 0, end: 1, exactQuote: 'n' }, inferenceSource: 'HUMAN_ENTRY', humanConfirmed: false }));
    const paths = [1, 2, 3, 4, 5].map((n) => `orgs/${ORG}/evidence/g_many_0001/p${n}.jpg`);
    for (const over of [{ originalText: text }, { candidateClaims: claims }, { clientEventId: 'g_many_0001', declaredAttachmentPaths: paths }] as Partial<IncomingEventV1>[]) {
      const r = await submit(ORG, TECH, over);
      expect(r).toMatchObject({ status: 'REJECTED', reasonCode: 'TOO_LARGE' });
      expect((await db.doc(`orgs/${ORG}/processing/${r.clientEventId}`).get()).get('reasonCode')).toBe('TOO_LARGE');
      expect((await db.doc(`orgs/${ORG}/events/evt_${r.clientEventId}`).get()).exists).toBe(false);
    }
  });

  it('NO_MEMBERSHIP: an event staged before its author was deactivated is rejected, even when a lead asks', async () => {
    const id = await stage(ORG, envelope(GONE, { originalText: 'queued before deactivation' }));
    await db.doc(`orgs/${ORG}/members/${GONE}`).update({ active: false });
    const self = await call('ingest', GONE, { orgId: ORG, clientEventId: id });
    expect([self.status, self.code]).toEqual([403, 'INSUFFICIENT_ROLE']);
    const byLead = await call('ingest', LEAD, { orgId: ORG, clientEventId: id });
    expect(byLead.result).toMatchObject({ status: 'REJECTED', reasonCode: 'NO_MEMBERSHIP' });
    expect((await db.doc(`orgs/${ORG}/events/evt_${id}`).get()).exists).toBe(false);
  });
});

describe('tenant-only synthetic label (interpretation 10)', () => {
  it('a real tenant stores synthetic: false even when the client says true; a demo tenant forces true', async () => {
    const real = await submit(REAL, TECH, { synthetic: true, originalText: 'real tenant note' });
    expect(real.status).toBe('PROCESSED');
    expect((await db.doc(`orgs/${REAL}/events/${real.eventId}`).get()).get('synthetic')).toBe(false);
    const fake = await submit(ORG, TECH, { synthetic: false, originalText: 'demo tenant note' });
    expect((await db.doc(`orgs/${ORG}/events/${fake.eventId}`).get()).get('synthetic')).toBe(true);
  });
});

describe('CONFIRM_CORRECTION replay re-evaluation', () => {
  it('a replay finishes the re-evaluation a crashed first attempt left behind', async () => {
    // FACP02_DISCREPANCY: evt_inspection (supervisor, bypass ON) makes FACP-02 FAIL.
    // A technician's correction of it stays pending: it is neither the author nor a verifier.
    const corr = await submit(ORG, TECH, { sourceType: 'CORRECTION', originalText: 'The 16:18 inspection was for zone 4', observedAt: T('16:25'), observedAtAuthority: 'USER_ENTERED', supersedesEventId: 'evt_inspection' });
    expect(corr.status).toBe('PROCESSED');
    let asset = (await db.doc(`orgs/${ORG}/assets/FACP-02`).get()).data()!;
    expect(asset.checkOutcome).toBe('FAIL');

    // Simulate the first CONFIRM_CORRECTION committing (review + revision bump) and the
    // process dying before reevaluateAsset ran.
    const key = 'g_confirm_replay_01';
    const reviewId = `rev_${sha256Hex(`${LEAD}:${key}`).slice(0, 20)}`;
    const bumped = (asset.revision as number) + 1;
    await db.doc(`orgs/${ORG}/assets/FACP-02/reviews/${reviewId}`).create({
      schemaVersion: 1, reviewId, assetId: 'FACP-02', kind: 'CONFIRM_CORRECTION', reason: 'Checked: zone 4', eventIds: [corr.eventId],
      checkRunId: null, priorState: asset.currentState, assetRevision: bumped, actorUid: LEAD, actorRole: 'SHIFT_LEAD', at: now(),
    });
    await db.doc(`orgs/${ORG}/assets/FACP-02`).update({ revision: bumped });

    const replay = await call('recordReviewDecision', LEAD, { orgId: ORG, assetId: 'FACP-02', kind: 'CONFIRM_CORRECTION', reason: 'Checked: zone 4', eventIds: [corr.eventId], idempotencyKey: key });
    expect(replay.status).toBe(200);
    expect(replay.result).toMatchObject({ reviewId, replayed: true });
    asset = (await db.doc(`orgs/${ORG}/assets/FACP-02`).get()).data()!;
    expect(asset.evaluatedRevision).toBe(bumped);
    // The bypass-ON inspection is superseded: claim only => UNKNOWN, no longer FAIL.
    expect(asset.checkOutcome).toBe('UNKNOWN');
    expect((await db.collection(`orgs/${ORG}/assets/FACP-02/reviews`).where('kind', '==', 'CONFIRM_CORRECTION').get()).size).toBe(1);
    // A second replay is a no-op.
    const again = await call('recordReviewDecision', LEAD, { orgId: ORG, assetId: 'FACP-02', kind: 'CONFIRM_CORRECTION', reason: 'Checked: zone 4', eventIds: [corr.eventId], idempotencyKey: key });
    expect(again.result).toMatchObject({ replayed: true });
    expect((await db.doc(`orgs/${ORG}/assets/FACP-02`).get()).get('revision')).toBe(bumped);
  });
});

describe('HMAC export labels (FR-054)', () => {
  it('labels are role#hmac8, stable within a bundle, different across bundles, and not a plain hash of the UID', async () => {
    const h = await call('createHandover', LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['FACP-02', 'DOOR-04'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: 'hmac_labels_h1' });
    const handoverId = h.result.handoverId as string;
    const asg = await call('assignAction', LEAD, { orgId: ORG, handoverId, assetId: 'DOOR-04', assigneeUid: SUP, expectedRevision: h.result.revision });
    await call('acknowledgeAction', SUP, { orgId: ORG, handoverId, actionId: asg.result.actionId, acceptResponsibility: true, expectedRevision: asg.result.revision });
    const one = (await call('exportEvidenceBundle', LEAD, { orgId: ORG, handoverId })).result;
    const two = (await call('exportEvidenceBundle', SUP, { orgId: ORG, handoverId })).result;
    const text = JSON.stringify([one, two]);
    for (const uid of [LEAD, SUP, TECH, 'synthetic_technician', 'synthetic_supervisor']) {
      expect(text).not.toContain(uid);
      for (const digest of [createHash('sha256').update(uid).digest('hex'), createHmac('sha256', '').update(uid).digest('hex')]) {
        expect(text).not.toContain(digest.slice(0, 8));
      }
    }
    const labelRe = /^(TECHNICIAN|SHIFT_LEAD|SUPERVISOR|ADMIN|member)#[0-9a-f]{8}$/;
    const byType = (b: any, t: string) => b.decisions.find((d: any) => d.type === t).actor as string;
    const leadLabel = byType(one, 'HANDOVER_CREATED');
    const supLabel = byType(one, 'ACTION_ACKNOWLEDGED');
    expect(leadLabel).toMatch(/^SHIFT_LEAD#/);
    expect(supLabel).toMatch(/^SUPERVISOR#/);
    expect(leadLabel).not.toBe(supLabel);
    // Stable within one bundle: the assigner and the creator are the same lead.
    expect(byType(one, 'ACTION_ASSIGNED')).toBe(leadLabel);
    const action = one.actions.find((a: any) => a.assetId === 'DOOR-04');
    expect(action.assignee).toBe(supLabel);
    expect(action.acknowledgedBy).toBe(supLabel);
    expect(action.assigneeUid).toBeUndefined();
    // Every evidence author and decision actor is a label.
    const labels = [...one.decisions.map((d: any) => d.actor), ...one.assets.flatMap((a: any) => a.evidence.map((e: any) => e.author))];
    expect(labels.every((l: string) => labelRe.test(l))).toBe(true);
    // Unlinkable across bundles: a fresh key per export.
    expect(byType(two, 'HANDOVER_CREATED')).not.toBe(leadLabel);
    expect(one.labels.synthetic).toBe('Synthetic demo data');
  });
});

describe('demo quotas surface as HTTP 429 (TRD §17.8)', () => {
  it('requestDemoReset beyond the daily cap is 429 RATE_LIMITED and leaves the session intact', async () => {
    const s = await call('startDemoSession', 'g_quota_user', { role: 'TECHNICIAN' });
    expect(s.status).toBe(200);
    const key = `demoReset_${s.result.sessionId}_${now().slice(0, 10)}`;
    await db.doc(`system/${key}`).set({ count: Number(process.env.MORVEN_DEMO_RESETS_PER_DAY ?? 20), updatedAt: now() });
    const r = await call('requestDemoReset', 'g_quota_user', { sessionId: s.result.sessionId, scenario: 'BASELINE' });
    expect([r.status, r.error?.status, r.code]).toEqual([429, 'RESOURCE_EXHAUSTED', 'RATE_LIMITED']);
    expect((await db.doc(`orgs/${s.result.orgId}`).get()).exists).toBe(true);
    await db.recursiveDelete(db.doc(`orgs/${s.result.orgId}`));
    await db.doc(`system/${key}`).delete();
  });
});
