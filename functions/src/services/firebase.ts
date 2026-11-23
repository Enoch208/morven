import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

let firestore: Firestore | null = null;

/**
 * Initialize the *default* Admin app. Check by name, not by count: firebase-functions
 * creates its own named app ("__FIREBASE_FUNCTIONS_SDK__") when it decodes a Firestore
 * event before any default app exists, so `getApps().length` can be 1 with no default.
 */
export function ensureApp() {
  if (!getApps().some((a) => a.name === '[DEFAULT]')) initializeApp();
}

export function db(): Firestore {
  if (!firestore) {
    ensureApp();
    firestore = getFirestore();
    firestore.settings({ ignoreUndefinedProperties: true });
  }
  return firestore;
}

export function bucket() {
  ensureApp();
  return getStorage().bucket();
}

export const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

/** App Check is enforced on deployed callables; disable only for the local emulator. */
export const enforceAppCheck = () => process.env.MORVEN_ENFORCE_APP_CHECK !== 'false' && !isEmulator();

export const nowIso = () => new Date().toISOString();
