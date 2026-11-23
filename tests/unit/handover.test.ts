import { describe, expect, it } from 'vitest';
import type { AssetProjection, HandoverAction, Severity } from '@morven/domain';
import { buildHandoverActions, decideFinalization, type HandoverAssetView } from '@morven/policy';

const projection = (over: Partial<AssetProjection>): AssetProjection => ({
  revision: 3,
  evaluatedRevision: 3,
  lastCanonicalEventId: 'evt_x',
  latestCheckRunId: '3_P_v1',
  checkOutcome: 'PASS',
  checkSeverity: 'INFO',
  unresolvedBlockerCount: 0,
  currentState: 'RECORDED_VERIFIED',
  humanVerification: null,
  ...over,
});

const view = (assetId: string, p: Partial<AssetProjection>, severity: Severity = 'BLOCKER', allowTransfer = true): HandoverAssetView => ({
  assetId,
  projection: projection(p),
  policy: { requiresHumanVerification: true, allowOpenActionTransfer: allowTransfer },
  latestCheck: { checkRunId: `3_${assetId}`, outcome: p.checkOutcome ?? 'PASS', severity, requirementCodes: ['X'] },
});

const verified = view('GEN-01', {});
const blocked = view('FACP-02', { currentState: 'NEEDS_REVIEW', checkOutcome: 'FAIL', unresolvedBlockerCount: 2 });

const acked = (assetId: string, uid = 'lead_1'): HandoverAction => ({
  actionId: `act_${assetId}`,
  handoverId: 'ho_1',
  assetId,
  kind: 'RESOLVE_CHECK',
  checkRunId: '3_P_v1',
  outcomeAtCreation: 'FAIL',
  requirementCodes: [],
  severity: 'BLOCKER',
  transferable: true,
  state: 'ACKNOWLEDGED',
  assigneeUid: uid,
  acknowledgedByUid: uid,
  acknowledgedAt: '2026-11-22T17:05:00+01:00',
  note: null,
});

describe('handover finalization guard (TRD §10.7, §17.2)', () => {
  it('P-013 close verified with an open blocker is rejected', () => {
    const d = decideFinalization('CLOSE_VERIFIED', [verified, blocked], []);
    expect(d).toMatchObject({ allowed: false, code: 'REQUIRED_EVIDENCE_MISSING', assetIds: ['FACP-02'] });
  });

  it('close verified requires a human verification, not just a passing check', () => {
    const eligible = view('DOOR-04', { currentState: 'ELIGIBLE_FOR_HUMAN_VERIFICATION' });
    expect(decideFinalization('CLOSE_VERIFIED', [eligible], []).allowed).toBe(false);
  });

  it('close verified succeeds when every asset is recorded verified', () => {
    expect(decideFinalization('CLOSE_VERIFIED', [verified], [])).toEqual({ allowed: true, outstandingAssetIds: [] });
  });

  it('P-014 transfer with unassigned work is rejected', () => {
    const open: HandoverAction = { ...acked('FACP-02'), state: 'OPEN', assigneeUid: null, acknowledgedByUid: null };
    expect(decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [blocked], [open])).toMatchObject({ allowed: false, code: 'UNASSIGNED_OPEN_ACTION' });
    expect(decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [blocked], [])).toMatchObject({ allowed: false, code: 'UNASSIGNED_OPEN_ACTION' });
  });

  it('transfer is rejected when the assignee has not acknowledged personally', () => {
    const assignedOnly: HandoverAction = { ...acked('FACP-02'), state: 'ASSIGNED', acknowledgedByUid: null };
    expect(decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [blocked], [assignedOnly]).allowed).toBe(false);
  });

  it('P-015 transfer with assigned, acknowledged action succeeds; asset stays unverified', () => {
    const d = decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [verified, blocked], [acked('FACP-02')]);
    expect(d).toEqual({ allowed: true, outstandingAssetIds: ['FACP-02'] });
    expect(blocked.projection.currentState).toBe('NEEDS_REVIEW');
  });

  it('review finding 5: an acknowledgment against an older check run does not cover new blockers', () => {
    const stale = { ...acked('FACP-02'), checkRunId: '2_P_v1' };
    expect(decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [blocked], [stale])).toMatchObject({ allowed: false, code: 'UNASSIGNED_OPEN_ACTION' });
  });

  it('non-transferable critical blockers require escalation', () => {
    const critical = view('FACP-02', { currentState: 'NEEDS_REVIEW', checkOutcome: 'FAIL' }, 'CRITICAL');
    expect(decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [critical], [acked('FACP-02')])).toMatchObject({ code: 'NON_TRANSFERABLE_BLOCKER' });
    const noTransfer = view('FACP-02', { currentState: 'NEEDS_REVIEW', checkOutcome: 'FAIL' }, 'BLOCKER', false);
    expect(decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [noTransfer], [acked('FACP-02')])).toMatchObject({ code: 'NON_TRANSFERABLE_BLOCKER' });
  });

  it('assets still being re-evaluated block both modes with CONCURRENT_UPDATE', () => {
    const stale = view('GEN-01', { revision: 4, evaluatedRevision: 3 });
    expect(decideFinalization('CLOSE_VERIFIED', [stale], [])).toMatchObject({ code: 'CONCURRENT_UPDATE' });
    expect(decideFinalization('TRANSFER_WITH_OPEN_ACTIONS', [stale], [])).toMatchObject({ code: 'CONCURRENT_UPDATE' });
  });

  it('builds one unassigned action per outstanding asset only', () => {
    const noClaim = view('DOOR-04', { currentState: 'UNVERIFIED', checkOutcome: 'NOT_APPLICABLE' });
    const actions = buildHandoverActions('ho_1', [verified, blocked, noClaim]);
    expect(actions.map((a) => a.assetId)).toEqual(['FACP-02']);
    expect(actions[0]).toMatchObject({ actionId: 'act_FACP-02', state: 'OPEN', assigneeUid: null });
  });
});
