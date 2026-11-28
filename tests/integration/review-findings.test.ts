import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { LIMITS, type IncomingEventV1 } from '@morven/domain';
import { processIncomingEvent, type AttachmentLookup } from '../../functions/src/services/ingest';
import { reevaluateAsset } from '../../functions/src/services/projector';
import * as handovers from '../../functions/src/services/handovers';
import * as assets from '../../functions/src/services/assets';
import * as demo from '../../functions/src/services/demo';
import { MorvenError } from '../../functions/src/services/errors';

/**
 * Emulator regressions for the backend review findings, plus delivery-order and
 * concurrency behaviour the first suite did not cover (TRD §17.1, §17.3).
 */
const ORG = 'it_findings';
const TECH = 'f_tech';
const LEAD = 'f_lead';
const SUP = 'f_sup';
const SUP2 = 'f_sup2';
const now = () => new Date().toISOString();
const noAttachments: AttachmentLookup = async () => null;
const T = (hhmm: string) => `2026-11-22T${hhmm}:00+01:00`;

let db: Firestore;
let seq = 0;

function envelope(uid: string, over: Partial<IncomingEventV1>): IncomingEventV1 {
  return {
    schemaVersion: 1,
    clientEventId: over.clientEventId ?? `f_evt_${String(++seq).padStart(4, '0')}`,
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
async function stage(org: string, env: IncomingEventV1) {
  await db.doc(`orgs/${org}/incomingEvents/${env.clientEventId}`).create(env);
  return env.clientEventId;
}
async function submit(uid: string, over: Partial<IncomingEventV1>, org = ORG) {
  const env = envelope(uid, over);
  await stage(org, env);
  const result = await processIncomingEvent(db, org, env.clientEventId, noAttachments, now);
  if (result.status === 'PROCESSED') await reevaluateAsset(db, org, env.assetId, now);
  return result;
}
const claimOver = (assetId: string, text: string, quote: string, observedAt: string): Partial<IncomingEventV1> => ({
  assetId,
  originalText: text,
  observedAt,
  observedAtAuthority: 'USER_ENTERED',
  candidateClaims: [{ claimType: 'RESTORATION_CLAIM', proposedState: 'CLAIMED_RESTORED', assetId, sourceSpan: { start: text.indexOf(quote), end: text.indexOf(quote) + quote.length, exactQuote: quote }, inferenceSource: 'HUMAN_ENTRY', humanConfirmed: true }],
});
const inspection = (assetId: string, status: 'ON' | 'OFF', observedAt: string | null): Partial<IncomingEventV1> => ({
  assetId, sourceType: 'INSPECTION_RECORD', originalText: `Bypass ${status}`, observedAt, observedAtAuthority: observedAt ? 'USER_ENTERED' : 'UNKNOWN', structuredFields: { bypassStatus: status },
});
const test = (assetId: string, result: 'PASS' | 'FAIL', observedAt: string): Partial<IncomingEventV1> => ({
  assetId, sourceType: 'FUNCTIONAL_TEST', originalText: `Test ${result}`, observedAt, observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: result },
});
const asset = async (id: string, org = ORG) => (await db.doc(`orgs/${org}/assets/${id}`).get()).data()!;
const expectCode = async (p: Promise<unknown>, code: string) => {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof MorvenError && e.code === code);
};

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run via `pnpm test:integration` (Firestore emulator required).');
  initializeApp({ projectId: 'demo-morven' }, 'findings');
  db = getFirestore(getApps().find((a) => a.name === 'findings')!);
  db.settings({ ignoreUndefinedProperties: true });
  await db.recursiveDelete(db.doc(`orgs/${ORG}`));
  await demo.seedOrg(db, {
    orgId: ORG,
    name: 'Findings site',
    scenario: 'BASELINE',
    members: [
      { uid: TECH, role: 'TECHNICIAN', displayName: 'Tech', synthetic: true },
      { uid: LEAD, role: 'SHIFT_LEAD', displayName: 'Lead', synthetic: true },
      { uid: SUP, role: 'SUPERVISOR', displayName: 'Sup', synthetic: true },
      { uid: SUP2, role: 'SUPERVISOR', displayName: 'Sup 2', synthetic: true },
      // Author of the seeded claims; needed to withdraw its own claim in finding 3.
      { uid: 'synthetic_technician', role: 'TECHNICIAN', displayName: 'Synthetic Technician', synthetic: true },
    ],
  }, now);
});

afterAll(async () => {
  await Promise.all(getApps().filter((a) => a.name === 'findings').map((a) => deleteApp(a)));
});

describe('delivery order and concurrency', () => {
  it('concurrent duplicate deliveries create one canonical event and one revision', async () => {
    const before = (await asset('FACP-02')).revision as number;
    const id = await stage(ORG, envelope(TECH, { ...claimOver('FACP-02', 'Zone 3 fault cleared', 'Zone 3 fault cleared', T('16:12')), clientEventId: 'f_dup_claim' }));
    const results = await Promise.all([1, 2, 3].map(() => processIncomingEvent(db, ORG, id, noAttachments, now)));
    expect(new Set(results.map((r) => r.status))).toEqual(new Set(['PROCESSED']));
    expect((await db.collection(`orgs/${ORG}/events`).where('clientEventId', '==', id).get()).size).toBe(1);
    expect((await asset('FACP-02')).revision).toBe(before + 1);
  });

  it('concurrent projector runs converge on one check run for the revision', async () => {
    await Promise.all([1, 2, 3].map(() => reevaluateAsset(db, ORG, 'FACP-02', now)));
    const a = await asset('FACP-02');
    expect(a.evaluatedRevision).toBe(a.revision);
    const runs = await db.collection(`orgs/${ORG}/assets/FACP-02/checkRuns`).where('evaluatedAgainstAssetRevision', '==', a.revision).get();
    expect(runs.size).toBe(1);
  });

  it('out-of-order processing gives the same result as in-order (observed time decides)', async () => {
    const off = await stage(ORG, envelope(TECH, inspection('FACP-02', 'OFF', T('16:30'))));
    const pass = await stage(ORG, envelope(TECH, test('FACP-02', 'PASS', T('16:35'))));
    await processIncomingEvent(db, ORG, pass, noAttachments, now);
    await processIncomingEvent(db, ORG, off, noAttachments, now);
    await reevaluateAsset(db, ORG, 'FACP-02', now);
    expect(await asset('FACP-02')).toMatchObject({ checkOutcome: 'PASS', currentState: 'ELIGIBLE_FOR_HUMAN_VERIFICATION' });
  });
});

describe('review findings', () => {
  it('finding 1: an untimed bypass-ON received after the pass blocks the asset', async () => {
    await submit(SUP, inspection('FACP-02', 'ON', null));
    expect(await asset('FACP-02')).toMatchObject({ checkOutcome: 'UNKNOWN' });
  });

  it('finding 2: a technician correction stays pending until a verifier confirms it', async () => {
    const supOn = await submit(SUP, inspection('FACP-02', 'ON', T('16:40')));
    expect((await asset('FACP-02')).checkOutcome).toBe('FAIL');
    // A HUMAN_NOTE may not supersede at all.
    expect(await submit(TECH, { originalText: 'ignore that', supersedesEventId: (supOn as { eventId: string }).eventId })).toMatchObject({ status: 'REJECTED', reasonCode: 'POLICY_REJECTED' });
    const corr = await submit(TECH, { sourceType: 'CORRECTION', originalText: 'That inspection was for zone 4', observedAt: T('16:45'), observedAtAuthority: 'USER_ENTERED', supersedesEventId: (supOn as { eventId: string }).eventId });
    expect(corr.status).toBe('PROCESSED');
    expect((await asset('FACP-02')).checkOutcome).toBe('FAIL');

    const corrId = (corr as { eventId: string }).eventId;
    await expectCode(assets.recordReviewDecision(db, TECH, { orgId: ORG, assetId: 'FACP-02', kind: 'CONFIRM_CORRECTION', reason: 'ok', eventIds: [corrId], idempotencyKey: 'f_conf_x' }, now), 'INSUFFICIENT_ROLE');
    const revBefore = (await asset('FACP-02')).revision as number;
    await assets.recordReviewDecision(db, LEAD, { orgId: ORG, assetId: 'FACP-02', kind: 'CONFIRM_CORRECTION', reason: 'Checked: zone 4 inspection', eventIds: [corrId], idempotencyKey: 'f_conf_1' }, now);
    const after = await asset('FACP-02');
    expect(after.revision).toBe(revBefore + 1);
    // The 16:40 ON is superseded; the untimed ON from finding 1 still blocks.
    expect(after.checkOutcome).toBe('UNKNOWN');
  });

  it('finding 3: withdrawing the claim cannot hide an open fault from the handover', async () => {
    await submit(SUP, test('DOOR-04', 'FAIL', T('15:40')));
    expect((await asset('DOOR-04')).checkOutcome).toBe('FAIL');
    // The seeded claim's own author withdraws it, so the correction is effective.
    const w = await submit('synthetic_technician', { assetId: 'DOOR-04', sourceType: 'CORRECTION', originalText: 'Withdrawing my claim', observedAt: T('15:45'), observedAtAuthority: 'USER_ENTERED', supersedesEventId: 'evt_door04_claim' });
    expect(w.status).toBe('PROCESSED');
    const a = await asset('DOOR-04');
    expect(a).toMatchObject({ checkOutcome: 'FAIL', currentState: 'NEEDS_REVIEW' });
    const run = (await db.doc(`orgs/${ORG}/assets/DOOR-04/checkRuns/${a.latestCheckRunId}`).get()).data()!;
    expect(run).toMatchObject({ restorationClaimEventId: null, explanationCode: 'OPEN_NEGATIVE_EVIDENCE_WITHOUT_CLAIM' });
    const h = await handovers.createHandover(db, LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['DOOR-04'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: 'f_ho_door' }, now);
    expect((await db.collection(`orgs/${ORG}/handovers/${h.handoverId}/actions`).get()).docs.map((d) => d.get('assetId'))).toEqual(['DOOR-04']);
    await expectCode(handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId: h.handoverId, mode: 'CLOSE_VERIFIED', expectedRevision: 1, idempotencyKey: 'f_fin_door' }, now), 'REQUIRED_EVIDENCE_MISSING');
  });

  it('findings 5 and 6: acknowledgments must cover the current check, and summaries follow the asset', async () => {
    const h = await handovers.createHandover(db, LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['GEN-01'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: 'f_ho_gen' }, now);
    const hRef = db.doc(`orgs/${ORG}/handovers/${h.handoverId}`);
    expect((await hRef.get()).get('allChecksPass')).toBe(true);
    let rev = (await handovers.assignAction(db, LEAD, { orgId: ORG, handoverId: h.handoverId, assetId: 'GEN-01', assigneeUid: LEAD, expectedRevision: 1 }, now)).revision;
    const actionId = (await db.collection(`orgs/${ORG}/handovers/${h.handoverId}/actions`).get()).docs[0]!.id;
    rev = (await handovers.acknowledgeAction(db, LEAD, { orgId: ORG, handoverId: h.handoverId, actionId, acceptResponsibility: true, expectedRevision: rev }, now)).revision;

    // New blocker after acknowledgment.
    await submit(SUP, test('GEN-01', 'FAIL', T('15:30')));
    const summary = (await hRef.get()).data()!;
    expect(summary.allChecksPass).toBe(false);
    expect(summary.outstandingAssetIds).toEqual(['GEN-01']);
    expect(summary.staleActionIds).toEqual([actionId]);
    await expectCode(handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId: h.handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: rev, idempotencyKey: 'f_fin_gen_1' }, now), 'UNASSIGNED_OPEN_ACTION');

    // Re-assign refreshes the snapshot; acknowledging it then allows the transfer.
    rev = (await handovers.assignAction(db, LEAD, { orgId: ORG, handoverId: h.handoverId, actionId, assigneeUid: LEAD, expectedRevision: rev }, now)).revision;
    rev = (await handovers.acknowledgeAction(db, LEAD, { orgId: ORG, handoverId: h.handoverId, actionId, acceptResponsibility: true, expectedRevision: rev }, now)).revision;
    const fin = await handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId: h.handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: rev, idempotencyKey: 'f_fin_gen_2' }, now);
    expect(fin.status).toBe('ACKNOWLEDGED_WITH_OPEN_ACTIONS');

    // Finding 11: another supervisor reusing the key is not told it was their finalization.
    await expectCode(handovers.finalizeHandover(db, SUP2, { orgId: ORG, handoverId: h.handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: rev, idempotencyKey: 'f_fin_gen_2' }, now), 'ALREADY_FINALIZED');
    expect((await handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId: h.handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: rev, idempotencyKey: 'f_fin_gen_2' }, now)).replayed).toBe(true);
  });

  it('acknowledging an action whose check changed after assignment is rejected', async () => {
    const h = await handovers.createHandover(db, LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['GEN-01'], outgoingShiftId: 'shift_B', incomingShiftId: 'shift_C', idempotencyKey: 'f_ho_gen_2' }, now);
    const assigned = await handovers.assignAction(db, LEAD, { orgId: ORG, handoverId: h.handoverId, assetId: 'GEN-01', assigneeUid: LEAD, expectedRevision: 1 }, now);
    await submit(SUP, test('GEN-01', 'FAIL', T('15:50')));
    await expectCode(handovers.acknowledgeAction(db, LEAD, { orgId: ORG, handoverId: h.handoverId, actionId: assigned.actionId, acceptResponsibility: true, expectedRevision: assigned.revision }, now), 'CONCURRENT_UPDATE');
  });

  it('finding 8: a clientEventId colliding with a seeded event is rejected, not reported as processed', async () => {
    const org = 'it_findings_collide';
    await db.recursiveDelete(db.doc(`orgs/${org}`));
    await demo.seedOrg(db, { orgId: org, name: 'Collide', scenario: 'FACP02_DISCREPANCY', members: [{ uid: TECH, role: 'TECHNICIAN', displayName: 'Tech', synthetic: true }] }, now);
    const seeded = (await db.doc(`orgs/${org}/events/evt_inspection`).get()).data()!;
    const r = await submit(TECH, { clientEventId: 'inspection', originalText: 'my own note' }, org);
    expect(r).toMatchObject({ status: 'REJECTED', reasonCode: 'POLICY_REJECTED' });
    expect((await db.doc(`orgs/${org}/events/evt_inspection`).get()).data()).toEqual(seeded);
    await db.recursiveDelete(db.doc(`orgs/${org}`));
  });

  it('daily staging cap rejects further submissions as RATE_LIMITED', async () => {
    await db.doc(`orgs/${ORG}/usage/${LEAD}_${now().slice(0, 10)}`).set({ count: LIMITS.stagedEventsPerMemberPerDay });
    expect(await submit(LEAD, { originalText: 'one too many' })).toMatchObject({ status: 'REJECTED', reasonCode: 'RATE_LIMITED' });
  });

  it('finding 10: a demo session with a missing member doc is repaired, not an internal error', async () => {
    const s = await demo.startDemoSession(db, 'f_judge', 'SHIFT_LEAD', 'BASELINE', now);
    await db.doc(`orgs/${s.orgId}/members/f_judge`).delete();
    const again = await demo.startDemoSession(db, 'f_judge', 'SUPERVISOR', 'BASELINE', now);
    expect(again.created).toBe(false);
    expect((await db.doc(`orgs/${s.orgId}/members/f_judge`).get()).data()).toMatchObject({ role: 'SUPERVISOR', active: true });
    await db.recursiveDelete(db.doc(`orgs/${s.orgId}`));
  });
});
