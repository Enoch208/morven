import type { Firestore } from 'firebase-admin/firestore';
import type { z } from 'zod';
import type { RecordReviewDecisionRequestSchema, RecordVerificationRequestSchema } from '@morven/domain';
import type { CheckRunSnapshot, ReviewDecision, VerificationRecord } from '@morven/domain';
import { policyDocId, projectAssetState } from '@morven/policy';
import { requireMember } from './authz.js';
import { toAssetIdentity, toPolicy, toProjection } from './convert.js';
import { MorvenError } from './errors.js';
import { sha256Hex } from './ingest-core.js';
import { refs } from './paths.js';

/**
 * Record an authorized documentary verification (TRD §8.3 recordVerification, §10.6).
 * Allowed only against the *current* passing check run, citing qualifying evidence
 * from that run. It does not bump the asset revision; any later event does, which
 * reopens the state while this record stays in history.
 */
export async function recordVerification(
  db: Firestore,
  uid: string,
  req: z.output<typeof RecordVerificationRequestSchema>,
  now: () => string,
) {
  const r = refs(db);
  return db.runTransaction(async (tx) => {
    const assetRef = r.asset(req.orgId, req.assetId);
    const assetSnap = await tx.get(assetRef);
    const asset = toAssetIdentity(req.orgId, assetSnap.data());
    if (!asset) throw new MorvenError('NOT_FOUND', 'Asset not found.');
    const policy = toPolicy((await tx.get(r.policyVersion(req.orgId, policyDocId(asset.policyId, asset.policyVersion)))).data());
    if (!policy) throw new MorvenError('NOT_FOUND', 'Asset policy is unavailable.');
    const actor = await requireMember(db, req.orgId, uid, policy.verifierRoles, tx);

    const projection = toProjection(assetSnap.data());
    if (projection.revision !== projection.evaluatedRevision || projection.latestCheckRunId !== req.expectedCheckRunId) {
      throw new MorvenError('CONCURRENT_UPDATE', 'Another team member updated this asset. Review the latest evidence and try again.', {
        latestCheckRunId: projection.latestCheckRunId,
      });
    }
    const runSnap = await tx.get(r.checkRun(req.orgId, req.assetId, req.expectedCheckRunId));
    const run = runSnap.data() as CheckRunSnapshot | undefined;
    if (!run || run.outcome !== 'PASS') {
      throw new MorvenError('REQUIRED_EVIDENCE_MISSING', 'A required verification record is missing.', {
        failedRequirements: run?.failedRequirements ?? [],
        unknownRequirements: run?.unknownRequirements ?? [],
      });
    }
    const qualifying = new Set(run.results.flatMap((x) => x.qualifyingEvidenceIds));
    const bad = req.citedEvidenceIds.filter((id) => !qualifying.has(id));
    if (bad.length > 0) {
      throw new MorvenError('BAD_SOURCE_REFERENCE', 'Cited evidence is not qualifying evidence for the current check.', { invalidIds: bad });
    }

    const verificationId = `ver_${run.checkRunId}`;
    const existing = await tx.get(r.verification(req.orgId, req.assetId, verificationId));
    if (existing.exists) return { verificationId, assetState: projection.currentState, replayed: true };

    const at = now();
    const record: VerificationRecord = {
      schemaVersion: 1,
      verificationId,
      assetId: req.assetId,
      checkRunId: run.checkRunId,
      assetRevision: run.evaluatedAgainstAssetRevision,
      policyId: run.policyId,
      policyVersion: run.policyVersion,
      citedEvidenceIds: [...new Set(req.citedEvidenceIds)].sort(),
      actorUid: uid,
      actorRole: actor.role,
      note: req.note ?? null,
      at,
      statement: 'RECORDED_VERIFIED_DOCUMENTARY',
    };
    const humanVerification = { verificationId, checkRunId: run.checkRunId, assetRevision: run.evaluatedAgainstAssetRevision, byUid: uid, at };
    const { currentState } = projectAssetState(run, projection.evaluatedRevision, humanVerification);
    tx.create(r.verification(req.orgId, req.assetId, verificationId), record);
    tx.update(assetRef, { humanVerification, currentState });
    return { verificationId, assetState: currentState, replayed: false };
  });
}

/**
 * Human review decisions (FR-051): request clarification, challenge an extraction,
 * confirm a correction, dismiss a candidate (with reason) or escalate. These are
 * immutable records and never change a canonical check outcome (FR-045, PRD §7.5).
 */
export async function recordReviewDecision(
  db: Firestore,
  uid: string,
  req: z.output<typeof RecordReviewDecisionRequestSchema>,
  now: () => string,
) {
  const r = refs(db);
  const reviewId = `rev_${sha256Hex(`${uid}:${req.idempotencyKey}`).slice(0, 20)}`;
  return db.runTransaction(async (tx) => {
    const actor = await requireMember(db, req.orgId, uid, ['SHIFT_LEAD', 'SUPERVISOR'], tx);
    const existing = await tx.get(r.review(req.orgId, req.assetId, reviewId));
    if (existing.exists) return { reviewId, replayed: true };
    const assetSnap = await tx.get(r.asset(req.orgId, req.assetId));
    if (!assetSnap.exists) throw new MorvenError('NOT_FOUND', 'Asset not found.');
    const eventSnaps = await Promise.all(req.eventIds.map((id) => tx.get(r.event(req.orgId, id))));
    const invalid = eventSnaps.filter((s) => !s.exists || s.get('assetId') !== req.assetId).map((s) => s.id);
    if (invalid.length > 0) throw new MorvenError('BAD_SOURCE_REFERENCE', 'Referenced evidence does not exist on this asset.', { invalidIds: invalid });
    if (req.checkRunId && !(await tx.get(r.checkRun(req.orgId, req.assetId, req.checkRunId))).exists) {
      throw new MorvenError('BAD_SOURCE_REFERENCE', 'Referenced check run does not exist.');
    }
    const record: ReviewDecision = {
      schemaVersion: 1,
      reviewId,
      assetId: req.assetId,
      kind: req.kind,
      reason: req.reason,
      eventIds: [...new Set(req.eventIds)].sort(),
      checkRunId: req.checkRunId ?? null,
      priorState: toProjection(assetSnap.data()).currentState,
      actorUid: uid,
      actorRole: actor.role,
      at: now(),
    };
    tx.create(r.review(req.orgId, req.assetId, reviewId), record);
    return { reviewId, replayed: false };
  });
}
