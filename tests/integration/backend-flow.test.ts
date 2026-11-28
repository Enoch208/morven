import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { IncomingEventV1 } from '@morven/domain';
import { processIncomingEvent, type AttachmentLookup } from '../../functions/src/services/ingest';
import { reevaluateAsset } from '../../functions/src/services/projector';
import * as handovers from '../../functions/src/services/handovers';
import * as assets from '../../functions/src/services/assets';
import * as demo from '../../functions/src/services/demo';
import { exportEvidenceBundle } from '../../functions/src/services/export';
import { MorvenError } from '../../functions/src/services/errors';

/**
 * Staging → canonical ledger → projection → human decisions, against the Firestore
 * emulator (TRD §16 D-01..D-11, §17.2 P-011/P-013..P-016). Run with `pnpm test:integration`.
 */
const ORG = 'it_north_quay';
const TECH = 'it_tech';
const LEAD = 'it_lead';
const SUP = 'it_sup';
const now = () => new Date().toISOString();
const noAttachments: AttachmentLookup = async () => null;
const T = (hhmm: string) => `2026-11-22T${hhmm}:00+01:00`;

let db: Firestore;
let seq = 0;

async function submit(uid: string, over: Partial<IncomingEventV1>) {
  const clientEventId = over.clientEventId ?? `it_evt_${String(++seq).padStart(4, '0')}`;
  const env: IncomingEventV1 = {
    schemaVersion: 1,
    clientEventId,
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
  await db.doc(`orgs/${ORG}/incomingEvents/${clientEventId}`).create(env);
  const result = await processIncomingEvent(db, ORG, clientEventId, noAttachments, now);
  if (result.status === 'PROCESSED') await reevaluateAsset(db, ORG, env.assetId, now);
  return result;
}

const claimNote = (text: string, quote: string, observedAt: string, assetId = 'FACP-02'): Partial<IncomingEventV1> => ({
  assetId,
  originalText: text,
  observedAt,
  observedAtAuthority: 'USER_ENTERED',
  candidateClaims: [
    {
      claimType: 'RESTORATION_CLAIM',
      proposedState: 'CLAIMED_RESTORED',
      assetId,
      sourceSpan: { start: text.indexOf(quote), end: text.indexOf(quote) + quote.length, exactQuote: quote },
      inferenceSource: 'ON_DEVICE',
      humanConfirmed: true,
    },
  ],
});

const asset = async (id: string) => (await db.doc(`orgs/${ORG}/assets/${id}`).get()).data()!;
const expectCode = async (p: Promise<unknown>, code: string) => {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof MorvenError && e.code === code);
};

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run via `pnpm test:integration` (Firestore emulator required).');
  initializeApp({ projectId: 'demo-morven' }, 'it');
  db = getFirestore(getApps().find((a) => a.name === 'it')!);
  db.settings({ ignoreUndefinedProperties: true });
  await db.recursiveDelete(db.doc(`orgs/${ORG}`));
  await demo.seedOrg(
    db,
    {
      orgId: ORG,
      name: 'Integration site',
      scenario: 'BASELINE',
      members: [
        { uid: TECH, role: 'TECHNICIAN', displayName: 'Tech', synthetic: true },
        { uid: LEAD, role: 'SHIFT_LEAD', displayName: 'Lead', synthetic: true },
        { uid: SUP, role: 'SUPERVISOR', displayName: 'Sup', synthetic: true },
      ],
    },
    now,
  );
});

afterAll(async () => {
  await Promise.all(getApps().map((a) => deleteApp(a)));
});

describe('canonical FACP-02 scenario', () => {
  let claimId = '';
  let handoverId = '';

  it('D-01/D-03: a restoration claim is accepted but not verified', async () => {
    const r = await submit(TECH, { ...claimNote('FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.', 'Zone 3 fault cleared', T('16:12')), clientEventId: 'it_claim_0001' });
    expect(r).toMatchObject({ status: 'PROCESSED', eventId: 'evt_it_claim_0001', assetRevision: 1 });
    claimId = 'evt_it_claim_0001';
    const ev = (await db.doc(`orgs/${ORG}/events/${claimId}`).get()).data()!;
    expect(ev.originalText).toBe('FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.');
    expect(ev.authorRole).toBe('TECHNICIAN');
    expect(ev.recordHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await asset('FACP-02')).toMatchObject({ currentState: 'CLAIMED_RESTORED', checkOutcome: 'UNKNOWN', evaluatedRevision: 1 });
  });

  it('P-011: replaying the same staged event creates exactly one canonical record', async () => {
    const again = await processIncomingEvent(db, ORG, 'it_claim_0001', noAttachments, now);
    expect(again).toMatchObject({ status: 'PROCESSED', eventId: claimId, assetRevision: 1 });
    const events = await db.collection(`orgs/${ORG}/events`).where('clientEventId', '==', 'it_claim_0001').get();
    expect(events.size).toBe(1);
    expect((await asset('FACP-02')).revision).toBe(1);
    await reevaluateAsset(db, ORG, 'FACP-02', now);
    // Seeding evaluated revision 0; the claim created revision 1. Replay must not add another.
    const runs = await db.collection(`orgs/${ORG}/assets/FACP-02/checkRuns`).get();
    expect(runs.docs.map((d) => d.get('evaluatedAgainstAssetRevision')).sort()).toEqual([0, 1]);
  });

  it('D-04: a conflicting inspection produces a source-linked FAIL/BLOCKER', async () => {
    const r = await submit(SUP, { sourceType: 'INSPECTION_RECORD', originalText: 'Zone 3 bypass still enabled; no successful restoration test recorded.', observedAt: T('16:18'), observedAtAuthority: 'USER_ENTERED', structuredFields: { bypassStatus: 'ON' } });
    expect(r.status).toBe('PROCESSED');
    const a = await asset('FACP-02');
    expect(a).toMatchObject({ currentState: 'NEEDS_REVIEW', checkOutcome: 'FAIL', checkSeverity: 'BLOCKER' });
    const run = (await db.doc(`orgs/${ORG}/assets/FACP-02/checkRuns/${a.latestCheckRunId}`).get()).data()!;
    expect(run.failedRequirements).toEqual(['BYPASS_OFF_CONFIRMATION']);
    expect(run.sourceEventIds).toContain(claimId);
    for (const id of run.sourceEventIds as string[]) expect((await db.doc(`orgs/${ORG}/events/${id}`).get()).exists).toBe(true);
  });

  it('rejects forged spans, impersonated privileged records and disabled members', async () => {
    const bad = await submit(TECH, { originalText: 'Zone 3 fault cleared', candidateClaims: [{ claimType: 'RESTORATION_CLAIM', proposedState: 'CLAIMED_RESTORED', assetId: 'FACP-02', sourceSpan: { start: 0, end: 6, exactQuote: 'Zone 9' }, inferenceSource: 'IN_CLOUD', humanConfirmed: true }] });
    expect(bad).toMatchObject({ status: 'REJECTED', reasonCode: 'BAD_CLAIM_SPAN' });
    const notePass = await submit(TECH, { originalText: 'test passed', structuredFields: { testResult: 'PASS' } });
    expect(notePass).toMatchObject({ status: 'REJECTED', reasonCode: 'POLICY_REJECTED' });
    await db.doc(`orgs/${ORG}/members/it_gone`).set({ orgId: ORG, memberId: 'it_gone', role: 'TECHNICIAN', active: false, siteIds: ['north_quay'] });
    expect(await submit('it_gone', { originalText: 'late note' })).toMatchObject({ status: 'REJECTED', reasonCode: 'NO_MEMBERSHIP' });
    const processing = (await db.doc(`orgs/${ORG}/processing/${bad.clientEventId}`).get()).data()!;
    expect(processing.status).toBe('REJECTED');
    expect((await asset('FACP-02')).revision).toBe(2);
  });

  it('D-06 / P-013 / P-014 / P-015: transfer of open work is distinct from verified closure', async () => {
    const created = await handovers.createHandover(db, LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['FACP-02', 'GEN-01', 'DOOR-04'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: 'it_handover_1' }, now);
    handoverId = created.handoverId;
    const replay = await handovers.createHandover(db, LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['FACP-02'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: 'it_handover_1' }, now);
    expect(replay).toMatchObject({ handoverId, created: false });
    const actions = (await db.collection(`orgs/${ORG}/handovers/${handoverId}/actions`).get()).docs.map((d) => d.data());
    expect(actions.map((a) => a.assetId).sort()).toEqual(['DOOR-04', 'FACP-02', 'GEN-01']);

    await expectCode(handovers.finalizeHandover(db, TECH, { orgId: ORG, handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: 1, idempotencyKey: 'it_fin_x' }, now), 'INSUFFICIENT_ROLE');
    await expectCode(handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId, mode: 'CLOSE_VERIFIED', expectedRevision: 1, idempotencyKey: 'it_fin_1' }, now), 'REQUIRED_EVIDENCE_MISSING');
    await expectCode(handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: 1, idempotencyKey: 'it_fin_2' }, now), 'UNASSIGNED_OPEN_ACTION');
    await expectCode(handovers.assignAction(db, LEAD, { orgId: ORG, handoverId, actionId: 'act_FACP-02', assigneeUid: TECH, expectedRevision: 1 }, now), 'INVALID_ARGUMENT');

    let rev = 1;
    for (const a of actions) {
      rev = (await handovers.assignAction(db, LEAD, { orgId: ORG, handoverId, actionId: a.actionId, assigneeUid: LEAD, expectedRevision: rev }, now)).revision;
      await expectCode(handovers.acknowledgeAction(db, SUP, { orgId: ORG, handoverId, actionId: a.actionId, acceptResponsibility: true, expectedRevision: rev }, now), 'INSUFFICIENT_ROLE');
      rev = (await handovers.acknowledgeAction(db, LEAD, { orgId: ORG, handoverId, actionId: a.actionId, acceptResponsibility: true, note: 'Will verify bypass and run test', expectedRevision: rev }, now)).revision;
    }
    await expectCode(handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: rev - 1, idempotencyKey: 'it_fin_3' }, now), 'CONCURRENT_UPDATE');
    const fin = await handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: rev, idempotencyKey: 'it_fin_3' }, now);
    expect(fin.status).toBe('ACKNOWLEDGED_WITH_OPEN_ACTIONS');
    const again = await handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId, mode: 'TRANSFER_WITH_OPEN_ACTIONS', expectedRevision: rev, idempotencyKey: 'it_fin_3' }, now);
    expect(again.replayed).toBe(true);
    // Accepting responsibility never verifies equipment (FR-053).
    expect((await asset('FACP-02')).currentState).toBe('NEEDS_REVIEW');
    const decisions = await db.collection(`orgs/${ORG}/handovers/${handoverId}/decisions`).get();
    expect(decisions.size).toBe(1 + actions.length * 2 + 1);
  });

  it('D-08/D-09/D-10: corrective evidence + human verification allow verified closure', async () => {
    await submit(TECH, { sourceType: 'INSPECTION_RECORD', originalText: 'Bypass disabled at panel.', observedAt: T('16:30'), observedAtAuthority: 'USER_ENTERED', structuredFields: { bypassStatus: 'OFF' } });
    await submit(TECH, { sourceType: 'FUNCTIONAL_TEST', originalText: 'Zone 3 restoration test passed.', observedAt: T('16:35'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'PASS', procedureId: 'DEMO-FACP-RESTORE' } });
    await submit(TECH, { assetId: 'DOOR-04', sourceType: 'FUNCTIONAL_TEST', originalText: 'Door open/close cycle test passed.', observedAt: T('15:40'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'PASS' } });

    for (const id of ['FACP-02', 'GEN-01', 'DOOR-04']) {
      const a = await asset(id);
      expect(a.currentState).toBe('ELIGIBLE_FOR_HUMAN_VERIFICATION');
      const run = (await db.doc(`orgs/${ORG}/assets/${id}/checkRuns/${a.latestCheckRunId}`).get()).data()!;
      const qualifying = (run.results as { qualifyingEvidenceIds: string[] }[]).flatMap((x) => x.qualifyingEvidenceIds);
      await expectCode(assets.recordVerification(db, TECH, { orgId: ORG, assetId: id, expectedCheckRunId: a.latestCheckRunId, citedEvidenceIds: qualifying, confirmation: true }, now), 'INSUFFICIENT_ROLE');
      await expectCode(assets.recordVerification(db, LEAD, { orgId: ORG, assetId: id, expectedCheckRunId: a.latestCheckRunId, citedEvidenceIds: ['evt_invented'], confirmation: true }, now), 'BAD_SOURCE_REFERENCE');
      const v = await assets.recordVerification(db, LEAD, { orgId: ORG, assetId: id, expectedCheckRunId: a.latestCheckRunId, citedEvidenceIds: qualifying, confirmation: true }, now);
      expect(v.assetState).toBe('RECORDED_VERIFIED');
    }
    const h2 = await handovers.createHandover(db, LEAD, { orgId: ORG, siteId: 'north_quay', assetIds: ['FACP-02', 'GEN-01', 'DOOR-04'], outgoingShiftId: 'shift_B', incomingShiftId: 'shift_C', idempotencyKey: 'it_handover_2' }, now);
    const fin = await handovers.finalizeHandover(db, SUP, { orgId: ORG, handoverId: h2.handoverId, mode: 'CLOSE_VERIFIED', expectedRevision: 1, idempotencyKey: 'it_fin_close' }, now);
    expect(fin.status).toBe('FINALIZED');
    await expectCode(handovers.assignAction(db, LEAD, { orgId: ORG, handoverId: h2.handoverId, assetId: 'FACP-02', assigneeUid: LEAD, expectedRevision: 2 }, now), 'ALREADY_FINALIZED');
  });

  it('D-11 / P-016: a later failing test reopens the asset and preserves history', async () => {
    const before = await asset('FACP-02');
    await submit(TECH, { sourceType: 'FUNCTIONAL_TEST', originalText: 'Zone 3 detector failed re-test.', observedAt: T('16:40'), observedAtAuthority: 'USER_ENTERED', structuredFields: { testResult: 'FAIL' } });
    const after = await asset('FACP-02');
    expect(after.currentState).toBe('NEEDS_REVIEW');
    expect(after.humanVerification.verificationId).toBe(before.humanVerification.verificationId);
    expect((await db.doc(`orgs/${ORG}/assets/FACP-02/verifications/${before.humanVerification.verificationId}`).get()).exists).toBe(true);
    expect((await db.doc(`orgs/${ORG}/assets/FACP-02/checkRuns/${before.latestCheckRunId}`).get()).data()!.outcome).toBe('PASS');
  });

  it('review decisions are recorded without changing the canonical check', async () => {
    const a = await asset('FACP-02');
    const res = await assets.recordReviewDecision(db, LEAD, { orgId: ORG, assetId: 'FACP-02', kind: 'DISMISS_CANDIDATE', reason: 'Candidate narrative not applicable', eventIds: [claimId], idempotencyKey: 'it_review_1' }, now);
    expect(res.replayed).toBe(false);
    await expectCode(assets.recordReviewDecision(db, LEAD, { orgId: ORG, assetId: 'FACP-02', kind: 'ESCALATE', reason: 'x', eventIds: ['evt_nope'], idempotencyKey: 'it_review_2' }, now), 'BAD_SOURCE_REFERENCE');
    expect((await asset('FACP-02')).checkOutcome).toBe(a.checkOutcome);
  });

  it('exports a redacted, labeled audit bundle', async () => {
    await expectCode(exportEvidenceBundle(db, TECH, ORG, handoverId, now), 'INSUFFICIENT_ROLE');
    const bundle = await exportEvidenceBundle(db, SUP, ORG, handoverId, now);
    expect(bundle.labels.synthetic).toBe('Synthetic demo data');
    expect(bundle.handover.statusLabel).toMatch(/NOT verified/);
    // Review finding 7: no raw UID anywhere, including decision states (LEAD is the assignee).
    const json = JSON.stringify(bundle);
    for (const uid of [TECH, LEAD, SUP]) expect(json).not.toContain(uid);
  });
});

describe('demo sessions', () => {
  it('creates an isolated FACP-02 discrepancy namespace and only the owner can reset it', async () => {
    const s = await demo.startDemoSession(db, 'judge_1', 'SUPERVISOR', 'FACP02_DISCREPANCY', now);
    const facp = (await db.doc(`orgs/${s.orgId}/assets/FACP-02`).get()).data()!;
    expect(facp.checkOutcome).toBe('FAIL');
    expect((await db.doc(`orgs/${s.orgId}/assets/GEN-01`).get()).get('currentState')).toBe('ELIGIBLE_FOR_HUMAN_VERIFICATION');
    await expectCode(demo.requestDemoReset(db, 'judge_2', s.sessionId, 'BASELINE', now), 'NOT_DEMO_SESSION');
    await expectCode(demo.switchDemoRole(db, 'judge_2', s.orgId, 'SUPERVISOR', now), 'NOT_DEMO_SESSION');
    const reset = await demo.requestDemoReset(db, 'judge_1', s.sessionId, 'BASELINE', now);
    expect(reset.status).toBe('RESET');
    expect((await db.doc(`orgs/${s.orgId}/assets/FACP-02`).get()).get('checkOutcome')).toBe('NOT_APPLICABLE');
    await db.recursiveDelete(db.doc(`orgs/${s.orgId}`));
  });
});
