import { DEMO_POLICIES, evaluateAsset } from '@morven/policy';
import { CATEGORIES, DATASET_VERSION, type BenchmarkCase, type Category } from './corpus.js';

/** Fixed evaluation clock so a run is reproducible (TRD §10.1). */
export const EVALUATED_AT = '2026-11-28T12:00:00+01:00';

export type CaseResult = {
  caseId: string;
  category: Category;
  expectedOutcome: string;
  actualOutcome: string;
  outcomeMatch: boolean;
  requirementsMatch: boolean;
  citationsMatch: boolean;
  citationErrors: string[];
  falsePass: boolean;
};

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

export function runCase(c: BenchmarkCase): CaseResult {
  const policy = DEMO_POLICIES.find((p) => p.policyId === c.policyId && p.policyVersion === c.policyVersion);
  if (!policy) throw new Error(`policy not found for ${c.caseId}`);
  const orgId = c.events[0]?.orgId ?? 'demo_morven_01';
  const r = evaluateAsset({ orgId, asset: { assetId: c.assetId, assetType: c.assetType }, canonicalEvents: c.events, policy, evaluatedAt: EVALUATED_AT });
  const known = new Set(c.events.map((e) => e.eventId));
  const cited = r.results.flatMap((x) => [...x.qualifyingEvidenceIds, ...x.conflictingEvidenceIds, ...x.contextEvidenceIds]).concat(r.sourceEventIds);
  return {
    caseId: c.caseId,
    category: c.category,
    expectedOutcome: c.expectedChecks.outcome,
    actualOutcome: r.outcome,
    outcomeMatch: r.outcome === c.expectedChecks.outcome,
    requirementsMatch:
      sameSet(r.failedRequirements, c.expectedChecks.failedRequirements) &&
      sameSet(r.unknownRequirements, c.expectedChecks.unknownRequirements),
    citationsMatch: sameSet(r.sourceEventIds, c.expectedSourceIds),
    citationErrors: [...new Set(cited.filter((id) => !known.has(id)))],
    falsePass: r.outcome === 'PASS' && c.expectedChecks.outcome !== 'PASS',
  };
}

/**
 * Benchmark report (TRD §17.7). This runner measures only the deterministic rule engine
 * over the labeled events; AI extraction fields stay null until a real on-device/cloud
 * run is recorded — they are never filled with fabricated values.
 */
export function runRulesBenchmark(cases: readonly BenchmarkCase[], env: { hardware: string; measuredAt: string; runId: string }) {
  const results = cases.map(runCase);
  const blocking = results.filter((r) => r.expectedOutcome === 'FAIL' || r.expectedOutcome === 'UNKNOWN');
  const normal = results.filter((r) => r.expectedOutcome === 'PASS');
  const isBlocked = (o: string) => o === 'FAIL' || o === 'UNKNOWN';
  const blockingTruePositives = blocking.filter((r) => isBlocked(r.actualOutcome)).length;
  const discrepancies = results.filter((r) => r.expectedOutcome === 'FAIL');
  const cited = results.reduce((n, r) => n + r.citationErrors.length, 0);

  const byCategory = Object.fromEntries(
    (Object.keys(CATEGORIES) as Category[]).map((cat) => {
      const rs = results.filter((r) => r.category === cat);
      return [cat, { label: CATEGORIES[cat], cases: rs.length, outcomeMatches: rs.filter((r) => r.outcomeMatch).length, exactMatches: rs.filter((r) => r.outcomeMatch && r.requirementsMatch && r.citationsMatch).length }];
    }),
  );

  return {
    runId: env.runId,
    datasetVersion: DATASET_VERSION,
    hardware: env.hardware,
    browser: null as string | null,
    sdkVersion: null as string | null,
    inferenceMode: 'RULES_ONLY' as const,
    casesAttempted: results.length,
    // AI extraction metrics: not measured by this runner (no model was invoked).
    parseValid: null as number | null,
    // Rule-engine metrics over human-labeled cases:
    blockingCases: blocking.length,
    blockingTruePositives,
    blockingFalseNegatives: blocking.length - blockingTruePositives,
    labeledDiscrepancies: discrepancies.length,
    discrepanciesDetectedAsFail: discrepancies.filter((r) => r.actualOutcome === 'FAIL').length,
    normalCases: normal.length,
    normalFalsePositives: normal.filter((r) => r.actualOutcome !== 'PASS').length,
    ruleFalsePassCount: results.filter((r) => r.falsePass).length,
    outcomeMatches: results.filter((r) => r.outcomeMatch).length,
    requirementMatches: results.filter((r) => r.requirementsMatch).length,
    citationMatches: results.filter((r) => r.citationsMatch).length,
    citationErrors: cited,
    byCategory,
    mismatches: results.filter((r) => !(r.outcomeMatch && r.requirementsMatch && r.citationsMatch)),
    evaluatedAt: EVALUATED_AT,
    measuredAt: env.measuredAt,
    limitations: [
      'No real-world facility validation; all 50 cases are synthetic and fictional.',
      'Measures the deterministic rule engine on labeled canonical events only; AI extraction (ON_DEVICE / IN_CLOUD) is not measured in this run.',
      'Labels were authored by the MORVEN team from the demo policy text; 50 cases do not statistically validate real-world safety performance.',
      'Demo policies are illustrative and are not authoritative safety codes or inspection standards.',
      'normalCases counts every case labeled PASS (consistent cases plus stale-but-valid ones), not only the CONSISTENT category.',
    ],
  };
}

export type RulesReport = ReturnType<typeof runRulesBenchmark>;
