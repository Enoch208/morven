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
 * Pure function: no network, no clock, no AI. Same events + policy version + inputs
 * => same result. Model output can never mutate a check: the engine reads only accepted
 * canonical events, typed structured fields entered through authorized forms,
 * human-confirmed source-exact claims, and human-confirmed corrections.
 *
 * Guiding rule (PRD §1.5 "Prove it or label it unknown"): negative evidence that cannot
 * be proven to precede the evidence that would otherwise satisfy a requirement makes
 * that requirement UNKNOWN, never PASS.
 */
export type EvaluationInput = {
  orgId: string;
  asset: Pick<AssetIdentity, 'assetId' | 'assetType'>;
  canonicalEvents: readonly EvidenceEvent[];
  policy: PolicyVersion;
  evaluatedAt: string;
  /** CORRECTION event IDs confirmed by an authorized CONFIRM_CORRECTION review (FR-051). */
  confirmedCorrectionIds?: readonly string[];
  /** The caller could not load the complete history; fail closed (TRD §11.4). */
  historyTruncated?: boolean;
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

/**
 * Latest instant at which the observation can have happened. An observation cannot be
 * recorded by the server before it occurred, so server receipt is a safe upper bound
 * even when the claimed observation time is untrusted.
 */
function latestPossibleObservation(e: EvidenceEvent): number {
  return trustedObservedMillis(e) ?? toMillis(e.recordedAt) ?? Number.POSITIVE_INFINITY;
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

// ---------------------------------------------------------------------------
// Supersession (corrections)
// ---------------------------------------------------------------------------

type Supersession = {
  active: EvidenceEvent[];
  /** Active events targeted by a correction that is not yet effective (awaiting review). */
  pendingTargets: Map<string, string[]>;
};

/**
 * A CORRECTION supersedes its target only when it is authoritative: written by the
 * target's own author, by a policy verifier role, or confirmed by a CONFIRM_CORRECTION
 * review. Anything else stays pending and the target remains in force. Superseding a
 * correction restores what it had superseded (chains resolve recursively).
 */
function resolveSupersession(events: readonly EvidenceEvent[], policy: PolicyVersion, confirmed: ReadonlySet<string>): Supersession {
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const correctionsByTarget = new Map<string, EvidenceEvent[]>();
  for (const e of events) {
    if (e.sourceType !== 'CORRECTION' || !e.supersedesEventId) continue;
    const target = byId.get(e.supersedesEventId);
    if (!target || target.assetId !== e.assetId || target.eventId === e.eventId) continue;
    const list = correctionsByTarget.get(target.eventId) ?? [];
    list.push(e);
    correctionsByTarget.set(target.eventId, list);
  }
  const effective = (c: EvidenceEvent) => {
    const target = byId.get(c.supersedesEventId!)!;
    return c.authorUid === target.authorUid || (policy.verifierRoles as readonly string[]).includes(c.authorRole) || confirmed.has(c.eventId);
  };
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const isActive = (e: EvidenceEvent): boolean => {
    const cached = memo.get(e.eventId);
    if (cached !== undefined) return cached;
    if (visiting.has(e.eventId)) return true; // defensive: cycles cannot supersede
    visiting.add(e.eventId);
    const superseded = (correctionsByTarget.get(e.eventId) ?? []).some((c) => effective(c) && isActive(c));
    visiting.delete(e.eventId);
    memo.set(e.eventId, !superseded);
    return !superseded;
  };
  const active = events.filter(isActive);
  const pendingTargets = new Map<string, string[]>();
  for (const [targetId, corrections] of correctionsByTarget) {
    const target = byId.get(targetId)!;
    if (!isActive(target)) continue;
    const pending = corrections.filter((c) => !effective(c) && isActive(c)).map((c) => c.eventId);
    if (pending.length > 0) pendingTargets.set(targetId, pending);
  }
  return { active, pendingTargets };
}

// ---------------------------------------------------------------------------
// Requirements
// ---------------------------------------------------------------------------

type EvidenceVerdict = { result: CheckResult; satisfiedAt: number | null };

const valueOf = (e: EvidenceEvent, req: EvidenceRequirement) => String(e.structuredFields?.[req.key]);
const classify = (v: string, req: EvidenceRequirement) =>
  v === req.value ? 'SATISFY' : req.failingValues.includes(v) ? 'FAIL' : 'OTHER';

function authorizedCandidates(req: EvidenceRequirement, active: readonly EvidenceEvent[]) {
  const candidates = active.filter(
    (e) => e.sourceType === req.eventType && e.structuredFields != null && e.structuredFields[req.key] !== undefined,
  );
  const authorized = candidates.filter((e) => (req.qualifiedRoles as readonly string[]).includes(e.authorRole));
  return { authorized, unauthorized: candidates.filter((e) => !authorized.includes(e)) };
}

function evaluateEvidenceRequirement(
  req: EvidenceRequirement,
  policy: PolicyVersion,
  claim: Timed,
  active: readonly EvidenceEvent[],
  pendingTargets: Supersession['pendingTargets'],
): EvidenceVerdict {
  const claimId = claim.event.eventId;
  const { authorized, unauthorized } = authorizedCandidates(req, active);

  const uncertain: EvidenceEvent[] = [];
  const before: Timed[] = [];
  const outOfWindow: Timed[] = [];
  const inWindow: Timed[] = [];
  const windowEnd = claim.t + policy.maxAgeHours * HOUR_MS;
  for (const e of authorized) {
    const t = trustedObservedMillis(e);
    if (t === null) uncertain.push(e);
    else if (t <= claim.t) before.push({ event: e, t });
    else if (t > windowEnd) outOfWindow.push({ event: e, t });
    else inWindow.push({ event: e, t });
  }
  // Untrusted-time records that may postdate the claim (cannot be proven to precede it).
  const uncertainAfterClaim = uncertain.filter((e) => latestPossibleObservation(e) > claim.t);
  const context = [...ids(before), ...ids(outOfWindow), ...ids(uncertain), ...ids(unauthorized)];

  if (inWindow.length === 0) {
    const code =
      uncertainAfterClaim.length > 0
        ? 'EVIDENCE_TIMESTAMP_UNCERTAIN'
        : before.length > 0
          ? 'EVIDENCE_PREDATES_CLAIM'
          : outOfWindow.length > 0
            ? 'EVIDENCE_OUTSIDE_VALIDITY_WINDOW'
            : unauthorized.length > 0
              ? 'EVIDENCE_NOT_FROM_QUALIFIED_ROLE'
              : 'REQUIRED_EVIDENCE_MISSING';
    return { result: result(req, policy, 'UNKNOWN', code, { contextEvidenceIds: [claimId, ...context] }), satisfiedAt: null };
  }

  inWindow.sort(compareTimed);
  const latest = inWindow[inWindow.length - 1]!;

  // Contemporaneous disagreement between different authors (TRD §10.5): flag, never pick.
  const windowMs = policy.contemporaneousWindowMinutes * MINUTE_MS;
  const near = inWindow.filter((x) => latest.t - x.t <= windowMs);
  const nearClasses = new Set(near.map((x) => classify(valueOf(x.event, req), req)));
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
  const cls = classify(valueOf(latest.event, req), req);
  if (cls === 'FAIL') {
    return {
      result: result(req, policy, 'FAIL', 'LATEST_EVIDENCE_VIOLATES_REQUIREMENT', {
        conflictingEvidenceIds: [claimId, latest.event.eventId],
        contextEvidenceIds: [...ids(earlier), ...context],
      }),
      satisfiedAt: null,
    };
  }
  if (cls === 'OTHER') {
    return {
      result: result(req, policy, 'UNKNOWN', 'LATEST_EVIDENCE_INCONCLUSIVE', {
        contextEvidenceIds: [claimId, latest.event.eventId, ...ids(earlier), ...context],
      }),
      satisfiedAt: null,
    };
  }

  // SATISFY — but only if nothing negative might postdate it and it is not disputed.
  // The validity window limits what can satisfy, never what can contradict: failing
  // evidence observed after the window still postdates the satisfying record.
  if (outOfWindow.some((x) => classify(valueOf(x.event, req), req) === 'FAIL')) {
    const lateLatest = outOfWindow.sort(compareTimed)[outOfWindow.length - 1]!;
    const lateId = lateLatest.event.eventId;
    const rest = { contextEvidenceIds: [...ids(inWindow), ...context.filter((id) => id !== lateId)] };
    return {
      result:
        classify(valueOf(lateLatest.event, req), req) === 'FAIL'
          ? result(req, policy, 'FAIL', 'LATEST_EVIDENCE_VIOLATES_REQUIREMENT', { conflictingEvidenceIds: [claimId, lateId], ...rest })
          : result(req, policy, 'UNKNOWN', 'EVIDENCE_OUTSIDE_VALIDITY_WINDOW', { contextEvidenceIds: [claimId, lateId, ...rest.contextEvidenceIds] }),
      satisfiedAt: null,
    };
  }
  const unorderedNegatives = uncertainAfterClaim.filter(
    (e) => classify(valueOf(e, req), req) === 'FAIL' && latestPossibleObservation(e) > latest.t,
  );
  if (unorderedNegatives.length > 0) {
    return {
      result: result(req, policy, 'UNKNOWN', 'NEGATIVE_EVIDENCE_TIME_UNCERTAIN', {
        conflictingEvidenceIds: [latest.event.eventId, ...ids(unorderedNegatives)],
        contextEvidenceIds: [claimId, ...ids(earlier), ...context],
      }),
      satisfiedAt: null,
    };
  }
  const pending = pendingTargets.get(latest.event.eventId);
  if (pending) {
    return {
      result: result(req, policy, 'UNKNOWN', 'CORRECTION_PENDING_REVIEW', {
        conflictingEvidenceIds: [latest.event.eventId, ...pending],
        contextEvidenceIds: [claimId, ...ids(earlier), ...context],
      }),
      satisfiedAt: null,
    };
  }
  return {
    result: result(req, policy, 'PASS', 'REQUIREMENT_MET', {
      qualifyingEvidenceIds: [latest.event.eventId],
      contextEvidenceIds: [claimId, ...ids(earlier), ...context],
    }),
    satisfiedAt: latest.t,
  };
}

/**
 * Confirmed fault / failed-test reports must be resolved by qualifying evidence observed
 * after them. `resolvedAfter` is the earliest time at which every evidence requirement
 * was satisfied (null if not all are), and `after` excludes reports provably older than
 * the restoration anchor.
 */
function evaluateFaultReports(
  req: PolicyRequirement,
  policy: PolicyVersion,
  active: readonly EvidenceEvent[],
  opts: { anchorId: string | null; after: number; resolvedAfter: number | null },
): CheckResult {
  const reports = active.filter((e) => e.eventId !== opts.anchorId && isNegativeReport(e));
  const open: EvidenceEvent[] = [];
  const unordered: EvidenceEvent[] = [];
  const context: EvidenceEvent[] = [];
  for (const e of reports) {
    const t = trustedObservedMillis(e);
    const resolved = (instant: number) => opts.resolvedAfter !== null && instant < opts.resolvedAfter;
    if (t !== null) {
      if (t <= opts.after || resolved(t)) context.push(e);
      else open.push(e);
    } else {
      const upper = latestPossibleObservation(e);
      if (upper <= opts.after || resolved(upper)) context.push(e);
      else unordered.push(e);
    }
  }
  const anchor = opts.anchorId ? [opts.anchorId] : [];
  if (open.length > 0) {
    return result(req, policy, 'FAIL', 'LATER_FAULT_REPORT_UNRESOLVED', {
      conflictingEvidenceIds: [...anchor, ...ids(open)],
      contextEvidenceIds: [...ids(unordered), ...ids(context)],
    });
  }
  if (unordered.length > 0) {
    return result(req, policy, 'UNKNOWN', 'FAULT_REPORT_TIME_UNCERTAIN', {
      conflictingEvidenceIds: ids(unordered),
      contextEvidenceIds: [...anchor, ...ids(context)],
    });
  }
  return result(req, policy, opts.anchorId ? 'PASS' : 'NOT_APPLICABLE', 'NO_UNRESOLVED_FAULT_REPORT', {
    contextEvidenceIds: ids(context),
  });
}

/**
 * No restoration claim: the asset is not being handed over as restored, but known
 * negative evidence still makes it outstanding (PRD FR-052, §2.4 handover integrity).
 */
function evaluateWithoutClaim(policy: PolicyVersion, active: readonly EvidenceEvent[]): CheckResult[] {
  const results: CheckResult[] = [];
  const satisfiedAt: number[] = [];
  let allSatisfied = true;
  for (const req of policy.mandatory) {
    if (req.kind !== 'EVIDENCE') continue;
    const { authorized } = authorizedCandidates(req, active);
    const timed = authorized
      .map((e) => ({ event: e, t: trustedObservedMillis(e) }))
      .filter((x): x is Timed => x.t !== null)
      .sort(compareTimed);
    const latest = timed[timed.length - 1];
    const latestCls = latest ? classify(valueOf(latest.event, req), req) : null;
    const unorderedNegatives = authorized.filter(
      (e) =>
        trustedObservedMillis(e) === null &&
        classify(valueOf(e, req), req) === 'FAIL' &&
        (!latest || latestPossibleObservation(e) > latest.t),
    );
    if (latestCls === 'SATISFY') satisfiedAt.push(latest!.t);
    else allSatisfied = false;
    if (latest && latestCls === 'FAIL') {
      results.push(result(req, policy, 'FAIL', 'OPEN_NEGATIVE_EVIDENCE_WITHOUT_CLAIM', { conflictingEvidenceIds: [latest.event.eventId] }));
    } else if (unorderedNegatives.length > 0) {
      results.push(result(req, policy, 'UNKNOWN', 'NEGATIVE_EVIDENCE_TIME_UNCERTAIN', { conflictingEvidenceIds: ids(unorderedNegatives) }));
    } else {
      results.push(result(req, policy, 'NOT_APPLICABLE', 'NO_RESTORATION_CLAIM'));
    }
  }
  const resolvedAfter = allSatisfied && satisfiedAt.length > 0 ? Math.min(...satisfiedAt) : null;
  for (const req of policy.mandatory) {
    if (req.kind === 'EVIDENCE') continue;
    results.push(
      evaluateFaultReports(req, policy, active, { anchorId: null, after: Number.NEGATIVE_INFINITY, resolvedAfter }),
    );
  }
  // Preserve policy requirement order.
  return policy.mandatory.map((req) => results.find((r) => r.ruleId === req.code)!);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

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

  const aggregate = (results: CheckResult[], restorationClaimEventId: string | null, explanationOverride?: string): AssetEvaluation => {
    const failed = results.filter((r) => r.outcome === 'FAIL').map((r) => r.ruleId);
    const unknown = results.filter((r) => r.outcome === 'UNKNOWN').map((r) => r.ruleId);
    const passed = results.filter((r) => r.outcome === 'PASS').map((r) => r.ruleId);
    // Precedence (TRD §10.3): FAIL > UNKNOWN > PASS. Never PASS with any FAIL/UNKNOWN.
    const outcome: CheckOutcome =
      failed.length > 0 ? 'FAIL' : unknown.length > 0 ? 'UNKNOWN' : passed.length > 0 ? 'PASS' : 'NOT_APPLICABLE';
    const severity = results.reduce<Severity>(
      (acc, r) => (SEVERITY_RANK[r.severity] > SEVERITY_RANK[acc] ? r.severity : acc),
      'INFO',
    );
    const explanationCode =
      explanationOverride ??
      (outcome === 'PASS'
        ? 'DOCUMENTARY_REQUIREMENTS_MET'
        : outcome === 'NOT_APPLICABLE'
          ? 'NO_RESTORATION_CLAIM'
          : !restorationClaimEventId
            ? 'OPEN_NEGATIVE_EVIDENCE_WITHOUT_CLAIM'
            : failed.length > 0 && unknown.length > 0
              ? 'CLAIM_CONTRADICTED_AND_EVIDENCE_MISSING'
              : failed.length > 0
                ? 'CLAIM_CONTRADICTED'
                : 'REQUIRED_EVIDENCE_MISSING_OR_UNCERTAIN');
    const sourceEventIds = uniqSorted(
      results
        .flatMap((r) => [...r.qualifyingEvidenceIds, ...r.conflictingEvidenceIds])
        .concat(restorationClaimEventId ? [restorationClaimEventId] : []),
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
  };

  if (!policy.appliesToAssetTypes.includes(asset.assetType)) {
    return aggregate(policy.mandatory.map((req) => result(req, policy, 'NOT_APPLICABLE', 'POLICY_NOT_APPLICABLE_TO_ASSET_TYPE')), null, 'POLICY_NOT_APPLICABLE_TO_ASSET_TYPE');
  }
  if (input.historyTruncated) {
    return aggregate(policy.mandatory.map((req) => result(req, policy, 'UNKNOWN', 'EVENT_HISTORY_LIMIT_EXCEEDED')), null, 'EVENT_HISTORY_LIMIT_EXCEEDED');
  }

  const { active, pendingTargets } = resolveSupersession(events, policy, new Set(input.confirmedCorrectionIds ?? []));

  const claimEvents = active.filter(isRestorationClaim);
  if (claimEvents.length === 0) return aggregate(evaluateWithoutClaim(policy, active), null);

  const timedClaims = claimEvents.map((event) => ({ event, t: trustedObservedMillis(event) }));
  if (timedClaims.some((x) => x.t === null)) {
    const claimIds = ids(claimEvents);
    const results = policy.mandatory.map((req) => result(req, policy, 'UNKNOWN', 'CLAIM_TIME_UNCERTAIN', { conflictingEvidenceIds: claimIds }));
    return aggregate(results, null, 'CLAIM_TIME_UNCERTAIN');
  }
  const sortedClaims = (timedClaims as Timed[]).sort(compareTimed);
  const claim = sortedClaims[sortedClaims.length - 1]!;

  const evidence = new Map<string, EvidenceVerdict>();
  for (const req of policy.mandatory) {
    if (req.kind === 'EVIDENCE') evidence.set(req.code, evaluateEvidenceRequirement(req, policy, claim, active, pendingTargets));
  }
  const verdicts = [...evidence.values()];
  const allSatisfied = verdicts.length > 0 && verdicts.every((v) => v.satisfiedAt !== null);
  const resolvedAfter = allSatisfied ? Math.min(...verdicts.map((v) => v.satisfiedAt!)) : null;

  const results = policy.mandatory.map((req) =>
    req.kind === 'EVIDENCE'
      ? evidence.get(req.code)!.result
      : evaluateFaultReports(req, policy, active, { anchorId: claim.event.eventId, after: claim.t, resolvedAfter }),
  );
  return aggregate(results, claim.event.eventId);
}
