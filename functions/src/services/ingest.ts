import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { logger } from './log.js';
import {
  IncomingEventV1Schema,
  LIMITS,
  attachmentDocPath,
  canonicalEventId,
  parseAttachmentPath,
  type IngestionResult,
  type ProcessingRecord,
} from '@morven/domain';
import { policyDocId } from '@morven/policy';
import { toMembership } from './authz.js';
import { toAssetIdentity, toPolicy } from './convert.js';
import { buildCanonicalEvent, incomingPayloadHash, validateIncoming, type AttachmentMeta } from './ingest-core.js';
import { refs } from './paths.js';

export type AttachmentLookup = (path: string) => Promise<AttachmentMeta | null>;

const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const ASSET_RE = /^[A-Za-z0-9_-]{1,40}$/;
/** UIDs are used in document paths; anything not ID-shaped resolves to no member. */
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** Hash of the staged payload, or null if it is not a valid envelope. */
function stagedHash(raw: unknown): string | null {
  const parsed = IncomingEventV1Schema.safeParse(raw);
  return parsed.success ? incomingPayloadHash(parsed.data) : null;
}

/**
 * Accept one staged submission into the append-only ledger (TRD §11.1–11.3).
 *
 * Triggers are at-least-once: the canonical event ID is derived from the stable
 * clientEventId and created only if absent, the asset revision increments only on
 * that first insert, and a missing processing status is repaired on replay. A replay
 * is honoured only if the staged payload hash matches the accepted event's hash, so a
 * colliding ID can never be reported as "processed" against someone else's record.
 */
export async function processIncomingEvent(
  db: Firestore,
  orgId: string,
  clientEventId: string,
  lookupAttachment: AttachmentLookup,
  now: () => string,
): Promise<IngestionResult> {
  const r = refs(db);
  const incomingRef = r.incoming(orgId, clientEventId);
  const pre = await incomingRef.get();
  if (!pre.exists) return { status: 'REJECTED', clientEventId, reasonCode: 'BAD_SCHEMA' };
  const preRaw = pre.data() as Record<string, unknown>;

  // Verify attachments before the transaction: no external calls inside it (TRD §11.3).
  const attachments: Record<string, AttachmentMeta | null> = {};
  const declared = Array.isArray(preRaw.declaredAttachmentPaths) ? preRaw.declaredAttachmentPaths.slice(0, LIMITS.attachmentsMax) : [];
  for (const path of declared) {
    if (typeof path === 'string' && parseAttachmentPath(path)?.orgId === orgId) {
      attachments[path] = await lookupAttachment(path);
    }
  }

  const eventId = canonicalEventId(clientEventId);
  return db.runTransaction(async (tx) => {
    // Re-read inside the transaction: a demo reset may have deleted it meanwhile.
    const incomingSnap = await tx.get(incomingRef);
    if (!incomingSnap.exists) return { status: 'REJECTED', clientEventId, reasonCode: 'BAD_SCHEMA' } satisfies IngestionResult;
    const raw = incomingSnap.data() as Record<string, unknown>;

    const authorUid = typeof raw.authorUid === 'string' && UID_RE.test(raw.authorUid) ? raw.authorUid : '__none__';
    const assetId = typeof raw.assetId === 'string' && ASSET_RE.test(raw.assetId) ? raw.assetId : null;
    const supersedesId = typeof raw.supersedesEventId === 'string' && ID_RE.test(raw.supersedesEventId) ? raw.supersedesEventId : null;
    const day = now().slice(0, 10);
    const usageRef = r.usage(orgId, `${authorUid}_${day}`);

    const [acceptedSnap, processingSnap, memberSnap, orgSnap, assetSnap, supersedesSnap, usageSnap] = await Promise.all([
      tx.get(r.event(orgId, eventId)),
      tx.get(r.processing(orgId, clientEventId)),
      tx.get(r.member(orgId, authorUid)),
      tx.get(r.org(orgId)),
      assetId ? tx.get(r.asset(orgId, assetId)) : Promise.resolve(null),
      supersedesId ? tx.get(r.event(orgId, supersedesId)) : Promise.resolve(null),
      tx.get(usageRef),
    ]);
    const asset = toAssetIdentity(orgId, assetSnap?.data());
    const policySnap = asset ? await tx.get(r.policyVersion(orgId, policyDocId(asset.policyId, asset.policyVersion))) : null;

    const setProcessing = (rec: Omit<ProcessingRecord, 'clientEventId' | 'updatedAt'>) =>
      tx.set(r.processing(orgId, clientEventId), { clientEventId, updatedAt: now(), ...rec });

    if (acceptedSnap.exists) {
      const rev = acceptedSnap.get('assetRevision') as number;
      if (acceptedSnap.get('incomingPayloadHash') !== stagedHash(raw)) {
        // Same canonical ID, different payload (e.g. colliding with a seeded event).
        if (processingSnap.get('status') !== 'REJECTED') {
          setProcessing({ status: 'REJECTED', eventId: null, assetRevision: null, reasonCode: 'POLICY_REJECTED', detail: 'clientEventId collides with an existing event' });
        }
        return { status: 'REJECTED', clientEventId, reasonCode: 'POLICY_REJECTED' } satisfies IngestionResult;
      }
      // Genuine replay of an accepted event: repair status, never insert twice.
      if (processingSnap.get('status') !== 'PROCESSED') {
        setProcessing({ status: 'PROCESSED', eventId, assetRevision: rev, reasonCode: null, detail: null });
      }
      return { status: 'PROCESSED', clientEventId, eventId, assetRevision: rev } satisfies IngestionResult;
    }
    if (processingSnap.get('status') === 'REJECTED') {
      return { status: 'REJECTED', clientEventId, reasonCode: processingSnap.get('reasonCode') } satisfies IngestionResult;
    }

    // Per-member daily cap on staged submissions (TRD §13.5, §14.2).
    const used = (usageSnap.get('count') as number | undefined) ?? 0;
    tx.set(usageRef, { uid: authorUid, day, count: used + 1, updatedAt: now() });
    if (used >= LIMITS.stagedEventsPerMemberPerDay) {
      setProcessing({ status: 'REJECTED', eventId: null, assetRevision: null, reasonCode: 'RATE_LIMITED', detail: 'daily submission limit reached' });
      return { status: 'REJECTED', clientEventId, reasonCode: 'RATE_LIMITED' } satisfies IngestionResult;
    }

    const supersedesData = supersedesSnap?.data();
    const v = validateIncoming(raw, {
      orgId,
      docId: clientEventId,
      member: toMembership(orgId, authorUid, memberSnap.data()),
      asset,
      policy: toPolicy(policySnap?.data()),
      attachments,
      supersedesTarget: supersedesData ? { eventId: supersedesData.eventId, assetId: supersedesData.assetId } : null,
    });
    if (!v.ok) {
      setProcessing({ status: 'REJECTED', eventId: null, assetRevision: null, reasonCode: v.reasonCode, detail: v.detail });
      return { status: 'REJECTED', clientEventId, reasonCode: v.reasonCode } satisfies IngestionResult;
    }

    const nextRevision = ((assetSnap?.get('revision') as number | undefined) ?? 0) + 1;
    const event = buildCanonicalEvent(
      v,
      { orgId, authorRole: memberSnap.get('role'), orgSynthetic: orgSnap.get('synthetic') === true },
      now(),
      nextRevision,
    );
    tx.create(r.event(orgId, eventId), event);
    tx.update(r.asset(orgId, v.incoming.assetId), { revision: nextRevision, lastCanonicalEventId: eventId });
    setProcessing({ status: 'PROCESSED', eventId, assetRevision: nextRevision, reasonCode: null, detail: null });
    return { status: 'PROCESSED', clientEventId, eventId, assetRevision: nextRevision } satisfies IngestionResult;
  });
}

/** Detect the image type from its leading bytes; client-declared MIME is not proof. */
export function sniffImageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((b, i) => bytes[i] === b)) return 'image/png';
  return null;
}

/**
 * Attachment lookup for the Spark plan: the bytes live in a create-only Firestore
 * document (see `attachmentDocPath`). Size, MD5 and content type are computed by the
 * server from the stored bytes; a declared type that the magic bytes do not confirm
 * is reported as `application/octet-stream`, so ingestion rejects it.
 */
export function firestoreAttachmentLookup(db: Firestore): AttachmentLookup {
  return async (path) => {
    const docPath = attachmentDocPath(path);
    if (!docPath) return null;
    const snap = await db.doc(docPath).get(); // transient errors propagate and are retried
    if (!snap.exists) return null;
    const data = snap.get('data') as { toUint8Array?: () => Uint8Array } | Uint8Array | undefined;
    const bytes = data instanceof Uint8Array ? data : typeof data?.toUint8Array === 'function' ? data.toUint8Array() : null;
    if (!bytes) return { contentType: 'application/octet-stream', size: 0, md5Hash: null, authorUid: null };
    const declared = snap.get('contentType');
    const sniffed = sniffImageType(bytes);
    const authorUid = snap.get('authorUid');
    return {
      contentType: sniffed && sniffed === declared ? sniffed : 'application/octet-stream',
      size: bytes.length,
      md5Hash: createHash('md5').update(bytes).digest('base64'),
      authorUid: typeof authorUid === 'string' ? authorUid : null,
    };
  };
}
