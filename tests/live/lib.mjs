// Shared helpers for the live test scripts in tests/live/.
//
// These scripts test a *deployed* MORVEN backend through its public surface only: the
// HTTP API (Firebase callable wire protocol) and the Firebase client SDK under security
// rules. No Admin credentials are used. Every org they touch is a per-user demo session
// (`demo_ds_*`) created by startDemoSession and reset with requestDemoReset at the end.
//
// Environment:
//   MORVEN_API       API base URL (default https://morven-api.vercel.app)
//   MORVEN_REPORTS   directory for JSON reports (default tests/live/reports)
// Quota: each script stays within a few hundred Firestore operations (Spark plan).
import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import {
  Bytes,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  setDoc,
  setLogLevel,
  terminate,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

// Expected rule denials are asserted on; don't let the SDK log each one as an error.
setLogLevel('silent');

/** Public Web config (docs/BACKEND.md "Live deployment"); safe to commit. */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBIYod5HzJoDVcRdwBs-QVtegP2LA-0VQ0',
  authDomain: 'morven-7e7aa.firebaseapp.com',
  projectId: 'morven-7e7aa',
  appId: '1:293959677561:web:983cc8e4cb0b7d4aef86a8',
};
export const API = (process.env.MORVEN_API ?? 'https://morven-api.vercel.app').replace(/\/$/, '');
export const SITE = 'north_quay';
export const RUN = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${randomBytes(3).toString('hex')}`;

// ---------------------------------------------------------------------------
// Result recording. Each check is mapped to one or more spec IDs.
// ---------------------------------------------------------------------------
const results = [];
export const ops = { api: 0, sdkReads: 0, sdkWrites: 0 };

export function check(ids, label, ok, detail) {
  const entry = { ids: [].concat(ids), label, pass: Boolean(ok) };
  if (!ok) entry.detail = detail;
  results.push(entry);
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${entry.ids.join(', ')}] ${label}${ok ? '' : `\n      ${JSON.stringify(detail)?.slice(0, 600)}`}`);
  if (!ok) process.exitCode = 1;
  return Boolean(ok);
}

export function skip(ids, label, reason) {
  results.push({ ids: [].concat(ids), label, pass: null, skipped: reason });
  console.log(`SKIP  [${[].concat(ids).join(', ')}] ${label} — ${reason}`);
}

export async function writeReport(name, extra = {}) {
  const dir = process.env.MORVEN_REPORTS ?? new URL('./reports/', import.meta.url).pathname;
  await mkdir(dir, { recursive: true });
  const passed = results.filter((r) => r.pass === true).length;
  const failed = results.filter((r) => r.pass === false).length;
  const skipped = results.filter((r) => r.pass === null).length;
  const report = { script: name, api: API, run: RUN, measuredAt: new Date().toISOString(), passed, failed, skipped, ops, ...extra, results };
  await writeFile(`${dir}/${name}-latest.json`, JSON.stringify(report, null, 2) + '\n');
  console.log(`\n${name}: ${passed} passed, ${failed} failed, ${skipped} skipped · ops: ${JSON.stringify(ops)}`);
  return report;
}

// ---------------------------------------------------------------------------
// HTTP API (callable wire protocol)
// ---------------------------------------------------------------------------
export async function rawFetch(path, init = {}) {
  ops.api++;
  const t0 = performance.now();
  const res = await fetch(`${API}${path}`, init);
  const text = await res.text();
  const ms = performance.now() - t0;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body, ms };
}

/** POST /api/<name> {"data": data}. `token` may be a string, null (no header) or a function. */
export async function call(name, data, token) {
  const t = typeof token === 'function' ? await token() : token;
  const r = await rawFetch(`/api/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify({ data }),
  });
  return { ...r, result: r.body?.result, error: r.body?.error, code: r.body?.error?.details?.code ?? null };
}

// ---------------------------------------------------------------------------
// Users: anonymous Firebase Auth users, each with a client SDK Firestore instance
// ---------------------------------------------------------------------------
const apps = [];

export async function newUser(label) {
  const app = initializeApp(FIREBASE_CONFIG, `${label}_${RUN}`);
  apps.push(app);
  const auth = getAuth(app);
  const cred = await signInAnonymously(auth);
  const db = getFirestore(app);
  const user = {
    label,
    app,
    auth,
    db,
    uid: cred.user.uid,
    token: () => auth.currentUser.getIdToken(),
    call: (name, data) => call(name, data, () => auth.currentUser.getIdToken()),
  };
  return user;
}

/** A client app that never signs in (unauthenticated reads). */
export function anonymousClient(label) {
  const app = initializeApp(FIREBASE_CONFIG, `${label}_${RUN}`);
  apps.push(app);
  return { app, db: getFirestore(app) };
}

export async function shutdown() {
  for (const app of apps) {
    try {
      await terminate(getFirestore(app));
    } catch {}
    await deleteApp(app).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Firestore client helpers (all under security rules)
// ---------------------------------------------------------------------------
export async function read(db, path) {
  ops.sdkReads++;
  const s = await getDoc(doc(db, path));
  return s.exists() ? s.data() : null;
}
export async function readAll(db, path) {
  const s = await getDocs(collection(db, path));
  ops.sdkReads += Math.max(1, s.size);
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
/** Resolve to 'ALLOWED' or the Firestore error code (e.g. 'permission-denied'). */
export async function attempt(fn) {
  try {
    await fn();
    return 'ALLOWED';
  } catch (e) {
    return e?.code ?? String(e);
  }
}
export const tryRead = (db, path) => attempt(async () => {
  ops.sdkReads++;
  await getDoc(doc(db, path));
});
export const tryList = (db, path) => attempt(async () => {
  ops.sdkReads++;
  await getDocs(collection(db, path));
});
export const trySet = (db, path, data) => attempt(async () => {
  ops.sdkWrites++;
  await setDoc(doc(db, path), data);
});
export const tryUpdate = (db, path, data) => attempt(async () => {
  ops.sdkWrites++;
  await updateDoc(doc(db, path), data);
});
export const tryDelete = (db, path) => attempt(async () => {
  ops.sdkWrites++;
  await deleteDoc(doc(db, path));
});
export { Bytes };

// ---------------------------------------------------------------------------
// Event envelopes (IncomingEventV1, TRD §8.1)
// ---------------------------------------------------------------------------
let seq = 0;
export const newId = (prefix = 'lv') => `${prefix}_${RUN}_${String(++seq).padStart(3, '0')}`;

/** A human-entered, human-confirmed claim quoting `quote` exactly from `text`. */
export function claim(text, quote, assetId, claimType = 'RESTORATION_CLAIM', proposedState = 'CLAIMED_RESTORED', extra = {}) {
  const start = text.indexOf(quote);
  if (start < 0) throw new Error(`quote not in text: ${quote}`);
  return {
    claimType,
    proposedState,
    assetId,
    sourceSpan: { start, end: start + quote.length, exactQuote: quote },
    inferenceSource: 'HUMAN_ENTRY',
    humanConfirmed: true,
    ...extra,
  };
}

export function envelope(user, over = {}) {
  return {
    schemaVersion: 1,
    clientEventId: over.clientEventId ?? newId(),
    authorUid: user.uid,
    assetId: 'FACP-02',
    siteId: SITE,
    sourceType: 'HUMAN_NOTE',
    originalText: 'Live test note.',
    observedAt: null,
    observedAtAuthority: 'UNKNOWN',
    declaredAttachmentPaths: [],
    candidateClaims: [],
    structuredFields: null,
    supersedesEventId: null,
    synthetic: false,
    ...over,
  };
}

/** WAT wall-clock time on the demo day (TRD §16 uses 2026-11-22, UTC+1). */
export const wat = (hhmm) => `2026-11-22T${hhmm}:00+01:00`;

/** Stage an envelope with the client SDK (rules apply). Returns the Firestore result. */
export async function stage(user, orgId, env) {
  const r = await trySet(user.db, `orgs/${orgId}/incomingEvents/${env.clientEventId}`, env);
  return r;
}

/** Stage then POST /api/ingest. Returns { staged, res, result }. */
export async function submit(user, orgId, over) {
  const env = envelope(user, over);
  const staged = await stage(user, orgId, env);
  if (staged !== 'ALLOWED') return { env, staged, res: null, result: null };
  const res = await user.call('ingest', { orgId, clientEventId: env.clientEventId });
  return { env, staged, res, result: res.result };
}

export const JPEG = (n = 32) => {
  const b = new Uint8Array(n);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  return b;
};
export const PNG = (n = 32) => {
  const b = new Uint8Array(n);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return b;
};
export const attachmentDoc = (orgId, clientEventId, file) => `orgs/${orgId}/evidence/${clientEventId}/files/${file}`;
export const attachmentPath = (orgId, clientEventId, file) => `orgs/${orgId}/evidence/${clientEventId}/${file}`;

/**
 * Counted upload (upload-quota rules): write the evidence file in one batch with the uploader's
 * counter orgs/{orgId}/uploadQuota/{uid} = {count: previous + 1, lastFile: "{clientEventId}/{file}"}.
 * Resolves to 'ALLOWED' or the Firestore error code, like trySet.
 */
export const uploadCounted = (user, path, data) => attempt(async () => {
  const m = /^orgs\/([^/]+)\/evidence\/([^/]+)\/files\/(.+)$/.exec(path);
  if (!m) throw Object.assign(new Error('not an evidence path'), { code: 'bad-path' });
  const [, orgId, ce, file] = m;
  const qRef = doc(user.db, `orgs/${orgId}/uploadQuota/${user.uid}`);
  ops.sdkReads++;
  const q = await getDocFromServer(qRef).catch(() => null);
  const previous = q?.exists() ? q.get('count') : 0;
  ops.sdkWrites += 2;
  const b = writeBatch(user.db);
  b.set(doc(user.db, path), data);
  b.set(qRef, { count: previous + 1, lastFile: `${ce}/${file}` });
  await b.commit();
});

/** Snapshot an org's asset projections for comparisons (no UIDs). */
export async function assetStates(db, orgId) {
  const out = {};
  for (const id of ['FACP-02', 'GEN-01', 'DOOR-04']) {
    const a = await read(db, `orgs/${orgId}/assets/${id}`);
    out[id] = a && {
      currentState: a.currentState,
      checkOutcome: a.checkOutcome,
      checkSeverity: a.checkSeverity,
      revision: a.revision,
      evaluatedRevision: a.evaluatedRevision,
      latestCheckRunId: a.latestCheckRunId,
      unresolvedBlockerCount: a.unresolvedBlockerCount,
      humanVerification: a.humanVerification ? a.humanVerification.checkRunId : null,
    };
  }
  return out;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
