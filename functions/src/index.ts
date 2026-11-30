import { setGlobalOptions } from 'firebase-functions/v2';
import { COMMANDS } from './commands.js';
import { command } from './services/callable.js';
import { ensureApp } from './services/firebase.js';

// Cloud Functions host (Blaze plan). The Spark-plan deployment serves the same
// commands from Vercel (`functions/src/http/`); see docs/BACKEND.md.

// Create the default Admin app at module load, before any trigger decodes an event
// (otherwise the SDK's own named app is created first and getFirestore() has no default).
ensureApp();

// Cost guardrails (TRD §18.2): bounded instances for the hackathon deployment.
setGlobalOptions({ region: process.env.MORVEN_FUNCTIONS_REGION ?? 'us-central1', maxInstances: 10 });

export { onIncomingEventCreated } from './triggers/onIncomingEvent.js';

// --- Online-only privileged commands (TRD §8.3) -------------------------------------
export const createHandover = command('createHandover', COMMANDS.createHandover);
export const assignAction = command('assignAction', COMMANDS.assignAction);
export const acknowledgeAction = command('acknowledgeAction', COMMANDS.acknowledgeAction);
export const finalizeHandover = command('finalizeHandover', COMMANDS.finalizeHandover);
export const recordVerification = command('recordVerification', COMMANDS.recordVerification);
export const recordReviewDecision = command('recordReviewDecision', COMMANDS.recordReviewDecision);
export const exportEvidenceBundle = command('exportEvidenceBundle', COMMANDS.exportEvidenceBundle);

// --- Judge-safe synthetic demo namespace (TRD §13.5) ---------------------------------
export const startDemoSession = command('startDemoSession', COMMANDS.startDemoSession);
export const switchDemoRole = command('switchDemoRole', COMMANDS.switchDemoRole);
export const requestDemoReset = command('requestDemoReset', COMMANDS.requestDemoReset);
