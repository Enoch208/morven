import { z } from 'zod';
import {
  ASSET_TYPES,
  BYPASS_STATUS,
  CHECK_OUTCOMES,
  CLAIM_INFERENCE_SOURCES,
  CLAIM_TYPES,
  CRITICALITY,
  FINALIZATION_MODES,
  INCOMING_SOURCE_TYPES,
  PROPOSED_STATES,
  REVIEW_DECISION_KINDS,
  ROLES,
  SEVERITIES,
  TEST_RESULTS,
} from './enums.js';

export const LIMITS = {
  originalTextMax: 4000,
  attachmentsMax: 4,
  candidateClaimsMax: 12,
  /**
   * Spark plan: images are stored as Bytes inside a Firestore document (1 MiB hard
   * limit per document), so the client compresses each photo to at most 900 KiB.
   */
  attachmentBytesMax: 900 * 1024,
  noteMax: 1000,
  reasonMax: 1000,
  handoverAssetsMax: 50,
  /** Observed times further than this beyond server receipt are untrusted (clock skew). */
  futureSkewMinutes: 5,
  /** Staged submissions per member per UTC day (TRD §13.5, §14.2 replay/abuse). */
  stagedEventsPerMemberPerDay: 500,
  /** Bounded per-asset history the projector evaluates; beyond this it fails closed. */
  maxEventsPerAsset: 2000,
} as const;

/** Stable, collision-resistant client IDs (ULID/UUID-like). No path separators. */
export const IdSchema = z.string().regex(/^[A-Za-z0-9_-]{6,80}$/, 'invalid id');
export const AssetIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'invalid asset id');
/** Values used as Firestore path segments: UIDs, canonical event IDs and check-run IDs. */
export const UidSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'invalid uid');
export const EventIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'invalid event id');
export const CheckRunIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/, 'invalid check run id');
export const IsoDateTimeSchema = z.string().datetime({ offset: true });

export const SourceSpanSchema = z
  .object({
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
    exactQuote: z.string().min(1).max(LIMITS.originalTextMax),
  })
  .strict()
  .refine((s) => s.end > s.start, 'span end must be after start');

export const CandidateClaimV1Schema = z
  .object({
    claimType: z.enum(CLAIM_TYPES),
    proposedState: z.enum(PROPOSED_STATES),
    assetId: AssetIdSchema,
    sourceSpan: SourceSpanSchema,
    inferenceSource: z.enum(CLAIM_INFERENCE_SOURCES),
    humanConfirmed: z.boolean(),
  })
  .strict();
export type CandidateClaimV1 = z.infer<typeof CandidateClaimV1Schema>;

export const StructuredFieldsSchema = z
  .object({
    bypassStatus: z.enum(BYPASS_STATUS).optional(),
    testResult: z.enum(TEST_RESULTS).optional(),
    procedureId: z.string().min(1).max(80).optional(),
    testedComponent: z.string().min(1).max(120).optional(),
  })
  .strict();
export type StructuredFields = z.infer<typeof StructuredFieldsSchema>;

/**
 * Client staging envelope, written to orgs/{orgId}/incomingEvents/{clientEventId}.
 * TRD §8.1; `authorUid` is required by the Firestore rules (§13.2) and must equal request.auth.uid.
 */
export const IncomingEventV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    clientEventId: IdSchema,
    authorUid: z.string().min(1).max(128),
    assetId: AssetIdSchema,
    siteId: IdSchema,
    sourceType: z.enum(INCOMING_SOURCE_TYPES),
    originalText: z.string().min(1).max(LIMITS.originalTextMax),
    observedAt: IsoDateTimeSchema.nullable(),
    observedAtAuthority: z.enum(['USER_ENTERED', 'UNKNOWN']),
    declaredAttachmentPaths: z.array(z.string().min(1).max(512)).max(LIMITS.attachmentsMax),
    candidateClaims: z.array(CandidateClaimV1Schema).max(LIMITS.candidateClaimsMax),
    structuredFields: StructuredFieldsSchema.nullable().optional(),
    supersedesEventId: z.string().min(1).max(100).nullable(),
    synthetic: z.boolean(),
  })
  .strict();
export type IncomingEventV1 = z.infer<typeof IncomingEventV1Schema>;

// ---------------------------------------------------------------------------
// Policy definitions (TRD §10.2). Data only: a fixed allow-list of operators
// is interpreted by hardcoded TypeScript evaluators. Nothing is eval'd.
// ---------------------------------------------------------------------------

export const EvidenceRequirementSchema = z
  .object({
    kind: z.literal('EVIDENCE'),
    code: z.string().regex(/^[A-Z0-9_]{3,64}$/),
    description: z.string().min(1).max(300),
    eventType: z.enum(['INSPECTION_RECORD', 'FUNCTIONAL_TEST']),
    key: z.enum(['bypassStatus', 'testResult']),
    operator: z.literal('EQUALS'),
    value: z.string(),
    /** Values that directly demonstrate a violated condition (=> FAIL). Others => UNKNOWN. */
    failingValues: z.array(z.string()),
    mustBeAfter: z.literal('REPAIR_CLAIM'),
    qualifiedRoles: z.array(z.enum(ROLES)).min(1),
    severity: z.enum(SEVERITIES),
  })
  .strict();

export const NoOpenFaultRequirementSchema = z
  .object({
    kind: z.literal('NO_OPEN_FAULT_REPORT'),
    code: z.string().regex(/^[A-Z0-9_]{3,64}$/),
    description: z.string().min(1).max(300),
    severity: z.enum(SEVERITIES),
  })
  .strict();

export const PolicyRequirementSchema = z.discriminatedUnion('kind', [
  EvidenceRequirementSchema,
  NoOpenFaultRequirementSchema,
]);
export type PolicyRequirement = z.infer<typeof PolicyRequirementSchema>;
export type EvidenceRequirement = z.infer<typeof EvidenceRequirementSchema>;

export const PolicyVersionSchema = z
  .object({
    schemaVersion: z.literal(1),
    policyId: z.string().regex(/^[A-Z0-9_]{3,64}$/),
    policyVersion: z.number().int().positive(),
    title: z.string().min(1).max(200),
    appliesToAssetTypes: z.array(z.enum(ASSET_TYPES)).min(1),
    transition: z.literal('CLAIMED_RESTORED -> RECORDED_VERIFIED'),
    mandatory: z.array(PolicyRequirementSchema).min(1),
    requiresHumanVerification: z.boolean(),
    verifierRoles: z.array(z.enum(ROLES)).min(1),
    allowOpenActionTransfer: z.boolean(),
    /** Qualifying evidence must be observed within this many hours after the repair claim. */
    maxAgeHours: z.number().positive(),
    /** Differing qualifying observations within this window are a contemporaneous conflict. */
    contemporaneousWindowMinutes: z.number().nonnegative(),
    demoPolicyNotice: z.string(),
  })
  .strict();
export type PolicyVersion = z.infer<typeof PolicyVersionSchema>;

// ---------------------------------------------------------------------------
// Callable command requests (TRD §8.3). Every request names the active org
// explicitly; authorization is resolved from server-side membership only.
// ---------------------------------------------------------------------------

const OrgScoped = { orgId: IdSchema };

export const CreateHandoverRequestSchema = z
  .object({
    ...OrgScoped,
    siteId: IdSchema,
    assetIds: z.array(AssetIdSchema).min(1).max(LIMITS.handoverAssetsMax),
    outgoingShiftId: IdSchema,
    incomingShiftId: IdSchema,
    windowStart: IsoDateTimeSchema.nullable().optional(),
    windowEnd: IsoDateTimeSchema.nullable().optional(),
    participantUids: z.array(UidSchema).max(20).optional(),
    idempotencyKey: IdSchema,
  })
  .strict();

export const AssignActionRequestSchema = z
  .object({
    ...OrgScoped,
    handoverId: IdSchema,
    actionId: IdSchema.optional(),
    assetId: AssetIdSchema.optional(),
    assigneeUid: UidSchema,
    expectedRevision: z.number().int().positive(),
  })
  .strict()
  .refine((r) => Boolean(r.actionId) !== Boolean(r.assetId), 'provide exactly one of actionId or assetId');

export const AcknowledgeActionRequestSchema = z
  .object({
    ...OrgScoped,
    handoverId: IdSchema,
    actionId: IdSchema,
    acceptResponsibility: z.literal(true),
    note: z.string().max(LIMITS.noteMax).optional(),
    expectedRevision: z.number().int().positive(),
  })
  .strict();

export const RecordVerificationRequestSchema = z
  .object({
    ...OrgScoped,
    assetId: AssetIdSchema,
    expectedCheckRunId: CheckRunIdSchema,
    citedEvidenceIds: z.array(z.string().min(1).max(100)).min(1).max(20),
    confirmation: z.literal(true),
    note: z.string().max(LIMITS.noteMax).optional(),
  })
  .strict();

export const FinalizeHandoverRequestSchema = z
  .object({
    ...OrgScoped,
    handoverId: IdSchema,
    mode: z.enum(FINALIZATION_MODES),
    expectedRevision: z.number().int().positive(),
    idempotencyKey: IdSchema,
    note: z.string().max(LIMITS.noteMax).optional(),
  })
  .strict();

export const RecordReviewDecisionRequestSchema = z
  .object({
    ...OrgScoped,
    assetId: AssetIdSchema,
    kind: z.enum(REVIEW_DECISION_KINDS),
    reason: z.string().min(1).max(LIMITS.reasonMax),
    eventIds: z.array(EventIdSchema).max(20),
    checkRunId: CheckRunIdSchema.optional(),
    idempotencyKey: IdSchema,
  })
  .strict();

export const ExportEvidenceBundleRequestSchema = z.object({ ...OrgScoped, handoverId: IdSchema }).strict();

export const DEMO_SCENARIOS = ['BASELINE', 'FACP02_DISCREPANCY'] as const;
export type DemoScenario = (typeof DEMO_SCENARIOS)[number];

export const StartDemoSessionRequestSchema = z
  .object({
    role: z.enum(['TECHNICIAN', 'SHIFT_LEAD', 'SUPERVISOR']),
    scenario: z.enum(DEMO_SCENARIOS).default('BASELINE'),
  })
  .strict();

export const SwitchDemoRoleRequestSchema = z
  .object({ ...OrgScoped, role: z.enum(['TECHNICIAN', 'SHIFT_LEAD', 'SUPERVISOR']) })
  .strict();

export const RequestDemoResetRequestSchema = z
  .object({ sessionId: IdSchema, scenario: z.enum(DEMO_SCENARIOS).default('BASELINE') })
  .strict();

export const CheckOutcomeSchema = z.enum(CHECK_OUTCOMES);
export const CriticalitySchema = z.enum(CRITICALITY);

// ---------------------------------------------------------------------------
// Spark-plan ingestion endpoints (Cloud Functions trigger replaced by HTTP; see
// docs/BACKEND.md "Hosting on the Spark plan"). Both are idempotent.
// ---------------------------------------------------------------------------

export const IngestRequestSchema = z.object({ ...OrgScoped, clientEventId: IdSchema }).strict();
export type IngestRequest = z.infer<typeof IngestRequestSchema>;

export const SweepRequestSchema = z.object({ ...OrgScoped, after: IdSchema.nullable().optional() }).strict();
export type SweepRequest = z.infer<typeof SweepRequestSchema>;
