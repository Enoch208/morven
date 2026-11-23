import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

let firestore: Firestore | null = null;

function ensureApp() {
  if (getApps().length === 0) initializeApp();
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
