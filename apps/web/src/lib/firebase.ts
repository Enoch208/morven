'use client';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, setLogLevel, type Firestore } from 'firebase/firestore';
import { getFunctions, type Functions } from 'firebase/functions';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { RECAPTCHA_SITE_KEY, firebaseConfig } from './config';

let app: FirebaseApp | null = null;
let db: Firestore | null = null;
let appCheckState: 'ACTIVE' | 'NOT_CONFIGURED' | 'FAILED' = 'NOT_CONFIGURED';
let appCheck: AppCheck | null = null;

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
    if (RECAPTCHA_SITE_KEY && typeof window !== 'undefined') {
      // App Check (TRD §13) via reCAPTCHA Enterprise ("Fraud Defense" in the Firebase console),
      // initialised before any request so callables, Firestore and
      // AI Logic all carry a token. Never a committed debug token.
      try {
        appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
        appCheckState = 'ACTIVE';
      } catch {
        appCheckState = 'FAILED';
      }
    }
  }
  return { app, auth: getAuth(app), db: db ?? getFirestore(app), functions: getFunctions(app) };
}

export const getAppCheckState = () => appCheckState;

/** Diagnostics: try to obtain an App Check token and report the outcome (never the token). */
export async function probeAppCheck(): Promise<string> {
  if (!appCheck) return appCheckState === 'FAILED' ? 'Failed to initialise' : 'Not configured';
  try { const t = await getToken(appCheck); return t.token ? 'Token issued' : 'No token'; }
  catch (e) { return `Token request failed: ${(e as { code?: string }).code ?? (e as Error).message}`; }
}
