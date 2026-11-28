import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { IncomingEventV1 } from '@morven/domain';
import { COMMANDS, INGEST_COMMANDS } from '../../functions/src/commands';
import { createRouter, type HttpRequest } from '../../functions/src/http/router';
import { processIncomingEvent, firestoreAttachmentLookup } from '../../functions/src/services/ingest';
import { sweepAll } from '../../functions/src/services/pipeline';
import * as demo from '../../functions/src/services/demo';

/**
 * Spark-plan HTTP host against the Firestore emulator: the real router, commands,
 * ingestion pipeline, Firestore attachments and sweep. Only token verification is faked
 * (`Bearer uid:<uid>`). Run with `pnpm test:integration`.
 */
const ORG = 'it_http_api';
const TECH = 'http_tech';
const LEAD = 'http_lead';
const now = () => new Date().toISOString();
let db: Firestore;
let handle: ReturnType<typeof createRouter>;
let seq = 0;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

const call = async (name: string, uid: string | null, data: unknown) => {
  const req: HttpRequest = { method: 'POST', url: `/api/${name}`, headers: uid ? { authorization: `Bearer uid:${uid}` } : {}, body: JSON.stringify({ data }) };
  const res = await handle(req);
  return { status: res.status, ...(JSON.parse(res.body) as { result?: any; error?: any }) };
};

function envelope(over: Partial<IncomingEventV1> = {}): IncomingEventV1 {
  const text = 'FACP-02 Zone 3 fault cleared, ready for handover.';
  const quote = 'Zone 3 fault cleared';
  return {
    schemaVersion: 1,
    clientEventId: `http_evt_${String(++seq).padStart(4, '0')}`,
    authorUid: TECH,
    assetId: 'FACP-02',
    siteId: 'north_quay',
    sourceType: 'HUMAN_NOTE',
    originalText: text,
    observedAt: '2026-11-22T16:12:00+01:00',
    observedAtAuthority: 'USER_ENTERED',
    declaredAttachmentPaths: [],
    candidateClaims: [{ claimType: 'RESTORATION_CLAIM', proposedState: 'CLAIMED_RESTORED', assetId: 'FACP-02', sourceSpan: { start: text.indexOf(quote), end: text.indexOf(quote) + quote.length, exactQuote: quote }, inferenceSource: 'HUMAN_ENTRY', humanConfirmed: true }],
    structuredFields: null,
    supersedesEventId: null,
    synthetic: true,
    ...over,
  };
}

const stage = async (env: IncomingEventV1) => {
  await db.doc(`orgs/${ORG}/incomingEvents/${env.clientEventId}`).create(env);
  return env.clientEventId;
};

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run via `pnpm test:integration`.');
  initializeApp({ projectId: 'demo-morven' }, 'http-api');
  db = getFirestore(getApps().find((a) => a.name === 'http-api')!);
  db.settings({ ignoreUndefinedProperties: true });
  await db.recursiveDelete(db.doc(`orgs/${ORG}`));
  await demo.seedOrg(
    db,
    {
      orgId: ORG,
      name: 'HTTP site',
      scenario: 'BASELINE',
      members: [
        { uid: TECH, role: 'TECHNICIAN', displayName: 'Tech', synthetic: true },
        { uid: LEAD, role: 'SHIFT_LEAD', displayName: 'Lead', synthetic: true },
      ],
    },
    now,
  );
  handle = createRouter({
    db: () => db,
    verify: {
      idToken: async (t) => {
        if (!t.startsWith('uid:')) throw new Error('bad token');
        return { uid: t.slice(4) };
      },
      appCheck: async () => ({}),
    },
    commands: { ...COMMANDS, ...INGEST_COMMANDS },
    now,
    enforceAppCheck: false,
    allowedOrigins: '*',
  });
});

afterAll(async () => {
  await Promise.all(getApps().filter((a) => a.name === 'http-api').map((a) => deleteApp(a)));
});

describe('POST /api/ingest', () => {
  it('turns a staged claim into a canonical event and projection, idempotently', async () => {
    const id = await stage(envelope());
    const first = await call('ingest', TECH, { orgId: ORG, clientEventId: id });
    expect(first.status).toBe(200);
    expect(first.result).toMatchObject({ status: 'PROCESSED', eventId: `evt_${id}`, assetRevision: 1, projection: { revision: 1 } });
    const asset = (await db.doc(`orgs/${ORG}/assets/FACP-02`).get()).data();
    expect(asset).toMatchObject({ evaluatedRevision: 1, currentState: 'CLAIMED_RESTORED' });

    const again = await call('ingest', TECH, { orgId: ORG, clientEventId: id });
    expect(again.result).toMatchObject({ status: 'PROCESSED', assetRevision: 1, projection: { revision: 1, created: false } });
  });

  it('requires an authenticated active member of the org', async () => {
    expect((await call('ingest', null, { orgId: ORG, clientEventId: 'http_none_01' })).status).toBe(401);
    const outsider = await call('ingest', 'outsider', { orgId: ORG, clientEventId: 'http_none_01' });
    expect(outsider.status).toBe(403);
    expect(outsider.error).toMatchObject({ status: 'PERMISSION_DENIED', details: { code: 'INSUFFICIENT_ROLE' } });
  });

  it('reports a missing staged document without writing anything', async () => {
    const r = await call('ingest', TECH, { orgId: ORG, clientEventId: 'http_missing_01' });
    expect(r.result).toMatchObject({ status: 'REJECTED', reasonCode: 'BAD_SCHEMA' });
    expect((await db.doc(`orgs/${ORG}/processing/http_missing_01`).get()).exists).toBe(false);
  });
});

describe('Firestore-stored attachments', () => {
  it('accepts an author-bound image and records server-observed size and MD5', async () => {
    const env = envelope();
    const path = `orgs/${ORG}/evidence/${env.clientEventId}/photo_1.jpg`;
    await db.doc(`orgs/${ORG}/evidence/${env.clientEventId}/files/photo_1.jpg`).create({ authorUid: TECH, contentType: 'image/jpeg', data: JPEG });
    await stage({ ...env, declaredAttachmentPaths: [path] });
    const r = await call('ingest', TECH, { orgId: ORG, clientEventId: env.clientEventId });
    expect(r.result).toMatchObject({ status: 'PROCESSED' });
    const event = (await db.doc(`orgs/${ORG}/events/evt_${env.clientEventId}`).get()).data()!;
    expect(event.attachments).toEqual([{ path, contentType: 'image/jpeg', size: JPEG.length, md5Hash: expect.any(String) }]);
  });

  it('rejects images uploaded by someone else, with forged types, or missing', async () => {
    const cases: [string, Record<string, unknown> | null, string][] = [
      ['other_author', { authorUid: LEAD, contentType: 'image/jpeg', data: JPEG }, 'INVALID_EVIDENCE_PATH'],
      ['forged_type', { authorUid: TECH, contentType: 'image/jpeg', data: Buffer.from('<html>evil</html>') }, 'INVALID_EVIDENCE_PATH'],
      ['missing', null, 'MISSING_ATTACHMENT'],
    ];
    for (const [img, doc, reason] of cases) {
      const env = envelope();
      if (doc) await db.doc(`orgs/${ORG}/evidence/${env.clientEventId}/files/${img}.jpg`).create(doc);
      await stage({ ...env, declaredAttachmentPaths: [`orgs/${ORG}/evidence/${env.clientEventId}/${img}.jpg`] });
      const r = await call('ingest', TECH, { orgId: ORG, clientEventId: env.clientEventId });
      expect(r.result, img).toMatchObject({ status: 'REJECTED', reasonCode: reason });
    }
  });
});

describe('sweep', () => {
  it('ingests staged envelopes that were never processed and re-projects lagging assets', async () => {
    const a = await stage(envelope({ assetId: 'FACP-02', candidateClaims: [], originalText: 'swept note A' }));
    const b = await stage(envelope({ assetId: 'FACP-02', candidateClaims: [], originalText: 'swept note B' }));
    // A third was ingested but its projection was lost.
    const c = await stage(envelope({ assetId: 'FACP-02', candidateClaims: [], originalText: 'swept note C' }));
    await processIncomingEvent(db, ORG, c, firestoreAttachmentLookup(db), now);

    expect((await call('sweep', TECH, { orgId: ORG })).status).toBe(403);
    const r = await call('sweep', LEAD, { orgId: ORG });
    expect(r.status).toBe(200);
    expect(r.result).toMatchObject({ orgId: ORG, processed: 2, failed: 0, complete: true });
    for (const id of [a, b]) expect((await db.doc(`orgs/${ORG}/processing/${id}`).get()).get('status')).toBe('PROCESSED');
    const asset = (await db.doc(`orgs/${ORG}/assets/FACP-02`).get()).data()!;
    expect(asset.evaluatedRevision).toBe(asset.revision);

    // Nothing left to do on a second pass.
    expect((await call('sweep', LEAD, { orgId: ORG })).result).toMatchObject({ processed: 0, rejected: 0, reprojected: 0 });
  });

  it('pages through a large backlog with a resumable cursor', async () => {
    const reports = await sweepAll(db, now, { maxScan: 2 });
    const mine = reports.find((x) => x.orgId === ORG)!;
    expect(mine).toMatchObject({ scanned: 2, complete: false });
    expect(mine.nextAfter).toEqual(expect.any(String));
  });
});

describe('commands over HTTP', () => {
  it('starts a demo session through the same registry as the callables', async () => {
    const r = await call('startDemoSession', 'http_demo_user', { role: 'TECHNICIAN' });
    expect(r.status).toBe(200);
    expect(r.result).toMatchObject({ created: true, orgId: expect.any(String), sessionId: expect.any(String) });
  });
});
