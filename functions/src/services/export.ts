import { createHmac, randomBytes } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { CheckRunSnapshot, DecisionEvent, EvidenceEvent, Handover, HandoverAction, VerificationRecord } from '@morven/domain';
import { SAFETY_BOUNDARY, SYNTHETIC_BANNER } from '@morven/fixtures';
import { requireMember, requireSite } from './authz.js';
import { toProjection } from './convert.js';
import { MorvenError } from './errors.js';
import { refs } from './paths.js';

/**
 * Pseudonymous actor labels: role + keyed hash with a fresh random key per export, so a
 * label is stable within one bundle but cannot be recomputed from a UID or linked across
 * exports. No raw UIDs in exports.
 */
const uidRedactor = (key: Buffer = randomBytes(32)) => (uid: string | null, role?: string) =>
  uid ? `${role ?? 'member'}#${createHmac('sha256', key).update(uid).digest('hex').slice(0, 8)}` : null;

/**
 * Scoped, redacted audit bundle for one handover (TRD §8.3 exportEvidenceBundle, FR-054).
 * Every state is labeled; unverified and synthetic data are called out explicitly.
 */
export async function exportEvidenceBundle(db: Firestore, uid: string, orgId: string, handoverId: string, now: () => string) {
  const actor = await requireMember(db, orgId, uid, ['SHIFT_LEAD', 'SUPERVISOR']);
  const r = refs(db);
  const hSnap = await r.handover(orgId, handoverId).get();
  if (!hSnap.exists) throw new MorvenError('NOT_FOUND', 'Handover not found.');
  const h = hSnap.data() as Handover;
  requireSite(actor, h.siteId);
  const redactUid = uidRedactor();
  const [actionsSnap, decisionsSnap, membersSnap] = await Promise.all([
    r.actions(orgId, handoverId).get(),
    r.decisions(orgId, handoverId).orderBy('handoverRevision').get(),
    r.members(orgId).get(),
  ]);
  const roleOf = new Map(membersSnap.docs.map((d) => [d.id, d.get('role') as string]));
  const label = (u: string | null) => redactUid(u, u ? roleOf.get(u) : undefined);
  // Decision states can carry UIDs under any *Uid / *Uids key; replace them all.
  const redactState = (state: Record<string, unknown> | undefined): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(state ?? {}).map(([k, v]) => {
        if (/Uids?$/.test(k)) {
          return [k, Array.isArray(v) ? v.map((x) => label(typeof x === 'string' ? x : null)) : label(typeof v === 'string' ? v : null)];
        }
        return [k, v];
      }),
    );

  const assets = [];
  for (const assetId of h.assetIds) {
    const aSnap = await r.asset(orgId, assetId).get();
    const p = toProjection(aSnap.data());
    const run = p.latestCheckRunId ? ((await r.checkRun(orgId, assetId, p.latestCheckRunId).get()).data() as CheckRunSnapshot | undefined) : undefined;
    const verifs = (await r.verifications(orgId, assetId).get()).docs.map((d) => d.data() as VerificationRecord);
    const cited = new Set(run ? run.results.flatMap((x) => [...x.qualifyingEvidenceIds, ...x.conflictingEvidenceIds, ...x.contextEvidenceIds]) : []);
    const events = (await Promise.all([...cited].sort().map((id) => r.event(orgId, id).get())))
      .filter((s) => s.exists)
      .map((s) => s.data() as EvidenceEvent)
      .map((e) => ({
        eventId: e.eventId,
        sourceType: e.sourceType,
        originalText: e.originalText,
        observedAt: e.observedAt,
        observedAtAuthority: e.observedAtAuthority,
        recordedAt: e.recordedAt,
        author: label(e.authorUid),
        supersedesEventId: e.supersedesEventId,
        structuredFields: e.structuredFields,
        attachments: e.attachments.map((a) => ({ path: a.path, contentType: a.contentType, size: a.size })),
        recordHash: e.recordHash,
        synthetic: e.synthetic,
      }));
    assets.push({
      assetId,
      name: aSnap.get('name'),
      currentState: p.currentState,
      verificationLabel: p.currentState === 'RECORDED_VERIFIED' ? 'Recorded as verified (documentary; not a safety certification)' : 'NOT VERIFIED',
      revision: p.revision,
      evaluatedRevision: p.evaluatedRevision,
      latestCheck: run
        ? {
            checkRunId: run.checkRunId,
            policyId: run.policyId,
            policyVersion: run.policyVersion,
            outcome: run.outcome,
            severity: run.severity,
            failedRequirements: run.failedRequirements,
            unknownRequirements: run.unknownRequirements,
            explanationCode: run.explanationCode,
            sourceEventIds: run.sourceEventIds,
            computedAt: run.computedAt,
          }
        : null,
      verifications: verifs.map((v) => ({
        verificationId: v.verificationId,
        checkRunId: v.checkRunId,
        assetRevision: v.assetRevision,
        current: p.humanVerification?.verificationId === v.verificationId && p.currentState === 'RECORDED_VERIFIED',
        by: label(v.actorUid),
        at: v.at,
        citedEvidenceIds: v.citedEvidenceIds,
      })),
      evidence: events,
    });
  }

  return {
    exportVersion: 1,
    generatedAt: now(),
    labels: {
      synthetic: h.synthetic ? SYNTHETIC_BANNER : null,
      safetyBoundary: SAFETY_BOUNDARY,
    },
    handover: {
      handoverId: h.handoverId,
      siteId: h.siteId,
      status: h.status,
      statusLabel:
        h.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS'
          ? 'Open work transferred to incoming owners — equipment NOT verified'
          : h.status === 'FINALIZED'
            ? 'Finalized: required documentary checks passed and human verification recorded'
            : 'Not finalized',
      revision: h.revision,
      outgoingShiftId: h.outgoingShiftId,
      incomingShiftId: h.incomingShiftId,
      windowStart: h.windowStart,
      windowEnd: h.windowEnd,
      closedVerifiedAt: h.closedVerifiedAt,
      transferredWithOpenActionsAt: h.transferredWithOpenActionsAt,
    },
    actions: actionsSnap.docs.map((d) => {
      const a = d.data() as HandoverAction;
      return { ...a, assigneeUid: undefined, acknowledgedByUid: undefined, assignee: label(a.assigneeUid), acknowledgedBy: label(a.acknowledgedByUid) };
    }),
    decisions: decisionsSnap.docs.map((d) => {
      const x = d.data() as DecisionEvent;
      return { decisionId: x.decisionId, type: x.type, actor: label(x.actorUid), actorRole: x.actorRole, at: x.at, reason: x.reason, evidenceIds: x.evidenceIds, handoverRevision: x.handoverRevision, priorState: redactState(x.priorState), newState: redactState(x.newState) };
    }),
    assets,
  };
}
