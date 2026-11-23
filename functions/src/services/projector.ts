import type { Firestore } from 'firebase-admin/firestore';
import type { CheckRunSnapshot, EvidenceEvent } from '@morven/domain';
import { checkRunIdFor, evaluateAsset, policyDocId, projectAssetState } from '@morven/policy';
import { toAssetIdentity, toPolicy, toProjection } from './convert.js';
import { MorvenError } from './errors.js';
import { refs } from './paths.js';

/** Bounded per-asset history for the MVP (TRD §11.4: full recompute is acceptable). */
const MAX_EVENTS_PER_ASSET = 2000;
const MAX_ATTEMPTS = 5;

export type ReevaluationResult = { checkRunId: string; revision: number; created: boolean } | { skipped: 'NO_ASSET' | 'NO_POLICY' };

/**
 * Race-safe projection rebuild (TRD §11.4). Reads the full canonical history, evaluates
 * against the pinned policy, then commits only if the asset revision is unchanged;
 * otherwise discards and retries against the latest events. Check-run IDs are
 * deterministic per revision + policy version, so repeated runs have no duplicate effect.
 */
export async function reevaluateAsset(db: Firestore, orgId: string, assetId: string, now: () => string): Promise<ReevaluationResult> {
  const r = refs(db);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const assetSnap = await r.asset(orgId, assetId).get();
    const asset = toAssetIdentity(orgId, assetSnap.data());
    if (!asset) return { skipped: 'NO_ASSET' };
    const revision = (assetSnap.get('revision') as number | undefined) ?? 0;
    const policy = toPolicy((await r.policyVersion(orgId, policyDocId(asset.policyId, asset.policyVersion)).get()).data());
    if (!policy) return { skipped: 'NO_POLICY' };

    const eventsSnap = await r.events(orgId).where('assetId', '==', assetId).limit(MAX_EVENTS_PER_ASSET).get();
    const events = eventsSnap.docs.map((d) => d.data() as EvidenceEvent).filter((e) => e.assetRevision <= revision);
    const computedAt = now();
    const evaluation = evaluateAsset({ orgId, asset, canonicalEvents: events, policy, evaluatedAt: computedAt });
    const checkRunId = checkRunIdFor(revision, policy.policyId, policy.policyVersion);

    const outcome = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(r.asset(orgId, assetId));
      const currentRevision = (fresh.get('revision') as number | undefined) ?? 0;
      if (currentRevision !== revision) return 'STALE' as const;
      const runRef = r.checkRun(orgId, assetId, checkRunId);
      const existing = await tx.get(runRef);
      let created = false;
      if (!existing.exists) {
        const snapshot: CheckRunSnapshot = {
          ...evaluation,
          schemaVersion: 1,
          checkRunId,
          assetId,
          evaluatedAgainstAssetRevision: revision,
          computedAt,
        };
        tx.create(runRef, snapshot);
        created = true;
      }
      const stored = (existing.exists ? existing.data() : evaluation) as Pick<CheckRunSnapshot, 'outcome' | 'severity' | 'results'>;
      const prior = toProjection(fresh.data());
      const { currentState, unresolvedBlockerCount } = projectAssetState(stored, revision, prior.humanVerification);
      tx.update(r.asset(orgId, assetId), {
        evaluatedRevision: revision,
        latestCheckRunId: checkRunId,
        checkOutcome: stored.outcome,
        checkSeverity: stored.severity,
        unresolvedBlockerCount,
        currentState,
        projectedAt: computedAt,
      });
      return { created };
    });
    if (outcome !== 'STALE') return { checkRunId, revision, created: outcome.created };
  }
  throw new MorvenError('CONCURRENT_UPDATE', `asset ${assetId} kept changing during evaluation`);
}
