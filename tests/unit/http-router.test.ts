import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Firestore } from 'firebase-admin/firestore';
import { createRouter, MAX_BODY_BYTES, routeName, type HttpRequest, type RouterOptions } from '../../functions/src/http/router';
import { MorvenError } from '../../functions/src/services/errors';

const fakeDb = {} as Firestore;
const echo = { schema: z.object({ n: z.number() }).strict(), run: vi.fn(async (_db: Firestore, i: { n: number }, c: { uid: string; appCheckVerified: boolean }) => ({ n: i.n, uid: c.uid, app: c.appCheckVerified })) };
const denied = { schema: z.object({}).strict(), run: async () => { throw new MorvenError('INSUFFICIENT_ROLE', 'nope', { requiredRoles: ['SUPERVISOR'] }); } };
const boom = { schema: z.object({}).strict(), run: async () => { throw new Error('secret internal detail'); } };

function router(over: Partial<RouterOptions> = {}) {
  return createRouter({
    db: () => fakeDb,
    verify: {
      idToken: async (t) => { if (t !== 'good') throw new Error('bad'); return { uid: 'u1' }; },
      appCheck: async (t) => { if (t !== 'app') throw new Error('bad'); return {}; },
    },
    commands: { echo, denied, boom },
    now: () => '2026-11-28T12:00:00Z',
    enforceAppCheck: true,
    allowedOrigins: ['https://morven.example'],
    cron: { secret: 'a-very-long-cron-secret', run: async () => ({ swept: true }) },
    ...over,
  });
}

const post = (name: string, data: unknown, headers: Record<string, string> = { authorization: 'Bearer good', 'x-firebase-appcheck': 'app' }): HttpRequest => ({
  method: 'POST',
  url: `/api/${name}`,
  headers: { origin: 'https://morven.example', ...headers },
  body: JSON.stringify({ data }),
});
const parse = (r: { body: string }) => JSON.parse(r.body);

describe('HTTP router (callable protocol)', () => {
  it('runs a command for a verified caller and wraps the result', async () => {
    const r = await router()(post('echo', { n: 3 }));
    expect(r.status).toBe(200);
    expect(parse(r)).toEqual({ result: { n: 3, uid: 'u1', app: true } });
    expect(r.headers['Access-Control-Allow-Origin']).toBe('https://morven.example');
  });

  it('requires a valid ID token', async () => {
    const cases: Record<string, string>[] = [{ 'x-firebase-appcheck': 'app' }, { authorization: 'Bearer bad', 'x-firebase-appcheck': 'app' }];
    for (const h of cases) {
      const r = await router()(post('echo', { n: 1 }, h));
      expect(r.status).toBe(401);
      expect(parse(r).error).toMatchObject({ status: 'UNAUTHENTICATED', details: { code: 'EXPIRED_SESSION' } });
    }
  });

  it('enforces App Check when configured, and reports it when not', async () => {
    expect((await router()(post('echo', { n: 1 }, { authorization: 'Bearer good' }))).status).toBe(401);
    expect((await router()(post('echo', { n: 1 }, { authorization: 'Bearer good', 'x-firebase-appcheck': 'forged' }))).status).toBe(401);
    const lax = await router({ enforceAppCheck: false })(post('echo', { n: 1 }, { authorization: 'Bearer good' }));
    expect(parse(lax)).toEqual({ result: { n: 1, uid: 'u1', app: false } });
  });

  it('validates the payload with the command schema', async () => {
    const r = await router()(post('echo', { n: 'x', extra: 1 }));
    expect(r.status).toBe(400);
    expect(parse(r).error).toMatchObject({ status: 'INVALID_ARGUMENT', details: { code: 'INVALID_ARGUMENT' } });
  });

  it('rejects malformed envelopes, oversize bodies, wrong methods and unknown routes', async () => {
    const base = post('echo', { n: 1 });
    expect((await router()({ ...base, body: 'not json' })).status).toBe(400);
    expect((await router()({ ...base, body: '{"n":1}' })).status).toBe(400);
    expect((await router()({ ...base, body: JSON.stringify({ data: 'x'.repeat(300 * 1024) }) })).status).toBe(400);
    expect((await router()({ ...base, method: 'GET' })).status).toBe(400);
    expect((await router()(post('nope', {}))).status).toBe(404);
    expect((await router()(post('constructor', {}))).status).toBe(404);
    expect((await router()({ ...base, url: '/api/../echo' })).status).toBe(404);
  });

  it('maps domain errors to typed statuses and hides unexpected ones', async () => {
    const d = await router()(post('denied', {}));
    expect(d.status).toBe(403);
    expect(parse(d).error).toEqual({ status: 'PERMISSION_DENIED', message: 'nope', details: { code: 'INSUFFICIENT_ROLE', requiredRoles: ['SUPERVISOR'] } });
    const b = await router()(post('boom', {}));
    expect(b.status).toBe(500);
    expect(b.body).not.toContain('secret internal detail');
  });

  it('answers CORS preflight and omits the allow-origin header for unknown origins', async () => {
    const pre = await router()({ method: 'OPTIONS', url: '/api/echo', headers: { origin: 'https://morven.example', 'access-control-request-headers': 'authorization, content-type, x-firebase-appcheck' }, body: '' });
    expect(pre.status).toBe(204);
    expect(pre.headers['Access-Control-Allow-Headers']).toBe('authorization, content-type, x-firebase-appcheck');
    const other = await router()({ ...post('echo', { n: 1 }), headers: { origin: 'https://evil.example', authorization: 'Bearer good', 'x-firebase-appcheck': 'app' } });
    expect(other.headers['Access-Control-Allow-Origin']).toBeUndefined();
    const star = await router({ allowedOrigins: '*' })(post('echo', { n: 1 }));
    expect(star.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  it('runs the scheduled sweep only with the cron secret', async () => {
    const get = (auth?: string): HttpRequest => ({ method: 'GET', url: '/api/sweep', headers: auth ? { authorization: auth } : {}, body: '' });
    expect(parse(await router()(get('Bearer a-very-long-cron-secret')))).toEqual({ result: { swept: true } });
    expect((await router()(get('Bearer wrong'))).status).toBe(403);
    expect((await router()(get())).status).toBe(403);
    expect((await router({ cron: { secret: 'short', run: async () => 1 } })(get('Bearer short'))).status).toBe(403);
    expect((await router({ cron: { secret: undefined, run: async () => 1 } })(get('Bearer '))).status).toBe(403);
  });

  it('serves a health check and resolves rewritten routes', async () => {
    expect(parse(await router()({ method: 'GET', url: '/api/health', headers: {}, body: '' }))).toEqual({ result: { ok: true } });
    expect(routeName('/api?__route=createHandover')).toBe('createHandover');
    expect(routeName('/api/createHandover/')).toBe('createHandover');
    expect(routeName('/api/a/b')).toBeNull();
  });
});

describe('Vercel adapter body reader', () => {
  it('keeps the chunk that crosses the cap so oversize bodies are reported as too large', async () => {
    const { Readable } = await import('node:stream');
    const { readBody } = await import('../../functions/src/http/vercel');
    const chunk = Buffer.alloc(64 * 1024, 'x');
    const body = await readBody(Readable.from(Array.from({ length: 10 }, () => chunk)));
    expect(Buffer.byteLength(body)).toBeGreaterThan(MAX_BODY_BYTES);
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_BODY_BYTES + chunk.length);
    const r = await router()({ ...post('echo', { n: 1 }), body });
    expect(r.status).toBe(400);
    expect(parse(r).error.message).toBe('Request too large.');
    expect(await readBody(Readable.from([Buffer.from('{"data":1}')]))).toBe('{"data":1}');
  });
});
