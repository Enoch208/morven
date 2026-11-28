import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Bytes, collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

/**
 * Emulator denial matrix (TRD §13.1, §17.3). Run with `pnpm test:rules`.
 */
let env: RulesTestEnvironment;
const A = 'org_alpha';
const B = 'org_bravo';

const incoming = (uid: string, id = 'client_evt_001', over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  clientEventId: id,
  authorUid: uid,
  assetId: 'FACP-02',
  siteId: 'north_quay',
  sourceType: 'HUMAN_NOTE',
  originalText: 'Zone 3 fault cleared',
  observedAt: '2026-11-22T16:12:00+01:00',
  observedAtAuthority: 'USER_ENTERED',
  declaredAttachmentPaths: [],
  candidateClaims: [],
  structuredFields: null,
  supersedesEventId: null,
  synthetic: true,
  ...over,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-morven',
    firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const member = (org: string, uid: string, role: string, active = true) =>
      setDoc(doc(db, `orgs/${org}/members/${uid}`), { orgId: org, memberId: uid, role, active, siteIds: ['north_quay'] });
    await setDoc(doc(db, `orgs/${A}`), { orgId: A, synthetic: true });
    await setDoc(doc(db, `orgs/${B}`), { orgId: B, synthetic: true });
    await member(A, 'tech_a', 'TECHNICIAN');
    await member(A, 'lead_a', 'SHIFT_LEAD');
    await member(A, 'sup_a', 'SUPERVISOR');
    await member(A, 'gone_a', 'TECHNICIAN', false);
    await member(B, 'tech_b', 'TECHNICIAN');
    for (const org of [A, B]) {
      await setDoc(doc(db, `orgs/${org}/assets/FACP-02`), { assetId: 'FACP-02', revision: 1 });
      await setDoc(doc(db, `orgs/${org}/assets/FACP-02/checkRuns/1_FIRE_PANEL_RESTORE_v1`), { outcome: 'FAIL' });
      await setDoc(doc(db, `orgs/${org}/events/evt_1`), { eventId: 'evt_1', originalText: 'x' });
      await setDoc(doc(db, `orgs/${org}/policyVersions/FIRE_PANEL_RESTORE_v1`), { policyId: 'FIRE_PANEL_RESTORE' });
      await setDoc(doc(db, `orgs/${org}/handovers/ho_1`), { status: 'UNDER_REVIEW' });
      await setDoc(doc(db, `orgs/${org}/handovers/ho_1/actions/act_1`), { state: 'OPEN' });
      await setDoc(doc(db, `orgs/${org}/processing/client_evt_000`), { status: 'PROCESSED' });
    }
    await setDoc(doc(db, `orgs/${A}/demoSessions/ds_1`), { ownerUid: 'lead_a' });
    await setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_000`), incoming('tech_a', 'client_evt_000'));
  });
});

const as = (uid: string | null) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());

describe('Firestore: tenancy and read access', () => {
  it('unauthenticated users cannot read any organization resource', async () => {
    const db = as(null);
    await assertFails(getDoc(doc(db, `orgs/${A}`)));
    await assertFails(getDoc(doc(db, `orgs/${A}/assets/FACP-02`)));
    await assertFails(getDoc(doc(db, `orgs/${A}/events/evt_1`)));
  });

  it('members read their own org: assets, events, checks, policies, handovers', async () => {
    const db = as('tech_a');
    await assertSucceeds(getDoc(doc(db, `orgs/${A}/assets/FACP-02`)));
    await assertSucceeds(getDoc(doc(db, `orgs/${A}/assets/FACP-02/checkRuns/1_FIRE_PANEL_RESTORE_v1`)));
    await assertSucceeds(getDocs(collection(db, `orgs/${A}/events`)));
    await assertSucceeds(getDoc(doc(db, `orgs/${A}/policyVersions/FIRE_PANEL_RESTORE_v1`)));
    await assertSucceeds(getDoc(doc(db, `orgs/${A}/handovers/ho_1/actions/act_1`)));
    await assertSucceeds(getDoc(doc(db, `orgs/${A}/processing/client_evt_000`)));
  });

  it('a member of org A cannot read org B assets, events or handovers', async () => {
    const db = as('tech_a');
    await assertFails(getDoc(doc(db, `orgs/${B}/assets/FACP-02`)));
    await assertFails(getDoc(doc(db, `orgs/${B}/events/evt_1`)));
    await assertFails(getDoc(doc(db, `orgs/${B}/handovers/ho_1`)));
  });

  it('disabled members lose read access', async () => {
    await assertFails(getDoc(doc(as('gone_a'), `orgs/${A}/assets/FACP-02`)));
  });

  it('technicians read only their own membership; leads read the roster', async () => {
    await assertSucceeds(getDoc(doc(as('tech_a'), `orgs/${A}/members/tech_a`)));
    await assertFails(getDoc(doc(as('tech_a'), `orgs/${A}/members/sup_a`)));
    await assertSucceeds(getDoc(doc(as('lead_a'), `orgs/${A}/members/tech_a`)));
  });

  it('demo session records are visible only to their owner', async () => {
    await assertSucceeds(getDoc(doc(as('lead_a'), `orgs/${A}/demoSessions/ds_1`)));
    await assertFails(getDoc(doc(as('tech_a'), `orgs/${A}/demoSessions/ds_1`)));
  });

  it('incoming envelopes are readable by their author and supervisors only', async () => {
    await assertSucceeds(getDoc(doc(as('tech_a'), `orgs/${A}/incomingEvents/client_evt_000`)));
    await assertSucceeds(getDoc(doc(as('sup_a'), `orgs/${A}/incomingEvents/client_evt_000`)));
    await assertFails(getDoc(doc(as('lead_a'), `orgs/${A}/incomingEvents/client_evt_000`)));
  });
});

describe('Firestore: append-only and server-owned state', () => {
  it('no role can update or delete accepted events, assets, check runs or policies', async () => {
    for (const uid of ['tech_a', 'lead_a', 'sup_a']) {
      const db = as(uid);
      await assertFails(updateDoc(doc(db, `orgs/${A}/events/evt_1`), { originalText: 'rewritten' }));
      await assertFails(deleteDoc(doc(db, `orgs/${A}/events/evt_1`)));
      await assertFails(setDoc(doc(db, `orgs/${A}/events/evt_new`), { eventId: 'evt_new' }));
      await assertFails(updateDoc(doc(db, `orgs/${A}/assets/FACP-02`), { currentState: 'RECORDED_VERIFIED' }));
      await assertFails(setDoc(doc(db, `orgs/${A}/assets/FACP-02/checkRuns/forged`), { outcome: 'PASS' }));
      await assertFails(updateDoc(doc(db, `orgs/${A}/policyVersions/FIRE_PANEL_RESTORE_v1`), { mandatory: [] }));
      await assertFails(updateDoc(doc(db, `orgs/${A}/handovers/ho_1`), { status: 'FINALIZED' }));
      await assertFails(setDoc(doc(db, `orgs/${A}/handovers/ho_1/decisions/forged`), { type: 'HANDOVER_FINALIZED' }));
      await assertFails(setDoc(doc(db, `orgs/${A}/processing/client_evt_009`), { status: 'PROCESSED' }));
    }
  });

  it('members cannot grant themselves a role or join another org', async () => {
    await assertFails(updateDoc(doc(as('tech_a'), `orgs/${A}/members/tech_a`), { role: 'ADMIN' }));
    await assertFails(setDoc(doc(as('tech_a'), `orgs/${B}/members/tech_a`), { role: 'SUPERVISOR', active: true }));
  });
});

describe('Firestore: staging envelope creation', () => {
  it('an active member creates their own well-formed envelope', async () => {
    await assertSucceeds(setDoc(doc(as('tech_a'), `orgs/${A}/incomingEvents/client_evt_001`), incoming('tech_a')));
  });

  it('rejects impersonated author, extra fields, id mismatch and oversize text', async () => {
    const db = as('tech_a');
    await assertFails(setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_001`), incoming('sup_a')));
    await assertFails(setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_001`), { ...incoming('tech_a'), role: 'ADMIN' }));
    await assertFails(setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_001`), incoming('tech_a', 'client_evt_002')));
    await assertFails(setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_001`), incoming('tech_a', 'client_evt_001', { originalText: 'x'.repeat(4001) })));
    await assertFails(setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_001`), incoming('tech_a', 'client_evt_001', { sourceType: 'APPROVAL' })));
    await assertFails(setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_001`), incoming('tech_a', 'client_evt_001', { candidateClaims: Array(13).fill({}) })));
  });

  it('disabled members and other tenants cannot stage events', async () => {
    await assertFails(setDoc(doc(as('gone_a'), `orgs/${A}/incomingEvents/client_evt_001`), incoming('gone_a')));
    await assertFails(setDoc(doc(as('tech_b'), `orgs/${A}/incomingEvents/client_evt_001`), incoming('tech_b')));
  });

  it('staged envelopes are immutable: no overwrite, update or delete', async () => {
    const db = as('tech_a');
    await assertFails(setDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_000`), incoming('tech_a', 'client_evt_000', { originalText: 'changed' })));
    await assertFails(updateDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_000`), { originalText: 'changed' }));
    await assertFails(deleteDoc(doc(db, `orgs/${A}/incomingEvents/client_evt_000`)));
  });
});

describe('Evidence attachments: private, create-only Firestore documents', () => {
  const jpeg = Bytes.fromUint8Array(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]));
  const path = `orgs/${A}/evidence/client_evt_001/files/img_1.jpg`;
  const att = (uid: string, over: Record<string, unknown> = {}) => ({ authorUid: uid, contentType: 'image/jpeg', data: jpeg, ...over });
  const put = (uid: string | null, p: string, data: Record<string, unknown>) => {
    const ctx = uid ? env.authenticatedContext(uid) : env.unauthenticatedContext();
    return setDoc(doc(ctx.firestore(), p), data);
  };

  it('an active submitter stores a bound JPEG at a canonical path, readable by members', async () => {
    await assertSucceeds(put('tech_a', path, att('tech_a')));
    await assertSucceeds(getDoc(doc(as('lead_a'), path)));
  });

  it('rejects wrong type, oversize, bad paths, extra fields, missing binding and other tenants', async () => {
    await assertFails(put('tech_a', path, att('tech_a', { contentType: 'text/html' })));
    await assertFails(put('tech_a', path, att('tech_a', { data: Bytes.fromUint8Array(new Uint8Array(900 * 1024 + 1)) })));
    await assertFails(put('tech_a', path, att('tech_a', { data: Bytes.fromUint8Array(new Uint8Array(0)) })));
    await assertFails(put('tech_a', path, att('tech_a', { data: 'not bytes' })));
    await assertFails(put('tech_a', `orgs/${A}/evidence/client_evt_001/files/img_1.gif`, att('tech_a')));
    await assertFails(put('tech_a', `orgs/${A}/evidence/client_evt_001/files/img_1.png`, att('tech_a')));
    await assertFails(put('tech_a', `orgs/${A}/evidence/bad/files/img_1.jpg`, att('tech_a')));
    await assertFails(put('tech_a', path, att('tech_a', { synthetic: true })));
    await assertFails(put('tech_a', path, { contentType: 'image/jpeg', data: jpeg }));
    await assertFails(put('tech_a', path, att('sup_a')));
    await assertFails(put('gone_a', path, att('gone_a')));
    await assertFails(put('tech_b', path, att('tech_b')));
    await assertFails(put(null, path, att('tech_a')));
  });

  it('a large but in-limit image is accepted', async () => {
    const big = new Uint8Array(900 * 1024);
    big.set([0xff, 0xd8, 0xff]);
    await assertSucceeds(put('tech_a', `orgs/${A}/evidence/client_evt_big/files/img_1.jpg`, att('tech_a', { data: Bytes.fromUint8Array(big) })));
  });

  it('attachments cannot be overwritten or deleted, and are not readable cross-tenant', async () => {
    const own = `orgs/${A}/evidence/client_evt_immutable/files/img_1.jpg`;
    await assertSucceeds(put('tech_a', own, att('tech_a')));
    await assertFails(put('tech_a', own, att('tech_a')));
    await assertFails(updateDoc(doc(as('tech_a'), own), { contentType: 'image/png' }));
    await assertFails(deleteDoc(doc(as('tech_a'), own)));
    await assertFails(getDoc(doc(as('tech_b'), own)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), own)));
  });
});
