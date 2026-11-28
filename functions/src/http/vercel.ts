import type { IncomingMessage, ServerResponse } from 'node:http';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { COMMANDS, INGEST_COMMANDS } from '../commands.js';
import { db, ensureApp, nowIso } from '../services/firebase.js';
import { sweepAll } from '../services/pipeline.js';
import { createRouter, MAX_BODY_BYTES, type HttpRequest } from './router.js';

/**
 * Vercel (Node runtime) entry point. Configuration comes only from environment variables:
 *   FIREBASE_SERVICE_ACCOUNT   service-account JSON (raw or base64). Required.
 *   MORVEN_ENFORCE_APP_CHECK   "false" to accept requests without App Check (default: enforce).
 *   MORVEN_ALLOWED_ORIGINS     comma-separated exact origins for CORS (default: "*").
 *   CRON_SECRET                enables the scheduled `GET /api/sweep` (Vercel sends it).
 */
const origins = (process.env.MORVEN_ALLOWED_ORIGINS ?? '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const handle = createRouter({
  db,
  verify: {
    idToken: async (t) => {
      ensureApp();
      return getAuth().verifyIdToken(t);
    },
    appCheck: async (t) => {
      ensureApp();
      return getAppCheck().verifyToken(t);
    },
  },
  commands: { ...COMMANDS, ...INGEST_COMMANDS },
  now: nowIso,
  enforceAppCheck: process.env.MORVEN_ENFORCE_APP_CHECK !== 'false',
  allowedOrigins: origins.length === 0 || origins.includes('*') ? '*' : origins,
  // Vercel Hobby crons run at most daily and must finish within the function timeout.
  cron: { secret: process.env.CRON_SECRET, run: (d) => sweepAll(d, nowIso, { deadline: Date.now() + 45_000 }) },
});

/**
 * Read the request body, stopping once it is known to be over the cap. The chunk that
 * crosses the cap is kept, so the router sees an oversize body and answers
 * "Request too large." instead of failing to parse a truncated one.
 */
export async function readBody(req: AsyncIterable<unknown>): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    chunks.push(b);
    size += b.length;
    if (size > MAX_BODY_BYTES) break; // memory stays bounded at the cap plus one chunk
  }
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const request: HttpRequest = {
    method: req.method ?? 'GET',
    url: req.url ?? '/',
    headers: req.headers,
    body: req.method === 'POST' ? await readBody(req) : '',
  };
  const out = await handle(request);
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}
