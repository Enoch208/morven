// Shared state vocabulary. Source of truth: TRD §6.2, §6.3, §8.1 and PRD §8.1.

export const ROLES = ['TECHNICIAN', 'SHIFT_LEAD', 'SUPERVISOR', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const ASSET_TYPES = ['FIRE_ALARM_PANEL', 'GENERATOR', 'ACCESS_DOOR'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export const CRITICALITY = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type Criticality = (typeof CRITICALITY)[number];

/** Source types a client may submit through the staging envelope (TRD §8.1). */
export const INCOMING_SOURCE_TYPES = [
  'HUMAN_NOTE',
  'INSPECTION_RECORD',
  'FUNCTIONAL_TEST',
  'CORRECTION',
] as const;
export type IncomingSourceType = (typeof INCOMING_SOURCE_TYPES)[number];

export const OBSERVED_AT_AUTHORITY = ['USER_ENTERED', 'SOURCE_METADATA', 'UNKNOWN'] as const;
export type ObservedAtAuthority = (typeof OBSERVED_AT_AUTHORITY)[number];

export const CLAIM_TYPES = [
  'RESTORATION_CLAIM',
  'FAULT_REPORTED',
  'BYPASS_STATUS',
  'TEST_RESULT',
  'OTHER',
] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const PROPOSED_STATES = [
  'CLAIMED_RESTORED',
  'FAULT_PRESENT',
  'TEST_PASSED',
  'TEST_FAILED',
  'UNKNOWN',
] as const;
export type ProposedState = (typeof PROPOSED_STATES)[number];

export const CLAIM_INFERENCE_SOURCES = ['ON_DEVICE', 'IN_CLOUD', 'HUMAN_ENTRY'] as const;
export type ClaimInferenceSource = (typeof CLAIM_INFERENCE_SOURCES)[number];

export const BYPASS_STATUS = ['ON', 'OFF', 'UNKNOWN'] as const;
export type BypassStatus = (typeof BYPASS_STATUS)[number];

export const TEST_RESULTS = ['PASS', 'FAIL', 'NOT_RUN'] as const;
export type TestResult = (typeof TEST_RESULTS)[number];

/** Outbox / processing states (PRD §8.1, TRD §7.5). */
export const SYNC_STATES = ['LOCAL_ONLY', 'QUEUED', 'UPLOADING', 'STORED', 'PROCESSED', 'REJECTED'] as const;
export type SyncState = (typeof SYNC_STATES)[number];

export const PROCESSING_STATUS = ['PROCESSING', 'PROCESSED', 'REJECTED'] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUS)[number];

export const REJECTION_REASONS = [
  'NO_MEMBERSHIP',
  'BAD_SCHEMA',
  'INVALID_ASSET',
  'INVALID_EVIDENCE_PATH',
  'MISSING_ATTACHMENT',
  'BAD_CLAIM_SPAN',
  'TOO_LARGE',
  'POLICY_REJECTED',
  'RATE_LIMITED',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export const CHECK_OUTCOMES = ['PASS', 'FAIL', 'UNKNOWN', 'NOT_APPLICABLE'] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];

export const SEVERITIES = ['INFO', 'WARNING', 'BLOCKER', 'CRITICAL'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const EVIDENCE_CONFIDENCE = [
  'SOURCE_EXACT',
  'HUMAN_REPORTED',
  'TIMESTAMP_UNCERTAIN',
  'AI_SUGGESTED',
] as const;
export type EvidenceConfidence = (typeof EVIDENCE_CONFIDENCE)[number];

/** Automated documentary state (TRD §10.6) plus human-recorded final state. */
export const ASSET_STATES = [
  'UNVERIFIED',
  'CLAIMED_RESTORED',
  'NEEDS_REVIEW',
  'ELIGIBLE_FOR_HUMAN_VERIFICATION',
  'RECORDED_VERIFIED',
] as const;
export type AssetState = (typeof ASSET_STATES)[number];

export const HANDOVER_STATUS = [
  'DRAFT',
  'UNDER_REVIEW',
  'ACKNOWLEDGED_WITH_OPEN_ACTIONS',
  'FINALIZED',
] as const;
export type HandoverStatus = (typeof HANDOVER_STATUS)[number];

export const FINALIZATION_MODES = ['CLOSE_VERIFIED', 'TRANSFER_WITH_OPEN_ACTIONS'] as const;
export type FinalizationMode = (typeof FINALIZATION_MODES)[number];

export const ACTION_STATES = ['OPEN', 'ASSIGNED', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type ActionState = (typeof ACTION_STATES)[number];

export const REVIEW_DECISION_KINDS = [
  'REQUEST_CLARIFICATION',
  'CHALLENGE_EXTRACTION',
  'CONFIRM_CORRECTION',
  'DISMISS_CANDIDATE',
  'ESCALATE',
] as const;
export type ReviewDecisionKind = (typeof REVIEW_DECISION_KINDS)[number];

/** Typed error codes shared with the UI (TRD §8.4) plus server command errors. */
export const ERROR_CODES = [
  'LOCAL_MODEL_UNAVAILABLE',
  'MODEL_DOWNLOADING',
  'CLOUD_PERMISSION_REQUIRED',
  'OFFLINE',
  'SYNC_PENDING',
  'CONCURRENT_UPDATE',
  'INSUFFICIENT_ROLE',
  'REQUIRED_EVIDENCE_MISSING',
  'BAD_SOURCE_REFERENCE',
  'EXPIRED_SESSION',
  'NOT_FOUND',
  'INVALID_ARGUMENT',
  'UNASSIGNED_OPEN_ACTION',
  'NON_TRANSFERABLE_BLOCKER',
  'ALREADY_FINALIZED',
  'NOT_DEMO_SESSION',
  'RATE_LIMITED',
] as const;
export type MorvenErrorCode = (typeof ERROR_CODES)[number];

export const SCHEMA_VERSION = 1 as const;
