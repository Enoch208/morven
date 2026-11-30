import { timingSafeEqual } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { Caller, Command } from '../commands.js';
import { MorvenError, toPublicError, type ErrorStatus } from '../services/errors.js';
import { logger } from '../services/log.js';

/**
 * Spark-plan HTTP host for MORVEN commands (replaces the Cloud Functions wrapper).
 *
 * Speaks the Firebase callable wire protocol, so the Web client can keep using
 * `httpsCallableFromURL(functions, `${API}/api/<name>`)`, which sends the ID token and
 * App Check token automatically:
 *   request   POST {"data": <payload>}  Authorization: Bearer <ID token>, X-Firebase-AppCheck
 *   success   200  {"result": <value>}
 *   failure   4xx/5xx {"error": {"status": "PERMISSION_DENIED", "message", "details": {"code"}}}
 *
 * The router is host-agnostic (plain request/response objects) so it is unit-testable;
 * `vercel.ts` adapts it to a Node handler.
 */

export type HttpRequest = {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
};
export type HttpResponse = { status: number; headers: Record<string, string>; body: string };

export type Verifier = {
  /** Resolve a Firebase Auth ID token to its uid; throw if invalid or expired. */
  idToken: (token: string) => Promise<{ uid: string }>;
  /** Verify an App Check token; throw if invalid. */
  appCheck: (token: string) => Promise<unknown>;
};

export type RouterOptions = {
  db: () => Firestore;
  verify: Verifier;
  commands: Record<string, Command>;
  now: () => string;
  enforceAppCheck: boolean;
  /** Exact origins allowed by CORS, or '*'. Auth is by bearer token, never cookies. */
  allowedOrigins: readonly string[] | '*';
  /** Scheduled sweep: `GET /api/sweep` with `Authorization: Bearer <cronSecret>`. */
  cron?: { secret: string | undefined; run: (db: Firestore) => Promise<unknown> };
};

export const MAX_BODY_BYTES = 256 * 1024;

const HTTP_STATUS: Record<ErrorStatus, number> = {
  unauthenticated: 401,
  'permission-denied': 403,
  'not-found': 404,
  'invalid-argument': 400,
  aborted: 409,
  'failed-precondition': 400,
  'resource-exhausted': 429,
  internal: 500,
};

const ROUTE_RE = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const HEADER_LIST_RE = /^[A-Za-z0-9-]+(\s*,\s*[A-Za-z0-9-]+)*$/;
const DEFAULT_ALLOWED_HEADERS = 'Authorization, Content-Type, X-Firebase-AppCheck, X-Firebase-GMPID, X-Firebase-Client, Firebase-Instance-ID-Token';

class HttpFailure extends Error {
  constructor(
    readonly status: ErrorStatus,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const header = (req: HttpRequest, name: string): string | undefined => {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

function bearer(req: HttpRequest): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(header(req, 'authorization') ?? '');
  return m ? m[1]! : null;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Route name from `/api/<name>`, or from `?__route=` when the host rewrote the path. */
export function routeName(url: string): string | null {
  const u = new URL(url, 'http://localhost');
  const fromQuery = u.searchParams.get('__route');
  const name = fromQuery ?? /^\/api\/([^/]+)\/?$/.exec(u.pathname)?.[1] ?? null;
  return name && ROUTE_RE.test(name) ? name : null;
}

export function createRouter(opts: RouterOptions) {
  function cors(req: HttpRequest): Record<string, string> {
    const origin = header(req, 'origin');
    if (opts.allowedOrigins === '*') return { 'Access-Control-Allow-Origin': '*' };
    if (origin && opts.allowedOrigins.includes(origin)) return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
    return { Vary: 'Origin' };
  }

  function json(req: HttpRequest, status: number, payload: unknown): HttpResponse {
    return {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req) },
      body: JSON.stringify(payload),
    };
  }

  function fail(req: HttpRequest, err: unknown, name: string): HttpResponse {
    let e: { status: ErrorStatus; message: string; details: Record<string, unknown> | undefined };
    if (err instanceof HttpFailure) e = { status: err.status, message: err.message, details: err.details };
    else {
      e = toPublicError(err);
      if (err instanceof MorvenError) logger.info(`${name} rejected`, { code: err.code });
      else logger.error(`${name} failed`, { error: (err as Error)?.message });
    }
    const error: Record<string, unknown> = { status: e.status.toUpperCase().replace(/-/g, '_'), message: e.message };
    if (e.details) error.details = e.details;
    return json(req, HTTP_STATUS[e.status], { error });
  }

  async function authenticate(req: HttpRequest): Promise<Caller> {
    const token = bearer(req);
    if (!token) throw new HttpFailure('unauthenticated', 'Sign in again to continue.', { code: 'EXPIRED_SESSION' });
    let uid: string;
    try {
      uid = (await opts.verify.idToken(token)).uid;
    } catch {
      throw new HttpFailure('unauthenticated', 'Sign in again to continue.', { code: 'EXPIRED_SESSION' });
    }
    // App Check proves the request came from the registered app; it is not authorization.
    const appToken = header(req, 'x-firebase-appcheck');
    let appCheckVerified = false;
    if (appToken) {
      try {
        await opts.verify.appCheck(appToken);
        appCheckVerified = true;
      } catch {
        appCheckVerified = false;
      }
    }
    if (opts.enforceAppCheck && !appCheckVerified) throw new HttpFailure('unauthenticated', 'App verification failed.');
    return { uid, appCheckVerified };
  }

  return async function handle(req: HttpRequest): Promise<HttpResponse> {
    const method = req.method.toUpperCase();
    const name = routeName(req.url);

    if (method === 'OPTIONS') {
      const requested = header(req, 'access-control-request-headers');
      return {
        status: 204,
        headers: {
          ...cors(req),
          'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
          'Access-Control-Allow-Headers': requested && HEADER_LIST_RE.test(requested) ? requested : DEFAULT_ALLOWED_HEADERS,
          'Access-Control-Max-Age': '3600',
        },
        body: '',
      };
    }

    const label = name ?? 'unknown';
    try {
      if (name === 'health' && method === 'GET') return json(req, 200, { result: { ok: true } });

      if (name === 'sweep' && method === 'GET') {
        const secret = opts.cron?.secret;
        const token = bearer(req);
        if (!opts.cron || !secret || secret.length < 16 || !token || !safeEqual(token, secret))
          throw new HttpFailure('permission-denied', 'Not allowed.');
        return json(req, 200, { result: await opts.cron.run(opts.db()) });
      }

      const cmd = name ? opts.commands[name] : undefined;
      if (!cmd || !Object.prototype.hasOwnProperty.call(opts.commands, name!)) throw new HttpFailure('not-found', 'Unknown endpoint.');
      if (method !== 'POST') throw new HttpFailure('invalid-argument', 'Use POST.');
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) throw new HttpFailure('invalid-argument', 'Request too large.');

      let envelope: unknown;
      try {
        envelope = JSON.parse(req.body || 'null');
      } catch {
        throw new HttpFailure('invalid-argument', 'Request body must be JSON.');
      }
      if (!envelope || typeof envelope !== 'object' || !('data' in envelope))
        throw new HttpFailure('invalid-argument', 'Request body must be {"data": ...}.');

      const caller = await authenticate(req);
      const parsed = cmd.schema.safeParse((envelope as { data: unknown }).data);
      if (!parsed.success) {
        throw new MorvenError('INVALID_ARGUMENT', 'Request failed validation.', {
          issues: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }
      const result = await cmd.run(opts.db(), parsed.data, caller, opts.now);
      return json(req, 200, { result: result ?? null });
    } catch (err) {
      return fail(req, err, label);
    }
  };
}
