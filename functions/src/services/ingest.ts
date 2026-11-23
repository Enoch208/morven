import type { Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import {
  canonicalEventId,
  parseAttachmentPath,
  type IngestionResult,
  type ProcessingRecord,
} from '@morven/domain';
import { policyDocId } from '@morven/policy';
import { toMembership } from './authz.js';
import { toAssetIdentity, toPolicy } from './convert.js';
import { buildCanonicalEvent, validateIncoming, type AttachmentMeta } from './ingest-core.js';
import { refs } from './paths.js';

export type StorageLookup = (path: string) => Promise<AttachmentMeta | null>;

/**
 * Accept one staged submission into the append-only ledger (TRD §11.1–11.3).
 *
 * Triggers are at-least-once: the canonical event ID is derived from the stable
 * clientEventId and created only if absent, the asset revision increments only on
 * that first insert, and a missing processing status is repaired on replay.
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
  const raw = pre.data() as Record<string, unknown>;

  // Verify Storage objects before the transaction: no external calls inside it (TRD §11.3).
  const attachments: Record<string, AttachmentMeta | null> = {};
  const declared = Array.isArray(raw.declaredAttachmentPaths) ? raw.declaredAttachmentPaths.slice(0, 4) : [];
  for (const path of declared) {
    if (typeof path === 'string' && parseAttachmentPath(path)?.orgId === orgId) {
      attachments[path] = await lookupAttachment(path);
    }
  }

  const eventId = canonicalEventId(clientEventId);
  return db.runTransaction(async (tx) => {
    const authorUid = typeof raw.authorUid === 'string' && raw.authorUid.length > 0 ? raw.authorUid : '__none__';
    const assetId = typeof raw.assetId === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(raw.assetId) ? raw.assetId : null;
    const supersedesId = typeof raw.supersedesEventId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(raw.supersedesEventId) ? raw.supersedesEventId : null;

    const [acceptedSnap, processingSnap, memberSnap, orgSnap, assetSnap, supersedesSnap] = await Promise.all([
      tx.get(r.event(orgId, eventId)),
      tx.get(r.processing(orgId, clientEventId)),
      tx.get(r.member(orgId, authorUid)),
      tx.get(r.org(orgId)),
      assetId ? tx.get(r.asset(orgId, assetId)) : Promise.resolve(null),
      supersedesId ? tx.get(r.event(orgId, supersedesId)) : Promise.resolve(null),
    ]);
    const asset = toAssetIdentity(orgId, assetSnap?.data());
    const policySnap = asset ? await tx.get(r.policyVersion(orgId, policyDocId(asset.policyId, asset.policyVersion))) : null;

    const setProcessing = (rec: Omit<ProcessingRecord, 'clientEventId' | 'updatedAt'>) =>
      tx.set(r.processing(orgId, clientEventId), { clientEventId, updatedAt: now(), ...rec });

    // Replay of an already-accepted event: repair status, never insert twice.
    if (acceptedSnap.exists) {
      const rev = acceptedSnap.get('assetRevision') as number;
      if (processingSnap.get('status') !== 'PROCESSED') {
        setProcessing({ status: 'PROCESSED', eventId, assetRevision: rev, reasonCode: null, detail: null });
      }
      return { status: 'PROCESSED', clientEventId, eventId, assetRevision: rev } satisfies IngestionResult;
    }
    if (processingSnap.get('status') === 'REJECTED') {
      return { status: 'REJECTED', clientEventId, reasonCode: processingSnap.get('reasonCode') } satisfies IngestionResult;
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

/** Storage metadata lookup via the Admin SDK (server-observed type, size, checksum). */
export function storageLookup(bucket: { file: (p: string) => { getMetadata: () => Promise<[Record<string, unknown>, ...unknown[]]> } }): StorageLookup {
  return async (path) => {
    try {
      const [meta] = await bucket.file(path).getMetadata();
      return {
        contentType: String(meta.contentType ?? ''),
        size: Number(meta.size ?? 0),
        md5Hash: typeof meta.md5Hash === 'string' ? meta.md5Hash : null,
      };
    } catch (err) {
      if ((err as { code?: number }).code === 404) return null;
      logger.warn('attachment metadata lookup failed', { path });
      throw err; // transient: let the trigger retry
    }
  };
}
