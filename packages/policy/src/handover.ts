import type {
  AssetProjection,
  CheckOutcome,
  FinalizationMode,
  HandoverAction,
  MorvenErrorCode,
  PolicyVersion,
  Severity,
} from '@morven/domain';

/** Snapshot of one included asset as read inside the finalize transaction. */
export type HandoverAssetView = {
  assetId: string;
  projection: AssetProjection;
  policy: Pick<PolicyVersion, 'requiresHumanVerification' | 'allowOpenActionTransfer'>;
  latestCheck: { checkRunId: string; outcome: CheckOutcome; severity: Severity; requirementCodes: string[] } | null;
};

export type FinalizeDecision =
  | { allowed: true; outstandingAssetIds: string[] }
  | { allowed: false; code: MorvenErrorCode; message: string; assetIds: string[] };

/** True when the asset still carries unresolved work at handover time. */
export function isOutstanding(a: HandoverAssetView): boolean {
  const s = a.projection.currentState;
  if (s === 'RECORDED_VERIFIED') return false;
  if (s === 'UNVERIFIED' && (a.projection.checkOutcome === 'NOT_APPLICABLE' || a.projection.checkOutcome === null)) {
    // No restoration claim is being transferred for this asset.
    return false;
  }
  if (s === 'ELIGIBLE_FOR_HUMAN_VERIFICATION' && !a.policy.requiresHumanVerification) return false;
  return true;
}

/**
 * Server-side finalization guard (TRD §10.7, §10.8). Evaluated inside the command's
 * transaction against current revisions. Any client-side copy is UX only.
 */
export function decideFinalization(
  mode: FinalizationMode,
  assets: readonly HandoverAssetView[],
  actions: readonly HandoverAction[],
): FinalizeDecision {
  const rechecking = assets.filter((a) => a.projection.revision !== a.projection.evaluatedRevision);
  if (rechecking.length > 0) {
    return {
      allowed: false,
      code: 'CONCURRENT_UPDATE',
      message: 'New evidence is still being evaluated for one or more assets. Review the latest evidence and try again.',
      assetIds: rechecking.map((a) => a.assetId),
    };
  }
  const outstanding = assets.filter(isOutstanding);

  if (mode === 'CLOSE_VERIFIED') {
    if (outstanding.length > 0) {
      return {
        allowed: false,
        code: 'REQUIRED_EVIDENCE_MISSING',
        message: 'Verified closure requires every included asset to have a current passing check and a recorded human verification.',
        assetIds: outstanding.map((a) => a.assetId),
      };
    }
    return { allowed: true, outstandingAssetIds: [] };
  }

  // TRANSFER_WITH_OPEN_ACTIONS
  const nonTransferable = outstanding.filter(
    (a) => !a.policy.allowOpenActionTransfer || a.latestCheck?.severity === 'CRITICAL',
  );
  if (nonTransferable.length > 0) {
    return {
      allowed: false,
      code: 'NON_TRANSFERABLE_BLOCKER',
      message: 'Policy does not permit transferring these blockers. Escalate instead.',
      assetIds: nonTransferable.map((a) => a.assetId),
    };
  }
  // The incoming owner must have acknowledged the asset's *current* check run, not an
  // older one: new blockers after acknowledgment require a fresh assignment (finding 5).
  const unowned = outstanding.filter((a) => {
    const action = actions.find((x) => x.assetId === a.assetId && x.state !== 'RESOLVED');
    return (
      !action ||
      !action.assigneeUid ||
      action.state !== 'ACKNOWLEDGED' ||
      action.acknowledgedByUid !== action.assigneeUid ||
      action.checkRunId !== a.projection.latestCheckRunId
    );
  });
  if (unowned.length > 0) {
    return {
      allowed: false,
      code: 'UNASSIGNED_OPEN_ACTION',
      message: 'Every open action needs a named incoming owner who has acknowledged the current check.',
      assetIds: unowned.map((a) => a.assetId),
    };
  }
  return { allowed: true, outstandingAssetIds: outstanding.map((a) => a.assetId) };
}

export const actionIdFor = (assetId: string) => `act_${assetId}`;

/** One RESOLVE_CHECK action per outstanding asset, unassigned until a lead assigns an owner. */
export function buildHandoverActions(handoverId: string, assets: readonly HandoverAssetView[]): HandoverAction[] {
  return assets.filter(isOutstanding).map((a) => ({
    actionId: actionIdFor(a.assetId),
    handoverId,
    assetId: a.assetId,
    kind: 'RESOLVE_CHECK',
    checkRunId: a.latestCheck?.checkRunId ?? null,
    outcomeAtCreation: a.latestCheck?.outcome ?? null,
    requirementCodes: a.latestCheck?.requirementCodes ?? [],
    severity: a.latestCheck?.severity ?? 'WARNING',
    transferable: a.policy.allowOpenActionTransfer && a.latestCheck?.severity !== 'CRITICAL',
    state: 'OPEN',
    assigneeUid: null,
    acknowledgedByUid: null,
    acknowledgedAt: null,
    note: null,
  }));
}

/** Derived handover summary fields, recomputed from current asset views (FR-012, FR-050). */
export function summarizeHandover(assets: readonly HandoverAssetView[], actions: readonly HandoverAction[]) {
  return {
    allChecksPass: assets.every((a) => a.latestCheck !== null && (a.latestCheck.outcome === 'PASS' || a.latestCheck.outcome === 'NOT_APPLICABLE')),
    outstandingAssetIds: assets.filter(isOutstanding).map((a) => a.assetId),
    openActionCount: actions.filter((a) => a.state !== 'RESOLVED').length,
    staleActionIds: actions
      .filter((x) => x.state !== 'RESOLVED' && x.checkRunId !== (assets.find((a) => a.assetId === x.assetId)?.projection.latestCheckRunId ?? null))
      .map((x) => x.actionId),
    lastEvaluatedAssetRevisions: Object.fromEntries(assets.map((a) => [a.assetId, a.projection.evaluatedRevision])),
  };
}
