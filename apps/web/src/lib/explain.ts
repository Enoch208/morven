import type { EvidenceEvent, PolicyVersion, ReviewDecision } from '@morven/domain';
import type { TimelineNode } from '@/components/ui';

/** Plain-language explanation codes (FR-043; FRONTEND_HANDOFF §5). Always shown with the requirement description. */
export const EXPLAIN: Record<string, string> = {
  REQUIREMENT_MET: 'Qualifying evidence satisfies this requirement. It still needs human verification.',
  DOCUMENTARY_REQUIREMENTS_MET: 'Every required record is present. A verifier still has to record documentary verification.',
  REQUIRED_EVIDENCE_MISSING: 'No qualifying record after the repair claim.',
  REQUIRED_EVIDENCE_MISSING_OR_UNCERTAIN: 'No qualifying record after the claim, or its time can’t be trusted.',
  LATEST_EVIDENCE_VIOLATES_REQUIREMENT: 'The latest qualifying record shows a failing value.',
  LATEST_EVIDENCE_INCONCLUSIVE: 'The latest record is neither passing nor failing (for example bypass unknown, test not run).',
  CLAIM_CONTRADICTED: 'The repair claim is contradicted by later evidence.',
  CLAIM_CONTRADICTED_AND_EVIDENCE_MISSING: 'The repair claim is contradicted, and required evidence is missing.',
  CONTEMPORANEOUS_CONFLICT: 'Different people recorded conflicting values within 5 minutes of each other.',
  CLAIM_TIME_UNCERTAIN: 'A repair claim has no trusted observed time, so nothing can be checked against it.',
  EVIDENCE_PREDATES_CLAIM: 'The evidence was observed before the claim, so it doesn’t count.',
  EVIDENCE_OUTSIDE_VALIDITY_WINDOW: 'The evidence was observed more than 24 hours after the claim.',
  EVIDENCE_TIMESTAMP_UNCERTAIN: 'The evidence has an untrusted time, so it can’t count.',
  NEGATIVE_EVIDENCE_TIME_UNCERTAIN: 'A failing record has an untrusted time, so a pass can’t be confirmed.',
  FAULT_REPORT_TIME_UNCERTAIN: 'A fault report has an untrusted time, so a pass can’t be confirmed.',
  EVIDENCE_NOT_FROM_QUALIFIED_ROLE: 'The author’s role isn’t qualified by this policy.',
  LATER_FAULT_REPORT_UNRESOLVED: 'A confirmed fault report after the claim hasn’t been cleared by later evidence.',
  NO_UNRESOLVED_FAULT_REPORT: 'No unresolved fault report after the claim.',
  CORRECTION_PENDING_REVIEW: 'A correction disputes this record and needs a verifier to confirm it.',
  OPEN_NEGATIVE_EVIDENCE_WITHOUT_CLAIM: 'Failing evidence exists, but nobody has claimed a repair.',
  NO_RESTORATION_CLAIM: 'Nothing has been claimed, so this check does not apply yet.',
  POLICY_NOT_APPLICABLE_TO_ASSET_TYPE: 'This policy does not apply to this asset type.',
  EVENT_HISTORY_LIMIT_EXCEEDED: 'Over 2000 records: the check fails closed.',
};
export const explain = (code: string) => EXPLAIN[code] ?? code;

/** Codes that warrant the ink conflict callout (ConflictCallout README). */
export const CONFLICT_CODES = new Set(['CLAIM_CONTRADICTED', 'CLAIM_CONTRADICTED_AND_EVIDENCE_MISSING', 'CONTEMPORANEOUS_CONFLICT', 'LATEST_EVIDENCE_VIOLATES_REQUIREMENT']);
export const CONFLICT_WORDS: Record<string, string> = {
  CLAIM_CONTRADICTED: 'Claim contradicted', CLAIM_CONTRADICTED_AND_EVIDENCE_MISSING: 'Claim contradicted',
  CONTEMPORANEOUS_CONFLICT: 'Contemporaneous conflict', LATEST_EVIDENCE_VIOLATES_REQUIREMENT: 'Evidence violates requirement',
};

export const requirementText = (policy: PolicyVersion | null, code: string) =>
  policy?.mandatory.find((m) => m.code === code)?.description ?? code;

/** Timeline node for an event, from its own recorded fields (not from AI text). */
export function nodeFor(e: EvidenceEvent): TimelineNode {
  const f = e.structuredFields;
  if (!e.observedAt || e.observedAtAuthority === 'UNKNOWN') return 'unknown';
  if (f?.bypassStatus === 'ON' || f?.testResult === 'FAIL') return 'fail';
  if (f?.bypassStatus === 'OFF' || f?.testResult === 'PASS') return 'pass';
  if (f?.bypassStatus === 'UNKNOWN' || f?.testResult === 'NOT_RUN') return 'unknown';
  if (e.parsedClaims.some((c) => c.humanConfirmed && (c.proposedState === 'FAULT_PRESENT' || c.proposedState === 'TEST_FAILED'))) return 'fail';
  if (e.parsedClaims.some((c) => c.humanConfirmed && c.claimType === 'RESTORATION_CLAIM')) return 'claim';
  return 'plain';
}

/**
 * Corrections that actually supersede their target, mirroring the engine's rule: written by the
 * target's author, by a policy verifier role, or confirmed by a CONFIRM_CORRECTION review.
 * Others are shown as pending, never as struck through.
 */
export function effectiveCorrections(events: EvidenceEvent[], policy: PolicyVersion | null, reviews: ReviewDecision[]) {
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const confirmed = new Set(reviews.filter((r) => r.kind === 'CONFIRM_CORRECTION').flatMap((r) => r.eventIds));
  const effective = new Map<string, string>(); // target -> correction
  const pending = new Map<string, string>();
  for (const c of events.filter((e) => e.sourceType === 'CORRECTION' && e.supersedesEventId)) {
    const target = byId.get(c.supersedesEventId!);
    if (!target) continue;
    const ok = c.authorUid === target.authorUid || (policy?.verifierRoles ?? []).includes(c.authorRole) || confirmed.has(c.eventId);
    (ok ? effective : pending).set(target.eventId, c.eventId);
  }
  return { effective, pending };
}
