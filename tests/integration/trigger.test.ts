import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { IncomingEventV1 } from '@morven/domain';
import * as demo from '../../functions/src/services/demo';

/**
 * Exercises the real `onIncomingEventCreated` trigger in the Functions emulator
 * (bundle from `pnpm build`): staging write → canonical event → projection.
 */
const ORG = 'it_trigger';
const TECH = 'tr_tech';
const now = () => new Date().toISOString();
let db: Firestore;

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await read();
    if (v !== undefined) return v;
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for trigger');
    await new Promise((r) => setTimeout(r, 250));
  }
}

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_EMULATOR_HUB) throw new Error('Run via `pnpm test:integration`.');
  initializeApp({ projectId: 'demo-morven' }, 'trigger');
  db = getFirestore(getApps().find((a) => a.name === 'trigger')!);
  db.settings({ ignoreUndefinedProperties: true });
  await db.recursiveDelete(db.doc(`orgs/${ORG}`));
  await demo.seedOrg(db, { orgId: ORG, name: 'Trigger site', scenario: 'BASELINE', members: [{ uid: TECH, role: 'TECHNICIAN', displayName: 'Tech', synthetic: true }] }, now);
});

afterAll(async () => {
  await Promise.all(getApps().filter((a) => a.name === 'trigger').map((a) => deleteApp(a)));
});

describe('onIncomingEventCreated (Functions emulator)', { timeout: 90_000 }, () => {
  it('turns a staged claim into a canonical event and a re-evaluated projection', async () => {
    const text = 'FACP-02 Zone 3 fault cleared, ready for handover.';
    const quote = 'Zone 3 fault cleared';
    const env: IncomingEventV1 = {
      schemaVersion: 1,
      clientEventId: 'tr_claim_0001',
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
    };
    await db.doc(`orgs/${ORG}/incomingEvents/${env.clientEventId}`).create(env);

    const processing = await waitFor(async () => {
      const d = (await db.doc(`orgs/${ORG}/processing/${env.clientEventId}`).get()).data();
      return d?.status === 'PROCESSED' || d?.status === 'REJECTED' ? d : undefined;
    });
    expect(processing).toMatchObject({ status: 'PROCESSED', eventId: 'evt_tr_claim_0001', assetRevision: 1 });

    const asset = await waitFor(async () => {
      const a = (await db.doc(`orgs/${ORG}/assets/FACP-02`).get()).data();
      return a && a.evaluatedRevision === 1 ? a : undefined;
    });
    expect(asset).toMatchObject({ checkOutcome: 'UNKNOWN', currentState: 'CLAIMED_RESTORED' });
  });

  it('records a rejection for an invalid staged envelope', async () => {
    await db.doc(`orgs/${ORG}/incomingEvents/tr_bad_00001`).create({ schemaVersion: 1, clientEventId: 'tr_bad_00001', authorUid: TECH });
    const processing = await waitFor(async () => (await db.doc(`orgs/${ORG}/processing/tr_bad_00001`).get()).data());
    expect(processing).toMatchObject({ status: 'REJECTED', reasonCode: 'BAD_SCHEMA' });
  });
});
