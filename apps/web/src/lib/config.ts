/** Public Web config (docs/BACKEND.md "Live deployment"); safe to commit. */
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? 'AIzaSyBIYod5HzJoDVcRdwBs-QVtegP2LA-0VQ0',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? 'morven-7e7aa.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? 'morven-7e7aa',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? 'morven-7e7aa.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '293959677561',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '1:293959677561:web:983cc8e4cb0b7d4aef86a8',
};
export const API_BASE = (process.env.NEXT_PUBLIC_MORVEN_API ?? 'https://morven-api.vercel.app').replace(/\/$/, '');
/**
 * reCAPTCHA v3 site key for App Check (public, like the Web API key). Registered for
 * morven-web.vercel.app and localhost; override for another domain (docs/DEPLOY.md).
 */
export const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY ?? '6LfLzTguAAAAAGGtylE_DcURz_p1OtwHgDC6zBpm';
export const SITE_ID = 'north_quay';
export const DEMO_SCENARIO = 'FACP02_DISCREPANCY' as const;
