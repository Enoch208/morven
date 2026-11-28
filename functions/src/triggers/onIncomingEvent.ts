import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { db, nowIso } from '../services/firebase.js';
import { ingestAndProject } from '../services/pipeline.js';

/**
 * Staging → canonical ledger → projection (TRD §11.1), Blaze-plan host. At-least-once
 * delivery is safe: ingestion and projection are idempotent. Transient failures throw so
 * the platform retries; validation rejections are recorded and do not retry. On the
 * Spark plan the same pipeline runs from `POST /api/ingest` and the sweep.
 */
export const onIncomingEventCreated = onDocumentCreated(
  { document: 'orgs/{orgId}/incomingEvents/{clientEventId}', retry: true },
  async (event) => {
    await ingestAndProject(db(), event.params.orgId, event.params.clientEventId, nowIso);
  },
);
