import type { Firestore } from 'firebase-admin/firestore';
import { canonicalJson, type DemoScenario, type EvidenceEvent, type Role } from '@morven/domain';
import { DEMO_POLICIES, policyDocId } from '@morven/policy';
import { DEMO_ASSETS, DEMO_SHIFTS, DEMO_SITE, SAFETY_BOUNDARY, SYNTHETIC_BANNER, SYNTHETIC_MEMBERS, demoSeedEvents } from '@morven/fixtures';
import { initialProjection } from './convert.js';
import { MorvenError } from './errors.js';
import { sha256Hex } from './ingest-core.js';
import { refs } from './paths.js';
import { reevaluateAsset } from './projector.js';

export type SeedMember = { uid: string; role: Role; displayName: string; synthetic: boolean };

export type SeedOptions = {
  orgId: string;
  name: string;
  scenario: DemoScenario;
  members: SeedMember[];
  demoSession?: { sessionId: string; ownerUid: string };
};

/** Seal a fixture event with its revision and real deterministic hashes. */
export function sealSeedEvent(e: EvidenceEvent, assetRevision: number): EvidenceEvent {
  const { recordHash: _r, ...rest } = { ...e, assetRevision, incomingPayloadHash: sha256Hex(canonicalJson({ seed: true, eventId: e.eventId })) };
  return { ...rest, recordHash: sha256Hex(canonicalJson(rest)) };
}

/**
 * Seed one synthetic tenant (FR-002, TRD §13.5): org, site, immutable policy versions,
 * the three demo assets, members and scenario events, then compute projections through
 * the same deterministic projector used in production.
 */
export async function seedOrg(db: Firestore, opts: SeedOptions, now: () => string) {
  const r = refs(db);
  const at = now();
  const batch = db.batch();
  batch.set(r.org(opts.orgId), {
    orgId: opts.orgId,
    name: opts.name,
    synthetic: true,
    demo: Boolean(opts.demoSession),
    demoOwnerUid: opts.demoSession?.ownerUid ?? null,
    demoSessionId: opts.demoSession?.sessionId ?? null,
    banner: SYNTHETIC_BANNER,
    safetyBoundary: SAFETY_BOUNDARY,
    // Cloud AI is never implicit: each cloud action needs per-action consent (PRD §9.1).
    cloudAiPolicy: 'PER_ACTION_CONSENT',
    scenario: opts.scenario,
    shifts: DEMO_SHIFTS,
    createdAt: at,
  });
  batch.set(r.site(opts.orgId, DEMO_SITE.siteId), { ...DEMO_SITE, orgId: opts.orgId });
  for (const p of DEMO_POLICIES) batch.set(r.policyVersion(opts.orgId, policyDocId(p.policyId, p.policyVersion)), p);
  for (const m of opts.members) {
    batch.set(r.member(opts.orgId, m.uid), {
      orgId: opts.orgId,
      memberId: m.uid,
      role: m.role,
      active: true,
      siteIds: [DEMO_SITE.siteId],
      displayName: m.displayName,
      synthetic: m.synthetic,
      updatedAt: at,
    });
  }
  const events = demoSeedEvents(opts.orgId, opts.scenario).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const revisions = new Map<string, number>();
  const lastEvent = new Map<string, string>();
  for (const e of events) {
    const rev = (revisions.get(e.assetId) ?? 0) + 1;
    revisions.set(e.assetId, rev);
    lastEvent.set(e.assetId, e.eventId);
    batch.set(r.event(opts.orgId, e.eventId), sealSeedEvent(e, rev));
  }
  for (const a of DEMO_ASSETS) {
    batch.set(r.asset(opts.orgId, a.assetId), {
      ...a,
      orgId: opts.orgId,
      ...initialProjection(),
      revision: revisions.get(a.assetId) ?? 0,
      lastCanonicalEventId: lastEvent.get(a.assetId) ?? null,
    });
  }
  if (opts.demoSession) {
    batch.set(r.demoSession(opts.orgId, opts.demoSession.sessionId), {
      sessionId: opts.demoSession.sessionId,
      ownerUid: opts.demoSession.ownerUid,
      scenario: opts.scenario,
      createdAt: at,
      synthetic: true,
    });
  }
  await batch.commit();
  for (const a of DEMO_ASSETS) await reevaluateAsset(db, opts.orgId, a.assetId, now);
}

/**
 * Daily caps for the public demo (TRD §13.5, §18.2). Override via environment. Each new
 * session costs ~30 Firestore writes, so 50/day stays well inside the Spark plan's 20k.
 */
const DEMO_SESSIONS_PER_DAY = Number(process.env.MORVEN_DEMO_SESSIONS_PER_DAY ?? 50);
const DEMO_RESETS_PER_SESSION_PER_DAY = Number(process.env.MORVEN_DEMO_RESETS_PER_DAY ?? 20);

/** Atomically consume one unit of a daily quota; throws RATE_LIMITED when exhausted. */
async function consumeQuota(db: Firestore, key: string, limit: number, now: () => string) {
  const ref = refs(db).system(key);
  await db.runTransaction(async (tx) => {
    const used = ((await tx.get(ref)).get('count') as number | undefined) ?? 0;
    if (used >= limit) throw new MorvenError('RATE_LIMITED', 'The demo is busy today. Please try again tomorrow.');
    tx.set(ref, { count: used + 1, updatedAt: now() });
  });
}

export const demoSessionIdFor = (uid: string) => `ds_${sha256Hex(`demo:${uid}`).slice(0, 16)}`;
export const demoOrgIdFor = (sessionId: string) => `demo_${sessionId}`;

function sessionMembers(uid: string, role: Role): SeedMember[] {
  return [
    ...SYNTHETIC_MEMBERS.map((m) => ({ ...m, synthetic: true })),
    { uid, role, displayName: 'You (demo reviewer)', synthetic: false },
  ];
}

/**
 * Per-user isolated synthetic namespace for judges (TRD §13.5, §15.1 /demo). The caller
 * can only ever reach their own derived session; nothing here touches other tenants.
 */
export async function startDemoSession(db: Firestore, uid: string, role: Role, scenario: DemoScenario, now: () => string) {
  const sessionId = demoSessionIdFor(uid);
  const orgId = demoOrgIdFor(sessionId);
  const r = refs(db);
  const existing = await r.org(orgId).get();
  if (existing.exists) {
    // Repair rather than fail: recreate a missing member doc (finding 10).
    await r.member(orgId, uid).set(
      { orgId, memberId: uid, role, active: true, siteIds: [DEMO_SITE.siteId], displayName: 'You (demo reviewer)', synthetic: false, updatedAt: now() },
      { merge: true },
    );
    // Finish any projection a previous seed left unevaluated.
    const assets = await db.collection(`orgs/${orgId}/assets`).get();
    for (const a of assets.docs) {
      if (a.get('revision') !== a.get('evaluatedRevision') || !a.get('latestCheckRunId')) await reevaluateAsset(db, orgId, a.id, now);
    }
    return { sessionId, orgId, created: false };
  }
  await consumeQuota(db, `demoSessions_${now().slice(0, 10)}`, DEMO_SESSIONS_PER_DAY, now);
  await seedOrg(db, { orgId, name: `${DEMO_SITE.name} (your demo)`, scenario, members: sessionMembers(uid, role), demoSession: { sessionId, ownerUid: uid } }, now);
  return { sessionId, orgId, created: true };
}

async function assertOwnDemoOrg(db: Firestore, uid: string, orgId: string) {
  const org = await refs(db).org(orgId).get();
  if (!org.exists || org.get('demo') !== true || org.get('demoOwnerUid') !== uid) {
    throw new MorvenError('NOT_DEMO_SESSION', 'This action is only available in your own demo session.');
  }
}

export async function switchDemoRole(db: Firestore, uid: string, orgId: string, role: Role, now: () => string) {
  await assertOwnDemoOrg(db, uid, orgId);
  await refs(db).member(orgId, uid).set(
    { orgId, memberId: uid, role, active: true, siteIds: [DEMO_SITE.siteId], displayName: 'You (demo reviewer)', synthetic: false, updatedAt: now() },
    { merge: true },
  );
  return { orgId, role };
}

/** Delete and reseed only the caller's own synthetic namespace (TRD §8.3 requestDemoReset). */
export async function requestDemoReset(db: Firestore, uid: string, sessionId: string, scenario: DemoScenario, now: () => string) {
  if (sessionId !== demoSessionIdFor(uid)) throw new MorvenError('NOT_DEMO_SESSION', 'You can only reset your own demo session.');
  const orgId = demoOrgIdFor(sessionId);
  await assertOwnDemoOrg(db, uid, orgId);
  await consumeQuota(db, `demoReset_${sessionId}_${now().slice(0, 10)}`, DEMO_RESETS_PER_SESSION_PER_DAY, now);
  const role = ((await refs(db).member(orgId, uid).get()).get('role') as Role | undefined) ?? 'SHIFT_LEAD';
  await db.recursiveDelete(refs(db).org(orgId));
  await seedOrg(db, { orgId, name: `${DEMO_SITE.name} (your demo)`, scenario, members: sessionMembers(uid, role), demoSession: { sessionId, ownerUid: uid } }, now);
  return { sessionId, orgId, scenario, status: 'RESET' as const };
}
