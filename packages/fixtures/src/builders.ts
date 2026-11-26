import type {
  ClaimType,
  EvidenceEvent,
  IncomingSourceType,
  ParsedClaim,
  ProposedState,
  Role,
  StructuredFields,
} from '@morven/domain';

/**
 * Builders for synthetic canonical events. Used by unit tests, the benchmark corpus
 * and demo seeding so every fixture is schema-complete (TRD §16.1).
 */
export type ClaimSpec = {
  claimType: ClaimType;
  proposedState: ProposedState;
  /** Exact quote; must occur exactly once in the text. Defaults to the whole text. */
  quote?: string;
  humanConfirmed?: boolean;
  inferenceSource?: ParsedClaim['inferenceSource'];
};

export type EventSpec = {
  id: string;
  assetId: string;
  sourceType: IncomingSourceType;
  text: string;
  /** ISO-8601 with offset, or null when unknown. */
  observedAt: string | null;
  observedAtAuthority?: EvidenceEvent['observedAtAuthority'];
  /** Defaults to observedAt (or the fixed DEFAULT_RECORDED_AT if unknown). */
  recordedAt?: string;
  authorUid?: string;
  authorRole?: Role;
  structuredFields?: StructuredFields | null;
  claims?: ClaimSpec[];
  supersedesEventId?: string | null;
  orgId?: string;
  siteId?: string;
  assetRevision?: number;
};

export const DEFAULT_ORG_ID = 'demo_morven_01';
export const DEFAULT_SITE_ID = 'north_quay';
export const DEFAULT_RECORDED_AT = '2026-11-22T18:00:00+01:00';

export function buildClaims(text: string, specs: ClaimSpec[] = []): ParsedClaim[] {
  return specs.map((c, i) => {
    const quote = c.quote ?? text;
    const start = text.indexOf(quote);
    if (start < 0) throw new Error(`fixture quote not found: "${quote}"`);
    if (text.indexOf(quote, start + 1) >= 0) throw new Error(`fixture quote ambiguous: "${quote}"`);
    return {
      claimId: `clm_${String(i + 1).padStart(3, '0')}`,
      claimType: c.claimType,
      proposedState: c.proposedState,
      sourceSpan: { start, end: start + quote.length, exactQuote: quote },
      inferenceSource: c.inferenceSource ?? 'HUMAN_ENTRY',
      inferenceSourceReportedBy: 'CLIENT',
      humanConfirmed: c.humanConfirmed ?? true,
      validationStatus: 'SOURCE_EXACT',
    };
  });
}

export function buildEvent(spec: EventSpec): EvidenceEvent {
  return {
    schemaVersion: 1,
    eventId: spec.id,
    clientEventId: spec.id.replace(/^evt_/, ''),
    orgId: spec.orgId ?? DEFAULT_ORG_ID,
    siteId: spec.siteId ?? DEFAULT_SITE_ID,
    assetId: spec.assetId,
    authorUid: spec.authorUid ?? 'synthetic_technician',
    authorRole: spec.authorRole ?? 'TECHNICIAN',
    sourceType: spec.sourceType,
    originalText: spec.text,
    observedAt: spec.observedAt,
    observedAtAuthority: spec.observedAtAuthority ?? (spec.observedAt ? 'USER_ENTERED' : 'UNKNOWN'),
    recordedAt: spec.recordedAt ?? spec.observedAt ?? DEFAULT_RECORDED_AT,
    supersedesEventId: spec.supersedesEventId ?? null,
    attachments: [],
    structuredFields: spec.structuredFields ?? null,
    parsedClaims: buildClaims(spec.text, spec.claims),
    assetRevision: spec.assetRevision ?? 0,
    incomingPayloadHash: 'fixture',
    recordHash: 'fixture',
    synthetic: true,
  };
}

/** Shorthands for the common demo event shapes. */
export const claimRestored = (id: string, assetId: string, observedAt: string | null, text = 'Fault cleared; ready for handover', extra: Partial<EventSpec> = {}) =>
  buildEvent({
    id,
    assetId,
    sourceType: 'HUMAN_NOTE',
    text,
    observedAt,
    claims: [{ claimType: 'RESTORATION_CLAIM', proposedState: 'CLAIMED_RESTORED' }],
    ...extra,
  });

export const bypassInspection = (id: string, assetId: string, observedAt: string | null, bypassStatus: 'ON' | 'OFF' | 'UNKNOWN', extra: Partial<EventSpec> = {}) =>
  buildEvent({
    id,
    assetId,
    sourceType: 'INSPECTION_RECORD',
    text: `Inspection: zone bypass ${bypassStatus}`,
    observedAt,
    structuredFields: { bypassStatus },
    ...extra,
  });

export const functionalTest = (id: string, assetId: string, observedAt: string | null, testResult: 'PASS' | 'FAIL' | 'NOT_RUN', extra: Partial<EventSpec> = {}) =>
  buildEvent({
    id,
    assetId,
    sourceType: 'FUNCTIONAL_TEST',
    text: `Functional test result: ${testResult}`,
    observedAt,
    structuredFields: { testResult },
    ...extra,
  });

export const faultReport = (id: string, assetId: string, observedAt: string | null, text = 'Fault present again', extra: Partial<EventSpec> = {}) =>
  buildEvent({
    id,
    assetId,
    sourceType: 'HUMAN_NOTE',
    text,
    observedAt,
    claims: [{ claimType: 'FAULT_REPORTED', proposedState: 'FAULT_PRESENT' }],
    ...extra,
  });
