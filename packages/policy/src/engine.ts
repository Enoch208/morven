import {
  LIMITS,
  MINUTE_MS,
  HOUR_MS,
  toMillis,
  type AssetEvaluation,
  type AssetIdentity,
  type CheckOutcome,
  type CheckResult,
  type EvidenceEvent,
  type EvidenceRequirement,
  type ParsedClaim,
  type PolicyRequirement,
  type PolicyVersion,
  type Severity,
} from '@morven/domain';

/**
 * Deterministic Handover Check engine (TRD §10).
 *
 * Pure function: no network, no clock, no AI. Same events + policy version +
 * evaluatedAt => same result. Model output can never mutate a check: the engine
 * reads only accepted canonical events, typed structured fields entered through
 * authorized forms, and human-confirmed, source-exact claims.
 */
export type EvaluationInput = {
  orgId: string;
  asset: Pick<AssetIdentity, 'assetId' | 'assetType'>;
  canonicalEvents: readonly EvidenceEvent[];
  policy: PolicyVersion;
  evaluatedAt: string;
};

const SEVERITY_RANK: Record<Severity, number> = { INFO: 0, WARNING: 1, BLOCKER: 2, CRITICAL: 3 };
const NEGATIVE_STATES = new Set(['FAULT_PRESENT', 'TEST_FAILED']);

type Timed = { event: EvidenceEvent; t: number };

/** Claims the engine may rely on: human-confirmed and bound to an exact source span. */
function trustedClaims(e: EvidenceEvent): ParsedClaim[] {
  return e.parsedClaims.filter((c) => c.humanConfirmed && c.validationStatus === 'SOURCE_EXACT');
}

function isRestorationClaim(e: EvidenceEvent): boolean {
  return trustedClaims(e).some((c) => c.claimType === 'RESTORATION_CLAIM' || c.proposedState === 'CLAIMED_RESTORED');
}

function isNegativeReport(e: EvidenceEvent): boolean {
  return trustedClaims(e).some((c) => c.claimType === 'FAULT_REPORTED' || NEGATIVE_STATES.has(c.proposedState));
}

/**
 * Observation time the engine trusts for ordering (TRD §10.4). recordedAt is never a
 * silent substitute: unknown authority, missing time, or a time implausibly later than
 * server receipt => null (uncertain).
 */
export function trustedObservedMillis(e: EvidenceEvent): number | null {
  if (e.observedAtAuthority === 'UNKNOWN') return null;
  const observed = toMillis(e.observedAt);
  const recorded = toMillis(e.recordedAt);
  if (observed === null) return null;
  if (recorded !== null && observed > recorded + LIMITS.futureSkewMinutes * MINUTE_MS) return null;
  return observed;
}

/** Deterministic total order: observed time, then server receipt, then id. */
function compareTimed(a: Timed, b: Timed): number {
  if (a.t !== b.t) return a.t - b.t;
  const ra = toMillis(a.event.recordedAt) ?? 0;
  const rb = toMillis(b.event.recordedAt) ?? 0;
  if (ra !== rb) return ra - rb;
  return a.event.eventId < b.event.eventId ? -1 : a.event.eventId > b.event.eventId ? 1 : 0;
}

const ids = (xs: readonly { event: EvidenceEvent }[] | readonly EvidenceEvent[]) =>
  xs.map((x) => ('event' in x ? x.event.eventId : x.eventId));

const uniqSorted = (xs: string[]) => [...new Set(xs)].sort();

function result(
  req: PolicyRequirement,
  policy: PolicyVersion,
  outcome: CheckOutcome,
  explanationCode: string,
  parts: Partial<Pick<CheckResult, 'qualifyingEvidenceIds' | 'conflictingEvidenceIds' | 'contextEvidenceIds'>> = {},
): CheckResult {
  return {
    ruleId: req.code,
    policyVersion: policy.policyVersion,
    outcome,
    severity: outcome === 'PASS' || outcome === 'NOT_APPLICABLE' ? 'INFO' : req.severity,
    qualifyingEvidenceIds: uniqSorted(parts.qualifyingEvidenceIds ?? []),
    conflictingEvidenceIds: uniqSorted(parts.conflictingEvidenceIds ?? []),
    contextEvidenceIds: uniqSorted(parts.contextEvidenceIds ?? []),
    missingRequirementCodes: outcome === 'UNKNOWN' ? [req.code] : [],
    explanationCode,
  };
}

type Anchor =
  | { kind: 'NONE' }
  | { kind: 'UNCERTAIN'; claimEvents: EvidenceEvent[] }
  | { kind: 'KNOWN'; claim: Timed };

type EvidenceVerdict = { result: CheckResult; satisfiedAt: number | null };

function evaluateEvidenceRequirement(
  req: EvidenceRequirement,
  policy: PolicyVersion,
  anchor: { claim: Timed },
  active: readonly EvidenceEvent[],
): EvidenceVerdict {
  const claimId = anchor.claim.event.eventId;
  const candidates = active.filter(
    (e) => e.sourceType === req.eventType && e.structuredFields != null && e.structuredFields[req.key] !== undefined,
  );
  const authorized = candidates.filter((e) => (req.qualifiedRoles as readonly string[]).includes(e.authorRole));
  const unauthorized = candidates.filter((e) => !authorized.includes(e));

  const uncertain: EvidenceEvent[] = [];
  const before: Timed[] = [];
  const outOfWindow: Timed[] = [];
  const inWindow: Timed[] = [];
  const windowEnd = anchor.claim.t + policy.maxAgeHours * HOUR_MS;
  for (const e of authorized) {
    const t = trustedObservedMillis(e);
    if (t === null) uncertain.push(e);
    else if (t <= anchor.claim.t) before.push({ event: e, t });
    else if (t > windowEnd) outOfWindow.push({ event: e, t });
    else inWindow.push({ event: e, t });
  }

  const context = [...ids(before), ...ids(outOfWindow), ...ids(uncertain), ...ids(unauthorized)];

  if (inWindow.length === 0) {
    const code =
      uncertain.length > 0
        ? 'EVIDENCE_TIMESTAMP_UNCERTAIN'
        : before.length > 0
          ? 'EVIDENCE_PREDATES_CLAIM'
          : outOfWindow.length > 0
            ? 'EVIDENCE_OUTSIDE_VALIDITY_WINDOW'
            : unauthorized.length > 0
              ? 'EVIDENCE_NOT_FROM_QUALIFIED_ROLE'
              : 'REQUIRED_EVIDENCE_MISSING';
    return {
      result: result(req, policy, 'UNKNOWN', code, { contextEvidenceIds: [claimId, ...context] }),
      satisfiedAt: null,
    };
  }

  inWindow.sort(compareTimed);
  const latest = inWindow[inWindow.length - 1]!;
  const valueOf = (x: Timed) => String(x.event.structuredFields?.[req.key]);
  const classify = (v: string) => (v === req.value ? 'SATISFY' : req.failingValues.includes(v) ? 'FAIL' : 'OTHER');

  // Contemporaneous disagreement between different authors (TRD §10.5): flag, never pick.
  const windowMs = policy.contemporaneousWindowMinutes * MINUTE_MS;
  const near = inWindow.filter((x) => latest.t - x.t <= windowMs);
  const nearClasses = new Set(near.map((x) => classify(valueOf(x))));
  const nearAuthors = new Set(near.map((x) => x.event.authorUid));
  if (nearClasses.has('SATISFY') && nearClasses.has('FAIL') && nearAuthors.size > 1) {
    return {
      result: result(req, policy, 'FAIL', 'CONTEMPORANEOUS_CONFLICT', {
        conflictingEvidenceIds: [claimId, ...ids(near)],
        contextEvidenceIds: context,
      }),
      satisfiedAt: null,
    };
  }

  const earlier = inWindow.slice(0, -1);
  const cls = classify(valueOf(latest));
  if (cls === 'SATISFY') {
    return {
      result: result(req, policy, 'PASS', 'REQUIREMENT_MET', {
        qualifyingEvidenceIds: [latest.event.eventId],
        contextEvidenceIds: [claimId, ...ids(earlier), ...context],
      }),
      satisfiedAt: latest.t,
    };
  }
  if (cls === 'FAIL') {
    return {
      result: result(req, policy, 'FAIL', 'LATEST_EVIDENCE_VIOLATES_REQUIREMENT', {
        conflictingEvidenceIds: [claimId, latest.event.eventId],
        contextEvidenceIds: [...ids(earlier), ...context],
      }),
      satisfiedAt: null,
    };
  }
  return {
    result: result(req, policy, 'UNKNOWN', 'LATEST_EVIDENCE_INCONCLUSIVE', {
      contextEvidenceIds: [claimId, latest.event.eventId, ...ids(earlier), ...context],
    }),
    satisfiedAt: null,
  };
}

export function evaluateAsset(input: EvaluationInput): AssetEvaluation {
  const { asset, policy } = input;
  // Defensive scoping + deterministic input order.
  const events = input.canonicalEvents
    .filter((e) => e.assetId === asset.assetId && e.orgId === input.orgId)
    .slice()
    .sort((a, b) => (a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0));

  const base = {
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
    explanationArgs: { assetId: asset.assetId, policyId: policy.policyId },
  };

  const notApplicable = (code: string): AssetEvaluation => ({
    ...base,
    outcome: 'NOT_APPLICABLE',
    severity: 'INFO',
    restorationClaimEventId: null,
    failedRequirements: [],
    unknownRequirements: [],
    passedRequirements: [],
    sourceEventIds: [],
    explanationCode: code,
    results: policy.mandatory.map((req) => result(req, policy, 'NOT_APPLICABLE', code)),
  });

  if (!policy.appliesToAssetTypes.includes(asset.assetType)) return notApplicable('POLICY_NOT_APPLICABLE_TO_ASSET_TYPE');

  // Corrections supersede (but never delete) prior events on the same asset.
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const superseded = new Set<string>();
  for (const e of events) {
    if (e.supersedesEventId && byId.has(e.supersedesEventId)) superseded.add(e.supersedesEventId);
  }
  const active = events.filter((e) => !superseded.has(e.eventId));

  const claimEvents = active.filter(isRestorationClaim);
  let anchor: Anchor = { kind: 'NONE' };
  if (claimEvents.length > 0) {
    const timed = claimEvents.map((event) => ({ event, t: trustedObservedMillis(event) }));
    if (timed.some((x) => x.t === null)) anchor = { kind: 'UNCERTAIN', claimEvents };
    else {
      const sorted = (timed as Timed[]).sort(compareTimed);
      anchor = { kind: 'KNOWN', claim: sorted[sorted.length - 1]! };
    }
  }

  if (anchor.kind === 'NONE') return notApplicable('NO_RESTORATION_CLAIM');

  const results: CheckResult[] = [];
  let restorationClaimEventId: string | null = null;

  if (anchor.kind === 'UNCERTAIN') {
    const claimIds = ids(anchor.claimEvents);
    for (const req of policy.mandatory) {
      results.push(result(req, policy, 'UNKNOWN', 'CLAIM_TIME_UNCERTAIN', { contextEvidenceIds: claimIds }));
    }
  } else {
    restorationClaimEventId = anchor.claim.event.eventId;
    const known = anchor as { kind: 'KNOWN'; claim: Timed };
    const satisfiedAt: number[] = [];
    let allEvidencePass = true;
    const evidenceResults = new Map<string, CheckResult>();
    for (const req of policy.mandatory) {
      if (req.kind !== 'EVIDENCE') continue;
      const v = evaluateEvidenceRequirement(req, policy, known, active);
      evidenceResults.set(req.code, v.result);
      if (v.satisfiedAt === null) allEvidencePass = false;
      else satisfiedAt.push(v.satisfiedAt);
    }
    // An open fault report is resolved only when every evidence requirement is satisfied
    // by qualifying evidence observed after the report (TRD §10.3 step 5).
    const resolvedAfter = allEvidencePass && satisfiedAt.length > 0 ? Math.min(...satisfiedAt) : null;
    for (const req of policy.mandatory) {
      if (req.kind === 'EVIDENCE') {
        results.push(evidenceResults.get(req.code)!);
        continue;
      }
      const reports = active.filter((e) => e.eventId !== known.claim.event.eventId && isNegativeReport(e));
      const later: Timed[] = [];
      const uncertainReports: EvidenceEvent[] = [];
      const earlierReports: EvidenceEvent[] = [];
      for (const e of reports) {
        const t = trustedObservedMillis(e);
        if (t === null) uncertainReports.push(e);
        else if (t > known.claim.t) later.push({ event: e, t });
        else earlierReports.push(e);
      }
      const unresolved = later.filter((r) => resolvedAfter === null || r.t >= resolvedAfter);
      const resolved = later.filter((r) => !unresolved.includes(r));
      const context = [...ids(resolved), ...ids(uncertainReports), ...ids(earlierReports)];
      if (unresolved.length > 0) {
        results.push(
          result(req, policy, 'FAIL', 'LATER_FAULT_REPORT_UNRESOLVED', {
            conflictingEvidenceIds: [known.claim.event.eventId, ...ids(unresolved)],
            contextEvidenceIds: context,
          }),
        );
      } else {
        results.push(result(req, policy, 'PASS', 'NO_UNRESOLVED_FAULT_REPORT', { contextEvidenceIds: context }));
      }
    }
  }

  const failed = results.filter((r) => r.outcome === 'FAIL').map((r) => r.ruleId);
  const unknown = results.filter((r) => r.outcome === 'UNKNOWN').map((r) => r.ruleId);
  const passed = results.filter((r) => r.outcome === 'PASS').map((r) => r.ruleId);
  // Precedence (TRD §10.3): FAIL > UNKNOWN > PASS. Never PASS with any FAIL/UNKNOWN.
  const outcome: CheckOutcome = failed.length > 0 ? 'FAIL' : unknown.length > 0 ? 'UNKNOWN' : 'PASS';
  const severity = results.reduce<Severity>(
    (acc, r) => (SEVERITY_RANK[r.severity] > SEVERITY_RANK[acc] ? r.severity : acc),
    'INFO',
  );
  const explanationCode =
    anchor.kind === 'UNCERTAIN'
      ? 'CLAIM_TIME_UNCERTAIN'
      : outcome === 'PASS'
        ? 'DOCUMENTARY_REQUIREMENTS_MET'
        : failed.length > 0 && unknown.length > 0
          ? 'CLAIM_CONTRADICTED_AND_EVIDENCE_MISSING'
          : failed.length > 0
            ? 'CLAIM_CONTRADICTED'
            : 'REQUIRED_EVIDENCE_MISSING_OR_UNCERTAIN';

  const sourceEventIds = uniqSorted(
    results.flatMap((r) => [...r.qualifyingEvidenceIds, ...r.conflictingEvidenceIds]).concat(
      restorationClaimEventId ? [restorationClaimEventId] : ids(anchor.kind === 'UNCERTAIN' ? anchor.claimEvents : []),
    ),
  );

  return {
    ...base,
    outcome,
    severity,
    restorationClaimEventId,
    failedRequirements: failed,
    unknownRequirements: unknown,
    passedRequirements: passed,
    sourceEventIds,
    explanationCode,
    results,
  };
}
