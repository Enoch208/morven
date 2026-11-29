'use client';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, setLogLevel, type Firestore } from 'firebase/firestore';
import { getFunctions, type Functions } from 'firebase/functions';
import { RECAPTCHA_SITE_KEY, firebaseConfig } from './config';

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let appCheckState: 'ACTIVE' | 'NOT_CONFIGURED' | 'FAILED' = 'NOT_CONFIGURED';

/** Lazily initialize the client SDK (browser only). */
export function firebase(): { app: FirebaseApp; auth: Auth; db: Firestore; functions: Functions } {
  if (!app) {
    app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    setLogLevel('error');
    // Durable read cache so already-loaded screens (org, role, assets) work after an offline
    // reload (FR-023, D-07). Demo data is synthetic; Diagnostics offers a local clear.
    try {
      db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    } catch {
      db = getFirestore(app);
    }
    if (RECAPTCHA_SITE_KEY) {
      // App Check (TRD §13): only when a real site key exists. Never a committed debug token.
      import('firebase/app-check')
        .then(({ initializeAppCheck, ReCaptchaV3Provider }) => {
          initializeAppCheck(app!, { provider: new ReCaptchaV3Provider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
          appCheckState = 'ACTIVE';
        })
        .catch(() => { appCheckState = 'FAILED'; });
    }
  }
  return { app, auth: getAuth(app), db: db ?? getFirestore(app), functions: getFunctions(app) };
}

export const getAppCheckState = () => appCheckState;
