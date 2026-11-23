import type {
  ActionState,
  AssetState,
  AssetType,
  CheckOutcome,
  ClaimInferenceSource,
  ClaimType,
  Criticality,
  EvidenceConfidence,
  FinalizationMode,
  HandoverStatus,
  IncomingSourceType,
  ObservedAtAuthority,
  ProcessingStatus,
  ProposedState,
  RejectionReason,
  ReviewDecisionKind,
  Role,
  Severity,
} from './enums.js';
import type { StructuredFields } from './schemas.js';

/** orgs/{orgId}/members/{uid} — server-managed (TRD §7.1). */
export type Membership = {
  orgId: string;
  memberId: string;
  role: Role;
  active: boolean;
  siteIds: string[];
  displayName?: string;
};

/** orgs/{orgId}/assets/{assetId} identity fields (FR-010). */
export type AssetIdentity = {
  assetId: string;
  orgId: string;
  siteId: string;
  name: string;
  assetType: AssetType;
  location: string;
  accountableTeam: string;
  criticality: Criticality;
  policyId: string;
  policyVersion: number;
  synthetic: boolean;
};

export type ParsedClaim = {
  claimId: string;
  claimType: ClaimType;
  proposedState: ProposedState;
  sourceSpan: { start: number; end: number; exactQuote: string };
  /** Client-reported; never used to authorize anything (TRD §8.1 trust note). */
  inferenceSource: ClaimInferenceSource;
  inferenceSourceReportedBy: 'CLIENT';
  humanConfirmed: boolean;
  validationStatus: EvidenceConfidence;
};

export type EvidenceAttachment = {
  path: string;
  contentType: 'image/jpeg' | 'image/png';
  size: number;
  md5Hash: string | null;
};

/**
 * Accepted canonical ledger event, orgs/{orgId}/events/{eventId} (TRD §7.2).
 * Times are ISO-8601 strings in the domain model; Firestore glue converts.
 */
export type EvidenceEvent = {
  schemaVersion: 1;
  eventId: string;
  clientEventId: string;
  orgId: string;
  siteId: string;
  assetId: string;
  authorUid: string;
  /** Role resolved from server membership at acceptance time. */
  authorRole: Role;
  sourceType: IncomingSourceType;
  originalText: string;
  observedAt: string | null;
  observedAtAuthority: ObservedAtAuthority;
  recordedAt: string;
  supersedesEventId: string | null;
  attachments: EvidenceAttachment[];
  structuredFields: StructuredFields | null;
  parsedClaims: ParsedClaim[];
  assetRevision: number;
  incomingPayloadHash: string;
  recordHash: string;
  synthetic: boolean;
};

/** Per-requirement deterministic result (TRD §10.1). */
export type CheckResult = {
  ruleId: string;
  policyVersion: number;
  outcome: CheckOutcome;
  severity: Severity;
  qualifyingEvidenceIds: string[];
  conflictingEvidenceIds: string[];
  contextEvidenceIds: string[];
  missingRequirementCodes: string[];
  explanationCode: string;
};

/** Aggregate evaluation of one asset against one pinned policy version. */
export type AssetEvaluation = {
  policyId: string;
  policyVersion: number;
  outcome: CheckOutcome;
  severity: Severity;
  restorationClaimEventId: string | null;
  failedRequirements: string[];
  unknownRequirements: string[];
  passedRequirements: string[];
  sourceEventIds: string[];
  explanationCode: string;
  explanationArgs: Record<string, string>;
  results: CheckResult[];
};

/** orgs/{orgId}/assets/{assetId}/checkRuns/{checkRunId} — immutable (TRD §7.3). */
export type CheckRunSnapshot = AssetEvaluation & {
  schemaVersion: 1;
  checkRunId: string;
  assetId: string;
  evaluatedAgainstAssetRevision: number;
  computedAt: string;
};

export type HumanVerificationRef = {
  verificationId: string;
  checkRunId: string;
  assetRevision: number;
  byUid: string;
  at: string;
};

/** Derived projection fields stored on the asset document. */
export type AssetProjection = {
  revision: number;
  evaluatedRevision: number;
  lastCanonicalEventId: string | null;
  latestCheckRunId: string | null;
  checkOutcome: CheckOutcome | null;
  checkSeverity: Severity | null;
  unresolvedBlockerCount: number;
  currentState: AssetState;
  humanVerification: HumanVerificationRef | null;
};

export type HandoverAction = {
  actionId: string;
  handoverId: string;
  assetId: string;
  kind: 'RESOLVE_CHECK';
  checkRunId: string | null;
  outcomeAtCreation: CheckOutcome | null;
  requirementCodes: string[];
  severity: Severity;
  transferable: boolean;
  state: ActionState;
  assigneeUid: string | null;
  acknowledgedByUid: string | null;
  acknowledgedAt: string | null;
  note: string | null;
};

export type Handover = {
  schemaVersion: 1;
  handoverId: string;
  orgId: string;
  siteId: string;
  assetIds: string[];
  outgoingShiftId: string;
  incomingShiftId: string;
  windowStart: string | null;
  windowEnd: string | null;
  participantUids: string[];
  status: HandoverStatus;
  revision: number;
  lastEvaluatedAssetRevisions: Record<string, number>;
  openActionCount: number;
  allChecksPass: boolean;
  /** Assets still carrying unresolved work, derived from current projections. */
  outstandingAssetIds: string[];
  /** Open actions whose check snapshot no longer matches the asset's current check. */
  staleActionIds: string[];
  summaryUpdatedAt: string;
  closedVerifiedAt: string | null;
  transferredWithOpenActionsAt: string | null;
  finalizationMode: FinalizationMode | null;
  finalizationIdempotencyKey: string | null;
  finalizedByUid: string | null;
  createdByUid: string;
  createdAt: string;
  synthetic: boolean;
};

export type DecisionType =
  | 'HANDOVER_CREATED'
  | 'ACTION_ASSIGNED'
  | 'ACTION_ACKNOWLEDGED'
  | 'HANDOVER_FINALIZED';

/** Immutable human decision event (FR-051): actor, time, reasons, prior state, evidence. */
export type DecisionEvent = {
  schemaVersion: 1;
  decisionId: string;
  type: DecisionType;
  actorUid: string;
  actorRole: Role;
  at: string;
  priorState: Record<string, unknown>;
  newState: Record<string, unknown>;
  reason: string | null;
  evidenceIds: string[];
  handoverRevision: number;
};

export type VerificationRecord = {
  schemaVersion: 1;
  verificationId: string;
  assetId: string;
  checkRunId: string;
  assetRevision: number;
  policyId: string;
  policyVersion: number;
  citedEvidenceIds: string[];
  actorUid: string;
  actorRole: Role;
  note: string | null;
  at: string;
  statement: 'RECORDED_VERIFIED_DOCUMENTARY';
};

export type ReviewDecision = {
  schemaVersion: 1;
  reviewId: string;
  assetId: string;
  kind: ReviewDecisionKind;
  reason: string;
  eventIds: string[];
  checkRunId: string | null;
  priorState: AssetState | null;
  /** Set for CONFIRM_CORRECTION: the asset revision this confirmation created. */
  assetRevision: number | null;
  actorUid: string;
  actorRole: Role;
  at: string;
};

export type ProcessingRecord = {
  clientEventId: string;
  status: ProcessingStatus;
  eventId: string | null;
  assetRevision: number | null;
  reasonCode: RejectionReason | null;
  detail: string | null;
  updatedAt: string;
};

export type IngestionResult =
  | { status: 'PROCESSED'; clientEventId: string; eventId: string; assetRevision: number }
  | { status: 'REJECTED'; clientEventId: string; reasonCode: RejectionReason }
  | { status: 'PROCESSING'; clientEventId: string; retryAfterSeconds: number };
