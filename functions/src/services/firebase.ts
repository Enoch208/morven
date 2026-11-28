import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

let firestore: Firestore | null = null;

/**
 * Service-account credentials for hosts outside Google Cloud (Vercel). The JSON key is
 * read only from the `FIREBASE_SERVICE_ACCOUNT` environment variable, either raw or
 * base64-encoded. It is never committed or logged.
 */
export function serviceAccountFromEnv(raw = process.env.FIREBASE_SERVICE_ACCOUNT): ServiceAccount | null {
  if (!raw || !raw.trim()) return null;
  const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON (or base64 JSON)');
  }
  return {
    projectId: json.project_id as string,
    clientEmail: json.client_email as string,
    privateKey: json.private_key as string,
  };
}

/**
 * Initialize the *default* Admin app. Check by name, not by count: firebase-functions
 * creates its own named app ("__FIREBASE_FUNCTIONS_SDK__") when it decodes a Firestore
 * event before any default app exists, so `getApps().length` can be 1 with no default.
 * On Google Cloud and in the emulators, application-default credentials are used.
 */
export function ensureApp() {
  if (getApps().some((a) => a.name === '[DEFAULT]')) return;
  const sa = serviceAccountFromEnv();
  if (sa) initializeApp({ credential: cert(sa), projectId: sa.projectId });
  else initializeApp();
}

export function db(): Firestore {
  if (!firestore) {
    ensureApp();
    firestore = getFirestore();
    firestore.settings({ ignoreUndefinedProperties: true });
  }
  return firestore;
}

export const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

/**
 * App Check is enforced unless explicitly disabled (`MORVEN_ENFORCE_APP_CHECK=false`,
 * e.g. until the Web client sends tokens) or running in the Functions emulator.
 */
export const enforceAppCheck = () => process.env.MORVEN_ENFORCE_APP_CHECK !== 'false' && !isEmulator();

export const nowIso = () => new Date().toISOString();
