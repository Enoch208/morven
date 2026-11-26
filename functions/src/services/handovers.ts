import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { z } from 'zod';
import type {
  AcknowledgeActionRequestSchema,
  AssignActionRequestSchema,
  CreateHandoverRequestSchema,
  FinalizeHandoverRequestSchema,
} from '@morven/domain';
import type { CheckRunSnapshot, DecisionEvent, DecisionType, Handover, HandoverAction, Membership } from '@morven/domain';
import {
  actionIdFor,
  buildHandoverActions,
  decideFinalization,
  policyDocId,
  summarizeHandover,
  type HandoverAssetView,
} from '@morven/policy';
import { requireMember, requireSite, toMembership } from './authz.js';
import { toAssetIdentity, toPolicy, toProjection } from './convert.js';
import { MorvenError } from './errors.js';
import { sha256Hex } from './ingest-core.js';
import { refs } from './paths.js';

type In<S extends z.ZodTypeAny> = z.output<S>;
const LEADS = ['SHIFT_LEAD', 'SUPERVISOR'] as const;

export const handoverIdFor = (uid: string, idempotencyKey: string) => `ho_${sha256Hex(`${uid}:${idempotencyKey}`).slice(0, 20)}`;

/** Read the current views of every included asset inside a transaction. */
async function readAssetViews(tx: Transaction, db: Firestore, orgId: string, assetIds: readonly string[], siteId?: string) {
  const r = refs(db);
  const views: HandoverAssetView[] = [];
  const checkRuns = new Map<string, CheckRunSnapshot>();
  const assetSnaps = await Promise.all(assetIds.map((id) => tx.get(r.asset(orgId, id))));
  for (const snap of assetSnaps) {
    const asset = toAssetIdentity(orgId, snap.data());
    if (!asset) throw new MorvenError('NOT_FOUND', `Asset ${snap.id} does not exist.`);
    if (siteId && asset.siteId !== siteId) throw new MorvenError('INVALID_ARGUMENT', `Asset ${asset.assetId} is not on site ${siteId}.`);
    const projection = toProjection(snap.data());
    const [policySnap, runSnap] = await Promise.all([
      tx.get(r.policyVersion(orgId, policyDocId(asset.policyId, asset.policyVersion))),
      projection.latestCheckRunId ? tx.get(r.checkRun(orgId, asset.assetId, projection.latestCheckRunId)) : Promise.resolve(null),
    ]);
    const policy = toPolicy(policySnap.data());
    if (!policy) throw new MorvenError('NOT_FOUND', `Policy for ${asset.assetId} is unavailable.`);
    const run = runSnap?.data() as CheckRunSnapshot | undefined;
    if (run) checkRuns.set(asset.assetId, run);
    views.push({
      assetId: asset.assetId,
      projection,
      policy,
      latestCheck: run
        ? { checkRunId: run.checkRunId, outcome: run.outcome, severity: run.severity, requirementCodes: [...run.failedRequirements, ...run.unknownRequirements] }
        : null,
    });
  }
  return { views, checkRuns };
}

function decision(
  type: DecisionType,
  actor: Membership,
  at: string,
  handoverRevision: number,
  parts: Pick<DecisionEvent, 'priorState' | 'newState'> & Partial<Pick<DecisionEvent, 'reason' | 'evidenceIds'>>,
): DecisionEvent {
  return {
    schemaVersion: 1,
    decisionId: `dec_${String(handoverRevision).padStart(4, '0')}_${type.toLowerCase()}`,
    type,
    actorUid: actor.memberId,
    actorRole: actor.role,
    at,
    priorState: parts.priorState,
    newState: parts.newState,
    reason: parts.reason ?? null,
    evidenceIds: parts.evidenceIds ?? [],
    handoverRevision,
  };
}

function assertRevision(h: Handover, expected: number) {
  if (h.revision !== expected) {
    throw new MorvenError('CONCURRENT_UPDATE', 'Another team member updated this handover. Review the latest state and try again.', {
      currentRevision: h.revision,
    });
  }
}

function assertOpen(h: Handover) {
  if (h.status === 'FINALIZED' || h.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS') {
    throw new MorvenError('ALREADY_FINALIZED', 'This handover has already been finalized.', { status: h.status });
  }
}

async function readHandover(tx: Transaction, db: Firestore, orgId: string, handoverId: string): Promise<Handover> {
  const snap = await tx.get(refs(db).handover(orgId, handoverId));
  if (!snap.exists) throw new MorvenError('NOT_FOUND', 'Handover not found.');
  return snap.data() as Handover;
}


export async function createHandover(db: Firestore, uid: string, req: In<typeof CreateHandoverRequestSchema>, now: () => string) {
  const r = refs(db);
  const handoverId = handoverIdFor(uid, req.idempotencyKey);
  return db.runTransaction(async (tx) => {
    const actor = await requireMember(db, req.orgId, uid, LEADS, tx);
    requireSite(actor, req.siteId);
    const existing = await tx.get(r.handover(req.orgId, handoverId));
    if (existing.exists) return { handoverId, revision: existing.get('revision') as number, created: false };
    const assetIds = [...new Set(req.assetIds)];
    const { views } = await readAssetViews(tx, db, req.orgId, assetIds, req.siteId);
    const at = now();
    const actions = buildHandoverActions(handoverId, views);
    const handover: Handover = {
      schemaVersion: 1,
      handoverId,
      orgId: req.orgId,
      siteId: req.siteId,
      assetIds,
      outgoingShiftId: req.outgoingShiftId,
      incomingShiftId: req.incomingShiftId,
      windowStart: req.windowStart ?? null,
      windowEnd: req.windowEnd ?? null,
      participantUids: [...new Set([uid, ...(req.participantUids ?? [])])],
      status: 'UNDER_REVIEW',
      revision: 1,
      ...summarizeHandover(views, actions),
      summaryUpdatedAt: at,
      closedVerifiedAt: null,
      transferredWithOpenActionsAt: null,
      finalizationMode: null,
      finalizationIdempotencyKey: null,
      finalizedByUid: null,
      createdByUid: uid,
      createdAt: at,
      synthetic: (await tx.get(r.org(req.orgId))).get('synthetic') === true,
    };
    tx.create(r.handover(req.orgId, handoverId), handover);
    for (const a of actions) tx.create(r.action(req.orgId, handoverId, a.actionId), a);
    const d = decision('HANDOVER_CREATED', actor, at, 1, {
      priorState: {},
      newState: { status: handover.status, assetIds, openActionIds: actions.map((a) => a.actionId) },
    });
    tx.create(r.decision(req.orgId, handoverId, d.decisionId), d);
    return { handoverId, revision: 1, created: true };
  });
}

export async function assignAction(db: Firestore, uid: string, req: In<typeof AssignActionRequestSchema>, now: () => string) {
  const r = refs(db);
  return db.runTransaction(async (tx) => {
    const actor = await requireMember(db, req.orgId, uid, LEADS, tx);
    const h = await readHandover(tx, db, req.orgId, req.handoverId);
    requireSite(actor, h.siteId);
    assertOpen(h);
    assertRevision(h, req.expectedRevision);
    const assignee = toMembership(req.orgId, req.assigneeUid, (await tx.get(r.member(req.orgId, req.assigneeUid))).data());
    if (!assignee || !assignee.active || !(LEADS as readonly string[]).includes(assignee.role)) {
      throw new MorvenError('INVALID_ARGUMENT', 'The incoming owner must be an active shift lead or supervisor.');
    }
    if (assignee.siteIds.length > 0 && !assignee.siteIds.includes(h.siteId)) {
      throw new MorvenError('INVALID_ARGUMENT', 'The incoming owner is not assigned to this site.');
    }
    const actionsSnap = await tx.get(r.actions(req.orgId, req.handoverId));
    const actions = actionsSnap.docs.map((d) => d.data() as HandoverAction);
    let action: HandoverAction | undefined;
    let isNew = false;
    if (req.actionId) {
      action = actions.find((a) => a.actionId === req.actionId);
      if (!action) throw new MorvenError('NOT_FOUND', 'Action not found.');
    } else {
      action = actions.find((a) => a.assetId === req.assetId && a.state !== 'RESOLVED');
    }
    const assetId = action?.assetId ?? req.assetId!;
    if (!h.assetIds.includes(assetId)) throw new MorvenError('INVALID_ARGUMENT', 'Asset is not part of this handover.');
    if (action?.state === 'RESOLVED') throw new MorvenError('INVALID_ARGUMENT', 'Action is already resolved.');
    // Always snapshot the asset's *current* check so the owner accepts what is open now.
    const { views } = await readAssetViews(tx, db, req.orgId, h.assetIds);
    const current = buildHandoverActions(req.handoverId, views.filter((v) => v.assetId === assetId))[0];
    if (!current) throw new MorvenError('INVALID_ARGUMENT', 'This asset has no outstanding work to assign.');
    if (!action) {
      action = { ...current, actionId: `${actionIdFor(assetId)}_r${h.revision + 1}` };
      isNew = true;
    }
    const at = now();
    const updated: HandoverAction = {
      ...action,
      checkRunId: current.checkRunId,
      outcomeAtCreation: current.outcomeAtCreation,
      requirementCodes: current.requirementCodes,
      severity: current.severity,
      transferable: current.transferable,
      assigneeUid: req.assigneeUid,
      state: 'ASSIGNED',
      acknowledgedByUid: null,
      acknowledgedAt: null,
    };
    const nextActions = isNew ? [...actions, updated] : actions.map((a) => (a.actionId === updated.actionId ? updated : a));
    const nextRevision = h.revision + 1;
    tx.set(r.action(req.orgId, req.handoverId, updated.actionId), updated);
    tx.update(r.handover(req.orgId, req.handoverId), { revision: nextRevision, ...summarizeHandover(views, nextActions), summaryUpdatedAt: at });
    const d = decision('ACTION_ASSIGNED', actor, at, nextRevision, {
      priorState: { actionId: action.actionId, state: isNew ? null : action.state, assigneeUid: isNew ? null : action.assigneeUid, checkRunId: isNew ? null : action.checkRunId },
      newState: { actionId: updated.actionId, state: updated.state, assigneeUid: updated.assigneeUid, checkRunId: updated.checkRunId },
    });
    tx.create(r.decision(req.orgId, req.handoverId, d.decisionId), d);
    return { handoverId: req.handoverId, revision: nextRevision, actionId: updated.actionId };
  });
}

export async function acknowledgeAction(db: Firestore, uid: string, req: In<typeof AcknowledgeActionRequestSchema>, now: () => string) {
  const r = refs(db);
  return db.runTransaction(async (tx) => {
    const actor = await requireMember(db, req.orgId, uid, LEADS, tx);
    const h = await readHandover(tx, db, req.orgId, req.handoverId);
    requireSite(actor, h.siteId);
    assertOpen(h);
    assertRevision(h, req.expectedRevision);
    const snap = await tx.get(r.action(req.orgId, req.handoverId, req.actionId));
    if (!snap.exists) throw new MorvenError('NOT_FOUND', 'Action not found.');
    const action = snap.data() as HandoverAction;
    if (action.assigneeUid !== uid) {
      throw new MorvenError('INSUFFICIENT_ROLE', 'Only the assigned incoming owner can acknowledge this action.');
    }
    if (action.state !== 'ASSIGNED') throw new MorvenError('INVALID_ARGUMENT', `Action is ${action.state}, not awaiting acknowledgment.`);
    const assetSnap = await tx.get(r.asset(req.orgId, action.assetId));
    const projection = toProjection(assetSnap.data());
    if (projection.revision !== projection.evaluatedRevision || projection.latestCheckRunId !== action.checkRunId) {
      throw new MorvenError('CONCURRENT_UPDATE', 'The asset check changed since this action was assigned. Re-assign it to review the current blockers.', {
        latestCheckRunId: projection.latestCheckRunId,
      });
    }
    const at = now();
    const nextRevision = h.revision + 1;
    // Accepting responsibility never verifies equipment (FR-053): only the action changes.
    tx.update(r.action(req.orgId, req.handoverId, req.actionId), {
      state: 'ACKNOWLEDGED',
      acknowledgedByUid: uid,
      acknowledgedAt: at,
      note: req.note ?? null,
    });
    tx.update(r.handover(req.orgId, req.handoverId), { revision: nextRevision });
    const d = decision('ACTION_ACKNOWLEDGED', actor, at, nextRevision, {
      priorState: { actionId: action.actionId, state: action.state },
      newState: { actionId: action.actionId, state: 'ACKNOWLEDGED', acknowledgedByUid: uid },
      reason: req.note ?? null,
      evidenceIds: action.checkRunId ? [action.checkRunId] : [],
    });
    tx.create(r.decision(req.orgId, req.handoverId, d.decisionId), d);
    return { handoverId: req.handoverId, revision: nextRevision, actionId: action.actionId, state: 'ACKNOWLEDGED' as const };
  });
}

export async function finalizeHandover(db: Firestore, uid: string, req: In<typeof FinalizeHandoverRequestSchema>, now: () => string) {
  const r = refs(db);
  return db.runTransaction(async (tx) => {
    const actor = await requireMember(db, req.orgId, uid, ['SUPERVISOR'], tx);
    const h = await readHandover(tx, db, req.orgId, req.handoverId);
    requireSite(actor, h.siteId);
    if (h.status === 'FINALIZED' || h.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS') {
      // Idempotent retry of the same command returns the recorded result.
      if (h.finalizationIdempotencyKey === req.idempotencyKey && h.finalizationMode === req.mode && h.finalizedByUid === uid) {
        return { handoverId: h.handoverId, revision: h.revision, status: h.status, replayed: true };
      }
      assertOpen(h);
    }
    assertRevision(h, req.expectedRevision);
    const { views, checkRuns } = await readAssetViews(tx, db, req.orgId, h.assetIds);
    const actionsSnap = await tx.get(r.actions(req.orgId, req.handoverId));
    const actions = actionsSnap.docs.map((d) => d.data() as HandoverAction);
    const verdict = decideFinalization(req.mode, views, actions);
    if (!verdict.allowed) throw new MorvenError(verdict.code, verdict.message, { assetIds: verdict.assetIds });

    const at = now();
    const nextRevision = h.revision + 1;
    const status = req.mode === 'CLOSE_VERIFIED' ? 'FINALIZED' : 'ACKNOWLEDGED_WITH_OPEN_ACTIONS';
    // Actions for assets that are no longer outstanding are resolved; open ones stay owned.
    const outstanding = new Set(summarizeHandover(views, actions).outstandingAssetIds);
    for (const a of actions) {
      if (a.state !== 'RESOLVED' && !outstanding.has(a.assetId)) {
        tx.update(r.action(req.orgId, req.handoverId, a.actionId), { state: 'RESOLVED' });
      }
    }
    const actionsAfter = actions.map((a) => (a.state !== 'RESOLVED' && !outstanding.has(a.assetId) ? { ...a, state: 'RESOLVED' as const } : a));
    tx.update(r.handover(req.orgId, req.handoverId), {
      status,
      revision: nextRevision,
      finalizationMode: req.mode,
      finalizationIdempotencyKey: req.idempotencyKey,
      finalizedByUid: uid,
      closedVerifiedAt: req.mode === 'CLOSE_VERIFIED' ? at : null,
      transferredWithOpenActionsAt: req.mode === 'TRANSFER_WITH_OPEN_ACTIONS' ? at : null,
      ...summarizeHandover(views, actionsAfter),
      summaryUpdatedAt: at,
    });
    const evidenceIds = [...new Set([...checkRuns.values()].flatMap((c) => [c.checkRunId, ...c.sourceEventIds]))].sort();
    const d = decision('HANDOVER_FINALIZED', actor, at, nextRevision, {
      priorState: { status: h.status, revision: h.revision },
      newState: { status, mode: req.mode, outstandingAssetIds: verdict.outstandingAssetIds },
      reason: req.note ?? null,
      evidenceIds,
    });
    tx.create(r.decision(req.orgId, req.handoverId, d.decisionId), d);
    return { handoverId: h.handoverId, revision: nextRevision, status, outstandingAssetIds: verdict.outstandingAssetIds, replayed: false };
  });
}

/**
 * Keep derived summaries of open handovers current when an asset's projection changes
 * (review finding 6). Summary fields only; the decision revision is not bumped.
 */
export async function refreshHandoverSummaries(db: Firestore, orgId: string, assetId: string, now: () => string) {
  const r = refs(db);
  const open = await r.handovers(orgId).where('assetIds', 'array-contains', assetId).where('status', '==', 'UNDER_REVIEW').get();
  for (const doc of open.docs) {
    await db.runTransaction(async (tx) => {
      const h = await tx.get(doc.ref);
      if (!h.exists || h.get('status') !== 'UNDER_REVIEW') return;
      const { views } = await readAssetViews(tx, db, orgId, h.get('assetIds') as string[]);
      const actionsSnap = await tx.get(r.actions(orgId, doc.id));
      const actions = actionsSnap.docs.map((d) => d.data() as HandoverAction);
      tx.update(doc.ref, { ...summarizeHandover(views, actions), summaryUpdatedAt: now() });
    });
  }
  return open.size;
}
