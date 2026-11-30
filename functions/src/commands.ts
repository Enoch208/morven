import type { Firestore } from 'firebase-admin/firestore';
import type { ZodType, ZodTypeDef } from 'zod';
import {
  AcknowledgeActionRequestSchema,
  AssignActionRequestSchema,
  CreateHandoverRequestSchema,
  ExportEvidenceBundleRequestSchema,
  FinalizeHandoverRequestSchema,
  IngestRequestSchema,
  RecordReviewDecisionRequestSchema,
  RecordVerificationRequestSchema,
  RequestDemoResetRequestSchema,
  StartDemoSessionRequestSchema,
  SwitchDemoRoleRequestSchema,
  SweepRequestSchema,
} from '@morven/domain';
import * as assets from './services/assets.js';
import { requireMember } from './services/authz.js';
import * as demo from './services/demo.js';
import { exportEvidenceBundle } from './services/export.js';
import * as handovers from './services/handovers.js';
import { ingestAndProject, sweepOrg } from './services/pipeline.js';

export type Caller = { uid: string; appCheckVerified: boolean };

export type Command<I = any, O = unknown> = {
  schema: ZodType<I, ZodTypeDef, unknown>;
  run: (db: Firestore, input: I, caller: Caller, now: () => string) => Promise<O>;
};

const def = <I, O>(schema: ZodType<I, ZodTypeDef, unknown>, run: Command<I, O>['run']): Command<I, O> => ({ schema, run });

/**
 * Every online-only command (TRD §8.3), host-agnostic. The Cloud Functions callables
 * and the Vercel HTTP endpoints both dispatch through this table, so authorization,
 * validation and the services stay identical on either host.
 */
export const COMMANDS = {
  createHandover: def(CreateHandoverRequestSchema, (db, req, c, now) => handovers.createHandover(db, c.uid, req, now)),
  assignAction: def(AssignActionRequestSchema, (db, req, c, now) => handovers.assignAction(db, c.uid, req, now)),
  acknowledgeAction: def(AcknowledgeActionRequestSchema, (db, req, c, now) => handovers.acknowledgeAction(db, c.uid, req, now)),
  finalizeHandover: def(FinalizeHandoverRequestSchema, (db, req, c, now) => handovers.finalizeHandover(db, c.uid, req, now)),
  recordVerification: def(RecordVerificationRequestSchema, (db, req, c, now) => assets.recordVerification(db, c.uid, req, now)),
  recordReviewDecision: def(RecordReviewDecisionRequestSchema, (db, req, c, now) => assets.recordReviewDecision(db, c.uid, req, now)),
  exportEvidenceBundle: def(ExportEvidenceBundleRequestSchema, (db, req, c, now) => exportEvidenceBundle(db, c.uid, req.orgId, req.handoverId, now)),
  // Judge-safe synthetic demo namespace (TRD §13.5).
  startDemoSession: def(StartDemoSessionRequestSchema, (db, req, c, now) => demo.startDemoSession(db, c.uid, req.role, req.scenario, now)),
  switchDemoRole: def(SwitchDemoRoleRequestSchema, (db, req, c, now) => demo.switchDemoRole(db, c.uid, req.orgId, req.role, now)),
  requestDemoReset: def(RequestDemoResetRequestSchema, (db, req, c, now) => demo.requestDemoReset(db, c.uid, req.sessionId, req.scenario, now)),
} satisfies Record<string, Command>;

/**
 * Spark-plan ingestion (replaces the Firestore trigger). Any active member may ask for a
 * staged envelope in their org to be processed: the result depends only on the staged
 * document, which is re-validated against its own author, so the caller gains nothing.
 */
export const INGEST_COMMANDS = {
  ingest: def(IngestRequestSchema, async (db, req, c, now) => {
    await requireMember(db, req.orgId, c.uid, 'ANY');
    return ingestAndProject(db, req.orgId, req.clientEventId, now);
  }),
  sweep: def(SweepRequestSchema, async (db, req, c, now) => {
    await requireMember(db, req.orgId, c.uid, ['SHIFT_LEAD', 'SUPERVISOR', 'ADMIN']);
    return sweepOrg(db, req.orgId, now, { after: req.after ?? null, deadline: Date.now() + 20_000 });
  }),
} satisfies Record<string, Command>;
