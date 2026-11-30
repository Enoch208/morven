import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import type { IngestionResult } from '@morven/domain';
import { firestoreAttachmentLookup, processIncomingEvent, type AttachmentLookup } from './ingest.js';
import { logger } from './log.js';
import { refs } from './paths.js';
import { reevaluateAsset, type ReevaluationResult } from './projector.js';

export type IngestOutcome = IngestionResult & { projection: ReevaluationResult | null };

/**
 * Staging → canonical ledger → projection (TRD §11.1), shared by the Cloud Functions
 * trigger and the Spark-plan HTTP endpoint. Safe to run any number of times: ingestion
 * and projection are both idempotent, so a client retry, a sweep and a trigger can race.
 */
export async function ingestAndProject(
  db: Firestore,
  orgId: string,
  clientEventId: string,
  now: () => string,
  lookup: AttachmentLookup = firestoreAttachmentLookup(db),
): Promise<IngestOutcome> {
  const result = await processIncomingEvent(db, orgId, clientEventId, lookup, now);
  // Metrics without evidence content (TRD §18.1).
  logger.info('ingest', { orgId, clientEventId, status: result.status, reasonCode: 'reasonCode' in result ? result.reasonCode : null });
  if (result.status !== 'PROCESSED') return { ...result, projection: null };
  // The accepted ledger record is authoritative for the asset, not the staged envelope.
  const assetId = (await refs(db).event(orgId, result.eventId).get()).get('assetId') as string | undefined;
  if (!assetId) return { ...result, projection: null };
  const projection = await reevaluateAsset(db, orgId, assetId, now);
  logger.info('projection', { orgId, assetId, ...projection });
  return { ...result, projection };
}

export type SweepOptions = {
  /** Staged documents examined per call (one page). */
  maxScan?: number;
  /** Staged documents ingested per call. */
  maxProcess?: number;
  /** Resume after this clientEventId (from a previous report's `nextAfter`). */
  after?: string | null;
  /** Stop starting new work after this epoch-ms deadline. */
  deadline?: number;
};

export type SweepReport = {
  orgId: string;
  scanned: number;
  processed: number;
  rejected: number;
  failed: number;
  reprojected: number;
  /** True when every staged document up to the end of the collection was handled. */
  complete: boolean;
  /** Pass back as `after` to continue when not complete (null: from the beginning). */
  nextAfter: string | null;
};

const CHUNK = 100;

/**
 * Repair work a lost client call left behind (Spark plan has no trigger): ingest staged
 * envelopes that have no processing record, then re-project assets whose ledger
 * revision is ahead of their evaluated revision. Bounded per call; resumable by cursor.
 */
export async function sweepOrg(db: Firestore, orgId: string, now: () => string, opts: SweepOptions = {}): Promise<SweepReport> {
  const r = refs(db);
  const maxScan = opts.maxScan ?? 500;
  const maxProcess = opts.maxProcess ?? 25;
  const timeLeft = () => opts.deadline === undefined || Date.now() < opts.deadline;
  const report: SweepReport = { orgId, scanned: 0, processed: 0, rejected: 0, failed: 0, reprojected: 0, complete: false, nextAfter: null };

  let q = r.incomings(orgId).orderBy(FieldPath.documentId()).select().limit(maxScan);
  if (opts.after) q = q.startAfter(opts.after);
  const staged = (await q.get()).docs.map((d) => d.id);
  report.scanned = staged.length;
  const fullPage = staged.length === maxScan;
  report.complete = !fullPage;
  report.nextAfter = fullPage ? staged[staged.length - 1]! : null;

  const pending: string[] = [];
  for (let i = 0; i < staged.length; i += CHUNK) {
    const ids = staged.slice(i, i + CHUNK);
    const snaps = await db.getAll(...ids.map((id) => r.processing(orgId, id)));
    snaps.forEach((s, j) => {
      if (!s.exists) pending.push(ids[j]!);
    });
  }

  for (const id of pending) {
    if (report.processed + report.rejected + report.failed >= maxProcess || !timeLeft()) {
      // Budget spent with work left on this page: resume just before it next time.
      report.complete = false;
      report.nextAfter = staged[staged.indexOf(id) - 1] ?? opts.after ?? null;
      break;
    }
    try {
      const out = await ingestAndProject(db, orgId, id, now);
      if (out.status === 'PROCESSED') report.processed++;
      else report.rejected++;
    } catch (err) {
      report.failed++;
      logger.warn('sweep ingest failed', { orgId, clientEventId: id, error: (err as Error)?.message });
    }
  }

  // Projections behind the ledger (e.g. the process died between ingest and projection).
  const assets = await r.assets(orgId).get();
  for (const a of assets.docs) {
    if (!timeLeft()) break;
    const revision = (a.get('revision') as number | undefined) ?? 0;
    const evaluated = (a.get('evaluatedRevision') as number | undefined) ?? 0;
    if (revision <= evaluated) continue;
    try {
      await reevaluateAsset(db, orgId, a.id, now);
      report.reprojected++;
    } catch (err) {
      logger.warn('sweep projection failed', { orgId, assetId: a.id, error: (err as Error)?.message });
    }
  }
  logger.info('sweep', { ...report });
  return report;
}

/** Sweep every org (scheduled job). Stops starting new orgs once the deadline passes. */
export async function sweepAll(db: Firestore, now: () => string, opts: Omit<SweepOptions, 'after'> = {}): Promise<SweepReport[]> {
  const orgs = await refs(db).orgs().select().get();
  const reports: SweepReport[] = [];
  for (const o of orgs.docs) {
    if (opts.deadline !== undefined && Date.now() >= opts.deadline) break;
    reports.push(await sweepOrg(db, o.id, now, opts));
  }
  return reports;
}
