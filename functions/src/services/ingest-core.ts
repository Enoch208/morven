import { createHash } from 'node:crypto';
import {
  IncomingEventV1Schema,
  LIMITS,
  canonicalEventId,
  canonicalJson,
  isExactSpan,
  parseAttachmentPath,
  type AssetIdentity,
  type EvidenceAttachment,
  type EvidenceEvent,
  type IncomingEventV1,
  type Membership,
  type ParsedClaim,
  type PolicyVersion,
  type RejectionReason,
} from '@morven/domain';
import { allowedStructuredKeys, qualifiedRolesFor } from '@morven/policy';

/**
 * Pure ingestion validation (TRD §8.1, §11.3 `assertAuthorizedAndValid`).
 * Side-effect free so it is safe inside a retrying Firestore transaction.
 */

export type AttachmentMeta = { contentType: string; size: number; md5Hash: string | null; authorUid: string | null };

export type IngestContext = {
  orgId: string;
  /** Document ID of the staging record; must equal the envelope's clientEventId. */
  docId: string;
  member: Membership | null;
  asset: AssetIdentity | null;
  policy: PolicyVersion | null;
  /** Server-observed Storage metadata for each declared path (null if missing). */
  attachments: Record<string, AttachmentMeta | null>;
  /** The event named by supersedesEventId, if any, as read from the canonical ledger. */
  supersedesTarget: Pick<EvidenceEvent, 'eventId' | 'assetId'> | null;
};

export type ValidationOutcome =
  | { ok: true; incoming: IncomingEventV1; attachments: EvidenceAttachment[]; claims: ParsedClaim[] }
  | { ok: false; reasonCode: RejectionReason; detail: string };

const PRIVILEGED_KEYS = ['bypassStatus', 'testResult'] as const;
const reject = (reasonCode: RejectionReason, detail: string): ValidationOutcome => ({ ok: false, reasonCode, detail });

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

export function validateIncoming(raw: unknown, ctx: IngestContext): ValidationOutcome {
  // Size limits first so oversize payloads get a specific reason (TRD §8.2 TOO_LARGE).
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    if (typeof r.originalText === 'string' && r.originalText.length > LIMITS.originalTextMax)
      return reject('TOO_LARGE', 'originalText exceeds 4000 characters');
    if (Array.isArray(r.candidateClaims) && r.candidateClaims.length > LIMITS.candidateClaimsMax)
      return reject('TOO_LARGE', 'more than 12 candidate claims');
    if (Array.isArray(r.declaredAttachmentPaths) && r.declaredAttachmentPaths.length > LIMITS.attachmentsMax)
      return reject('TOO_LARGE', 'more than 4 attachments');
  }

  const parsed = IncomingEventV1Schema.safeParse(raw);
  if (!parsed.success) return reject('BAD_SCHEMA', parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ').slice(0, 500));
  const inc = parsed.data;
  if (inc.clientEventId !== ctx.docId) return reject('BAD_SCHEMA', 'clientEventId does not match document id');

  // Authorization is re-checked at ingestion time: a member disabled after queuing cannot ingest.
  const m = ctx.member;
  if (!m || !m.active || m.orgId !== ctx.orgId || m.memberId !== inc.authorUid)
    return reject('NO_MEMBERSHIP', 'author is not an active member of this organization');

  const asset = ctx.asset;
  if (!asset || asset.assetId !== inc.assetId || asset.siteId !== inc.siteId || asset.orgId !== ctx.orgId)
    return reject('INVALID_ASSET', 'asset does not exist in this organization/site');
  if (m.siteIds.length > 0 && !m.siteIds.includes(inc.siteId))
    return reject('INVALID_ASSET', 'author is not assigned to this site');
  if (!ctx.policy) return reject('INVALID_ASSET', 'asset policy version is not available');

  // Candidate claims: must reference the selected asset and an exact source span.
  for (const c of inc.candidateClaims) {
    if (c.assetId !== inc.assetId) return reject('BAD_CLAIM_SPAN', 'claim references a different asset');
    if (!isExactSpan(inc.originalText, c.sourceSpan)) return reject('BAD_CLAIM_SPAN', 'claim quote does not match original text');
  }

  // Attachments: canonical path owned by this org + event, verified server-side in Storage.
  const attachments: EvidenceAttachment[] = [];
  for (const path of inc.declaredAttachmentPaths) {
    const p = parseAttachmentPath(path);
    if (!p || p.orgId !== ctx.orgId || p.clientEventId !== inc.clientEventId)
      return reject('INVALID_EVIDENCE_PATH', `attachment path not allowed: ${path}`);
    const meta = ctx.attachments[path];
    if (!meta) return reject('MISSING_ATTACHMENT', `attachment not found: ${path}`);
    const expectedType = p.ext === 'png' ? 'image/png' : 'image/jpeg';
    if (meta.contentType !== expectedType) return reject('INVALID_EVIDENCE_PATH', `attachment type mismatch: ${path}`);
    if (meta.size <= 0 || meta.size > LIMITS.attachmentBytesMax) return reject('TOO_LARGE', `attachment too large: ${path}`);
    // The object must have been uploaded by this event's author (Storage rules bind it).
    if (meta.authorUid !== inc.authorUid) return reject('INVALID_EVIDENCE_PATH', `attachment was not uploaded by the author: ${path}`);
    attachments.push({ path, contentType: expectedType, size: meta.size, md5Hash: meta.md5Hash });
  }
  if (new Set(inc.declaredAttachmentPaths).size !== inc.declaredAttachmentPaths.length)
    return reject('INVALID_EVIDENCE_PATH', 'duplicate attachment path');

  // Privileged structured fields: authorized human form only, recognised by the asset policy.
  const sf = inc.structuredFields ?? null;
  const sfKeys = sf ? Object.keys(sf).filter((k) => (sf as Record<string, unknown>)[k] !== undefined) : [];
  if (sfKeys.length > 0) {
    if (inc.sourceType !== 'INSPECTION_RECORD' && inc.sourceType !== 'FUNCTIONAL_TEST')
      return reject('POLICY_REJECTED', 'structured fields are only accepted on inspection or test records');
    const allowed = allowedStructuredKeys(ctx.policy)[inc.sourceType];
    const unknownKey = sfKeys.find((k) => !allowed.has(k));
    if (unknownKey) return reject('POLICY_REJECTED', `field ${unknownKey} is not recognised for this asset policy`);
    if (sfKeys.some((k) => (PRIVILEGED_KEYS as readonly string[]).includes(k))) {
      if (!qualifiedRolesFor(ctx.policy, inc.sourceType).has(m.role))
        return reject('POLICY_REJECTED', `role ${m.role} cannot submit this record type for this asset`);
    }
  }

  // Only CORRECTION events may supersede, and they must name an existing event on the
  // same asset. Whether a correction takes effect is decided by the engine (author,
  // verifier role or CONFIRM_CORRECTION review), never by ingestion alone.
  if (inc.supersedesEventId && inc.sourceType !== 'CORRECTION')
    return reject('POLICY_REJECTED', 'only a CORRECTION may supersede another event');
  if (inc.sourceType === 'CORRECTION' && !inc.supersedesEventId)
    return reject('POLICY_REJECTED', 'a correction must reference the event it supersedes');
  if (inc.supersedesEventId) {
    const t = ctx.supersedesTarget;
    if (!t || t.eventId !== inc.supersedesEventId || t.assetId !== inc.assetId)
      return reject('POLICY_REJECTED', 'superseded event does not exist on this asset');
  }

  const claims: ParsedClaim[] = inc.candidateClaims.map((c, i) => ({
    claimId: `clm_${String(i + 1).padStart(3, '0')}`,
    claimType: c.claimType,
    proposedState: c.proposedState,
    sourceSpan: c.sourceSpan,
    inferenceSource: c.inferenceSource,
    inferenceSourceReportedBy: 'CLIENT',
    humanConfirmed: c.humanConfirmed,
    validationStatus: 'SOURCE_EXACT',
  }));

  return { ok: true, incoming: inc, attachments, claims };
}

/** Canonical ledger record (TRD §7.2) with deterministic payload + record hashes. */
export function buildCanonicalEvent(
  v: Extract<ValidationOutcome, { ok: true }>,
  ctx: { orgId: string; authorRole: Membership['role']; orgSynthetic: boolean },
  recordedAt: string,
  assetRevision: number,
): EvidenceEvent {
  const inc = v.incoming;
  const base: Omit<EvidenceEvent, 'recordHash'> = {
    schemaVersion: 1,
    eventId: canonicalEventId(inc.clientEventId),
    clientEventId: inc.clientEventId,
    orgId: ctx.orgId,
    siteId: inc.siteId,
    assetId: inc.assetId,
    authorUid: inc.authorUid,
    authorRole: ctx.authorRole,
    sourceType: inc.sourceType,
    originalText: inc.originalText,
    observedAt: inc.observedAt,
    observedAtAuthority: inc.observedAt ? inc.observedAtAuthority : 'UNKNOWN',
    recordedAt,
    supersedesEventId: inc.supersedesEventId,
    attachments: v.attachments,
    structuredFields: inc.structuredFields ?? null,
    parsedClaims: v.claims,
    assetRevision,
    incomingPayloadHash: incomingPayloadHash(inc),
    // The tenant decides: demo tenants label everything synthetic (I-09), and a client
    // flag can never mark real-tenant evidence as synthetic.
    synthetic: ctx.orgSynthetic,
  };
  return { ...base, recordHash: sha256Hex(canonicalJson(base)) };
}

export function incomingPayloadHash(inc: IncomingEventV1): string {
  return sha256Hex(canonicalJson(inc));
}
