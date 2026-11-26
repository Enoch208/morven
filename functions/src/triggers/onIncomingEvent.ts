import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions/v2';
import { bucket, db, nowIso } from '../services/firebase.js';
import { processIncomingEvent, storageLookup } from '../services/ingest.js';
import { reevaluateAsset } from '../services/projector.js';

/**
 * Staging → canonical ledger → projection (TRD §11.1). At-least-once delivery is safe:
 * ingestion and projection are idempotent. Transient failures throw so the platform
 * retries; validation rejections are recorded and do not retry.
 */
export const onIncomingEventCreated = onDocumentCreated(
  { document: 'orgs/{orgId}/incomingEvents/{clientEventId}', retry: true },
  async (event) => {
    const { orgId, clientEventId } = event.params;
    const result = await processIncomingEvent(db(), orgId, clientEventId, storageLookup(bucket()), nowIso);
    // Metrics without evidence content (TRD §18.1).
    logger.info('ingest', { orgId, clientEventId, status: result.status, reasonCode: 'reasonCode' in result ? result.reasonCode : null });
    if (result.status === 'PROCESSED') {
      const assetId = (event.data?.get('assetId') as string | undefined) ?? null;
      if (assetId) {
        const r = await reevaluateAsset(db(), orgId, assetId, nowIso);
        logger.info('projection', { orgId, assetId, ...r });
      }
    }
  },
);
