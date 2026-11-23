import type {
  AssetEvaluation,
  AssetState,
  HumanVerificationRef,
} from '@morven/domain';

/** Deterministic check-run ID: asset revision + policy version (TRD §11.2 step 5, §11.4). */
export const checkRunIdFor = (assetRevision: number, policyId: string, policyVersion: number) =>
  `${assetRevision}_${policyId}_v${policyVersion}`;

/**
 * Asset state projection (TRD §10.6). RECORDED_VERIFIED only when an authorized human
 * verification references the *current* passing evaluation revision; any later event
 * changes the revision and therefore reopens the documentary state.
 */
export function projectAssetState(
  evaluation: Pick<AssetEvaluation, 'outcome' | 'results' | 'restorationClaimEventId' | 'explanationCode'>,
  evaluatedRevision: number,
  humanVerification: HumanVerificationRef | null,
): { currentState: AssetState; unresolvedBlockerCount: number } {
  const unresolvedBlockerCount = evaluation.results.filter(
    (r) => (r.outcome === 'FAIL' || r.outcome === 'UNKNOWN') && (r.severity === 'BLOCKER' || r.severity === 'CRITICAL'),
  ).length;
  let currentState: AssetState;
  switch (evaluation.outcome) {
    case 'FAIL':
      currentState = 'NEEDS_REVIEW';
      break;
    case 'UNKNOWN':
      // A pending restoration claim is CLAIMED_RESTORED; unknowns without a claim
      // (untimed negative evidence, truncated history) need review.
      currentState =
        evaluation.restorationClaimEventId !== null || evaluation.explanationCode === 'CLAIM_TIME_UNCERTAIN'
          ? 'CLAIMED_RESTORED'
          : 'NEEDS_REVIEW';
      break;
    case 'PASS':
      currentState =
        humanVerification && humanVerification.assetRevision === evaluatedRevision
          ? 'RECORDED_VERIFIED'
          : 'ELIGIBLE_FOR_HUMAN_VERIFICATION';
      break;
    default:
      currentState = 'UNVERIFIED';
  }
  return { currentState, unresolvedBlockerCount };
}
