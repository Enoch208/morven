'use client';
import Dexie, { type Table } from 'dexie';
import { ulid } from 'ulid';
import { Bytes, doc, getDoc, getDocFromServer, setDoc, writeBatch } from 'firebase/firestore';
import {
  IncomingEventV1Schema, LIMITS, type CandidateClaimV1, type IncomingEventV1, type IncomingSourceType,
  type StructuredFields, type SyncState,
} from '@morven/domain';
import { CommandError, api } from './api';
import { firebase } from './firebase';
import { photoLimits, quotaPath } from './quota';

/**
 * IndexedDB outbox (TRD §7.5, §12.3; FRONTEND_HANDOFF §6). Drafts are saved before any network
 * or AI call. One stable clientEventId per draft; retries never regenerate it. Attachments are
 * written before the staging envelope. PROCESSED is shown only after the server says so.
 */
export type Draft = {
  clientEventId: string;
  uid: string;
  orgId: string;
  assetId: string;
  siteId: string;
  sourceType: IncomingSourceType;
  originalText: string;
  observedAt: string | null;
  observedAtAuthority: 'USER_ENTERED' | 'UNKNOWN';
  structuredFields: StructuredFields | null;
  candidateClaims: CandidateClaimV1[];
  supersedesEventId: string | null;
  attachmentIds: string[];
  state: SyncState;
  retryCount: number;
  nextAttemptAt: number;
  lastErrorCode: string | null;
  reasonCode: string | null;
  eventId: string | null;
  createdOnDeviceAt: string;
  updatedAt: string;
  /** Set when a rejected draft was resubmitted under a new ID. */
  resubmittedAs: string | null;
  resubmitOf: string | null;
  schemaVersion: 1;
};

export type LocalAttachment = {
  key: string; // `${clientEventId}/${fileName}`
  clientEventId: string;
  fileName: string; // `${imageId}.jpg|png`
  contentType: 'image/jpeg' | 'image/png';
  data: Blob;
  size: number;
  caption: string;
  uploaded: boolean;
};

export type ConsentRecord = { id: string; uid: string; orgId: string; scope: 'CLOUD_RECONCILE'; eventIds: string[]; version: 1; grantedAt: string; actorRole: string };

export type InferenceAudit = {
  inferenceId: string;
  uid: string;
  operation: 'EXTRACT_NOTE' | 'RECONCILE_HISTORY';
  requestedMode: 'ONLY_ON_DEVICE' | 'ONLY_IN_CLOUD';
  actualSource: 'ON_DEVICE' | 'IN_CLOUD' | 'NOT_EXECUTED';
  usedInputEventIds: string[];
  consentScopeId: string | null;
  sdkVersion: string;
  promptTemplateVersion: string;
  modelConfigurationLabel: string;
  startedAt: string;
  finishedAt: string | null;
  status: 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  errorCode?: string;
};

export type SyncLog = { id?: number; at: string; uid: string; clientEventId: string; from: SyncState; to: SyncState; note: string | null };

class MorvenDb extends Dexie {
  drafts!: Table<Draft, string>;
  attachments!: Table<LocalAttachment, string>;
  consentRecords!: Table<ConsentRecord, string>;
  inference!: Table<InferenceAudit, string>;
  syncLog!: Table<SyncLog, number>;
  constructor() {
    super('morven');
    this.version(1).stores({
      drafts: 'clientEventId, [uid+orgId], state, updatedAt',
      attachments: 'key, clientEventId',
      consentRecords: 'id, uid',
      inference: 'inferenceId, uid, startedAt',
      syncLog: '++id, clientEventId, at',
    });
  }
}

let _db: MorvenDb | null = null;
export const localDb = () => (_db ??= new MorvenDb());

const now = () => new Date().toISOString();
export const newClientEventId = () => `ce_${ulid()}`;
export const newImageId = () => `img_${ulid()}`;
export const evidenceDocPath = (orgId: string, ce: string, file: string) => `orgs/${orgId}/evidence/${ce}/files/${file}`;
export const evidenceLogicalPath = (orgId: string, ce: string, file: string) => `orgs/${orgId}/evidence/${ce}/${file}`;

async function transition(d: Draft, to: SyncState, patch: Partial<Draft> = {}, note: string | null = null) {
  const updated = { ...d, ...patch, state: to, updatedAt: now() };
  await localDb().drafts.put(updated);
  if (d.state !== to) await localDb().syncLog.add({ at: now(), uid: d.uid, clientEventId: d.clientEventId, from: d.state, to, note });
  return updated;
}

/** Save (or update) a draft. Only LOCAL_ONLY drafts are editable. */
export async function saveDraft(d: Omit<Draft, 'state' | 'retryCount' | 'nextAttemptAt' | 'lastErrorCode' | 'reasonCode' | 'eventId' | 'createdOnDeviceAt' | 'updatedAt' | 'resubmittedAs' | 'resubmitOf' | 'schemaVersion'> & { resubmitOf?: string | null }): Promise<Draft> {
  const existing = await localDb().drafts.get(d.clientEventId);
  if (existing && existing.state !== 'LOCAL_ONLY') throw new Error('This record was already submitted and can no longer be edited.');
  const draft: Draft = {
    ...d,
    state: 'LOCAL_ONLY', retryCount: 0, nextAttemptAt: 0, lastErrorCode: null, reasonCode: null, eventId: null,
    createdOnDeviceAt: existing?.createdOnDeviceAt ?? now(), updatedAt: now(),
    resubmittedAs: null, resubmitOf: d.resubmitOf ?? existing?.resubmitOf ?? null, schemaVersion: 1,
  };
  await localDb().drafts.put(draft);
  return draft;
}

export async function addAttachment(clientEventId: string, blob: Blob, contentType: 'image/jpeg' | 'image/png', caption: string, maxBytes: number = LIMITS.attachmentBytesMax) {
  if (blob.size < 1 || blob.size > maxBytes) throw new Error(`Each photo must be ${Math.round(maxBytes / 1024)} KiB or less after compression (this one is ${Math.round(blob.size / 1024)} KiB).`);
  const fileName = `${newImageId()}.${contentType === 'image/png' ? 'png' : 'jpg'}`;
  const a: LocalAttachment = { key: `${clientEventId}/${fileName}`, clientEventId, fileName, contentType, data: blob, size: blob.size, caption, uploaded: false };
  await localDb().attachments.put(a);
  return a;
}

/** Mark a saved draft for upload (LOCAL_ONLY → QUEUED). */
export async function queueDraft(clientEventId: string) {
  const d = await localDb().drafts.get(clientEventId);
  if (!d) throw new Error('Draft not found');
  if (d.state === 'LOCAL_ONLY') await transition(d, 'QUEUED');
}

/** Build the exact IncomingEventV1 envelope for a draft (validated locally first). */
export async function envelopeFor(d: Draft, synthetic: boolean): Promise<IncomingEventV1> {
  const atts = await localDb().attachments.where('clientEventId').equals(d.clientEventId).toArray();
  const env: IncomingEventV1 = {
    schemaVersion: 1,
    clientEventId: d.clientEventId,
    authorUid: d.uid,
    assetId: d.assetId,
    siteId: d.siteId,
    sourceType: d.sourceType,
    originalText: d.originalText,
    observedAt: d.observedAt,
    observedAtAuthority: d.observedAt ? d.observedAtAuthority : 'UNKNOWN',
    declaredAttachmentPaths: atts.map((a) => evidenceLogicalPath(d.orgId, d.clientEventId, a.fileName)),
    candidateClaims: d.candidateClaims,
    structuredFields: d.structuredFields,
    supersedesEventId: d.supersedesEventId,
    synthetic,
  };
  return IncomingEventV1Schema.parse(env);
}

const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'unavailable' })), ms))]);
const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';

/** Attempt one draft. Network problems → back to QUEUED with backoff; never a new ID. */
async function flushOne(d0: Draft, synthetic: boolean, demo: boolean): Promise<Draft> {
  const { db } = firebase();
  let d = await transition(d0, 'UPLOADING');
  try {
    // 1. Attachments first (create-only docs; a retry after a lost ack finds the doc already there).
    const atts = await localDb().attachments.where('clientEventId').equals(d.clientEventId).toArray();
    for (const a of atts) {
      if (a.uploaded) continue;
      const path = evidenceDocPath(d.orgId, d.clientEventId, a.fileName);
      const qRef = doc(db, quotaPath(d.orgId, d.uid));
      try {
        // Counted upload (upload-quota rules): the file and the uploader's counter, +1 naming
        // this file, commit in one batch. The counter is read from the server, never the cache.
        const q = await withTimeout(getDocFromServer(qRef), 15_000);
        const previous = q.exists() ? Number(q.get('count') ?? 0) : 0;
        const bytes = new Uint8Array(await a.data.arrayBuffer());
        const batch = writeBatch(db);
        batch.set(doc(db, path), { authorUid: d.uid, contentType: a.contentType, data: Bytes.fromUint8Array(bytes) });
        batch.set(qRef, { count: previous + 1, lastFile: `${d.clientEventId}/${a.fileName}` });
        await withTimeout(batch.commit(), 30_000);
      } catch (e) {
        if (!isDenied(e)) throw e;
        // A retry after a lost acknowledgement finds its own file already there.
        const existing = await withTimeout(getDoc(doc(db, path)), 15_000);
        if (!existing.exists() || existing.get('authorUid') !== d.uid) {
          const q = await withTimeout(getDocFromServer(qRef), 15_000).catch(() => null);
          const used = q?.exists() ? Number(q.get('count') ?? 0) : 0;
          const exhausted = used >= photoLimits(demo).maxFiles;
          return await transition(d, 'REJECTED', { reasonCode: exhausted ? 'UPLOAD_QUOTA_EXCEEDED' : 'ATTACHMENT_DENIED', lastErrorCode: 'permission-denied' }, exhausted ? 'photo upload quota reached' : 'attachment write denied by rules');
        }
      }
      await localDb().attachments.update(a.key, { uploaded: true });
    }
    // 2. Staging envelope (create-only; immutable).
    const env = await envelopeFor(d, synthetic);
    const stagePath = `orgs/${d.orgId}/incomingEvents/${d.clientEventId}`;
    try {
      await withTimeout(setDoc(doc(db, stagePath), env), 20_000);
    } catch (e) {
      if (!isDenied(e)) throw e;
      const existing = await withTimeout(getDoc(doc(db, stagePath)), 15_000);
      if (!existing.exists()) return await transition(d, 'REJECTED', { reasonCode: 'STAGING_DENIED', lastErrorCode: 'permission-denied' }, 'staging denied by rules');
    }
    d = await transition(d, 'STORED');
    // 3. Ingest (synchronous, idempotent).
    const r = await api.ingest({ orgId: d.orgId, clientEventId: d.clientEventId });
    if (r.status === 'PROCESSED') return await transition(d, 'PROCESSED', { eventId: r.eventId, lastErrorCode: null });
    if (r.status === 'REJECTED') return await transition(d, 'REJECTED', { reasonCode: r.reasonCode });
    return await transition(d, 'STORED', { nextAttemptAt: Date.now() + r.retryAfterSeconds * 1000 });
  } catch (e) {
    const code = e instanceof CommandError ? e.code ?? e.status : ((e as { code?: string }).code ?? (e as Error).message ?? 'error');
    if (e instanceof CommandError && e.status === 'unauthenticated') {
      return await transition(d, 'QUEUED', { lastErrorCode: 'EXPIRED_SESSION' });
    }
    const retryCount = d.retryCount + 1;
    const backoff = Math.min(60_000, 1000 * 2 ** Math.min(retryCount, 6)) * (0.5 + Math.random());
    // A draft already STORED stays STORED: only ingest needs repeating.
    const back: SyncState = d.state === 'STORED' ? 'STORED' : 'QUEUED';
    return await transition(d, back, { retryCount, nextAttemptAt: Date.now() + backoff, lastErrorCode: String(code) }, 'retry scheduled');
  }
}

let flushing: Promise<void> | null = null;

/**
 * Flush the current user's queue for one org. Bounded concurrency of one; never uploads under a
 * different identity than the draft's author.
 */
export function flushOutbox(uid: string, orgId: string, synthetic: boolean, force = false, demo = synthetic): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const current = firebase().auth.currentUser;
      if (!current || current.uid !== uid) return;
      const items = (await localDb().drafts.where('[uid+orgId]').equals([uid, orgId]).toArray())
        .filter((d) => d.state === 'QUEUED' || d.state === 'UPLOADING' || d.state === 'STORED')
        .filter((d) => force || d.nextAttemptAt <= Date.now())
        .sort((a, b) => a.createdOnDeviceAt.localeCompare(b.createdOnDeviceAt));
      for (const d of items) await flushOne(d, synthetic, demo);
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/**
 * REJECTED is final for a clientEventId. Copy the draft (and its photos) under a NEW id as an
 * editable LOCAL_ONLY draft; photos are re-uploaded under the new id's path.
 */
export async function resubmitAsNew(clientEventId: string): Promise<Draft> {
  const old = await localDb().drafts.get(clientEventId);
  if (!old) throw new Error('Draft not found');
  const id = newClientEventId();
  const atts = await localDb().attachments.where('clientEventId').equals(clientEventId).toArray();
  for (const a of atts) await addAttachment(id, a.data, a.contentType, a.caption);
  const fresh = await saveDraft({ ...old, clientEventId: id, attachmentIds: [], resubmitOf: clientEventId });
  await localDb().drafts.update(clientEventId, { resubmittedAs: id, updatedAt: now() });
  return fresh;
}

export async function deleteLocalDraft(clientEventId: string) {
  const d = await localDb().drafts.get(clientEventId);
  if (d && d.state !== 'LOCAL_ONLY' && d.state !== 'REJECTED' && d.state !== 'PROCESSED') throw new Error('This record is being uploaded.');
  await localDb().attachments.where('clientEventId').equals(clientEventId).delete();
  await localDb().drafts.delete(clientEventId);
}
