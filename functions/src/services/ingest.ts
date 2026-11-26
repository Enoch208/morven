import type { Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import {
  IncomingEventV1Schema,
  LIMITS,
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

export type StorageLookup = (path: string) => Promise<AttachmentMeta | null>;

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
  lookupAttachment: StorageLookup,
  now: () => string,
): Promise<IngestionResult> {
  const r = refs(db);
  const incomingRef = r.incoming(orgId, clientEventId);
  const pre = await incomingRef.get();
  if (!pre.exists) return { status: 'REJECTED', clientEventId, reasonCode: 'BAD_SCHEMA' };
  const preRaw = pre.data() as Record<string, unknown>;

  // Verify Storage objects before the transaction: no external calls inside it (TRD §11.3).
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

/** Storage metadata lookup via the Admin SDK (server-observed type, size, checksum, uploader). */
export function storageLookup(bucket: { file: (p: string) => { getMetadata: () => Promise<[Record<string, unknown>, ...unknown[]]> } }): StorageLookup {
  return async (path) => {
    try {
      const [meta] = await bucket.file(path).getMetadata();
      const custom = (meta.metadata ?? {}) as Record<string, unknown>;
      return {
        contentType: String(meta.contentType ?? ''),
        size: Number(meta.size ?? 0),
        md5Hash: typeof meta.md5Hash === 'string' ? meta.md5Hash : null,
        authorUid: typeof custom.authorUid === 'string' ? custom.authorUid : null,
      };
    } catch (err) {
      if ((err as { code?: number }).code === 404) return null;
      logger.warn('attachment metadata lookup failed', { path });
      throw err; // transient: let the trigger retry
    }
  };
}
