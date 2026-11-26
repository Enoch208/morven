import { setGlobalOptions } from 'firebase-functions/v2';
import {
  AcknowledgeActionRequestSchema,
  AssignActionRequestSchema,
  CreateHandoverRequestSchema,
  ExportEvidenceBundleRequestSchema,
  FinalizeHandoverRequestSchema,
  RecordReviewDecisionRequestSchema,
  RecordVerificationRequestSchema,
  RequestDemoResetRequestSchema,
  StartDemoSessionRequestSchema,
  SwitchDemoRoleRequestSchema,
} from '@morven/domain';
import { command } from './services/callable.js';
import { db, ensureApp, nowIso } from './services/firebase.js';
import * as handovers from './services/handovers.js';
import * as assets from './services/assets.js';
import * as demo from './services/demo.js';
import { exportEvidenceBundle as buildExport } from './services/export.js';

// Create the default Admin app at module load, before any trigger decodes an event
// (otherwise the SDK's own named app is created first and getFirestore() has no default).
ensureApp();

// Cost guardrails (TRD §18.2): bounded instances for the hackathon deployment.
setGlobalOptions({ region: process.env.MORVEN_FUNCTIONS_REGION ?? 'us-central1', maxInstances: 10 });

export { onIncomingEventCreated } from './triggers/onIncomingEvent.js';

// --- Online-only privileged commands (TRD §8.3) -------------------------------------
export const createHandover = command('createHandover', CreateHandoverRequestSchema, (req, c) =>
  handovers.createHandover(db(), c.uid, req, nowIso),
);
export const assignAction = command('assignAction', AssignActionRequestSchema, (req, c) =>
  handovers.assignAction(db(), c.uid, req, nowIso),
);
export const acknowledgeAction = command('acknowledgeAction', AcknowledgeActionRequestSchema, (req, c) =>
  handovers.acknowledgeAction(db(), c.uid, req, nowIso),
);
export const finalizeHandover = command('finalizeHandover', FinalizeHandoverRequestSchema, (req, c) =>
  handovers.finalizeHandover(db(), c.uid, req, nowIso),
);
export const recordVerification = command('recordVerification', RecordVerificationRequestSchema, (req, c) =>
  assets.recordVerification(db(), c.uid, req, nowIso),
);
export const recordReviewDecision = command('recordReviewDecision', RecordReviewDecisionRequestSchema, (req, c) =>
  assets.recordReviewDecision(db(), c.uid, req, nowIso),
);
export const exportEvidenceBundle = command('exportEvidenceBundle', ExportEvidenceBundleRequestSchema, (req, c) =>
  buildExport(db(), c.uid, req.orgId, req.handoverId, nowIso),
);

// --- Judge-safe synthetic demo namespace (TRD §13.5) ---------------------------------
export const startDemoSession = command('startDemoSession', StartDemoSessionRequestSchema, (req, c) =>
  demo.startDemoSession(db(), c.uid, req.role, req.scenario, nowIso),
);
export const switchDemoRole = command('switchDemoRole', SwitchDemoRoleRequestSchema, (req, c) =>
  demo.switchDemoRole(db(), c.uid, req.orgId, req.role, nowIso),
);
export const requestDemoReset = command('requestDemoReset', RequestDemoResetRequestSchema, (req, c) =>
  demo.requestDemoReset(db(), c.uid, req.sessionId, req.scenario, nowIso),
);
