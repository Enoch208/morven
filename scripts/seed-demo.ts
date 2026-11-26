/**
 * Seed the shared synthetic demo tenant `demo_morven_01` (TRD §2.1, §16).
 *
 *   # against the local emulator
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 pnpm seed:demo
 *   # against a real project (Application Default Credentials; synthetic data only)
 *   GOOGLE_CLOUD_PROJECT=<project> MORVEN_SEED_TECHNICIAN_UID=... MORVEN_SEED_SHIFT_LEAD_UID=... pnpm seed:demo
 *
 * Re-running replaces the tenant. Never point this at an org holding real records.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { DemoScenario, Role } from '@morven/domain';
import { seedOrg, type SeedMember } from '../functions/src/services/demo';

const ORG_ID = 'demo_morven_01';
const scenario = (process.env.MORVEN_SEED_SCENARIO ?? 'FACP02_DISCREPANCY') as DemoScenario;
const projectId = process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCLOUD_PROJECT ?? 'demo-morven';

const accounts: [string | undefined, Role, string][] = [
  [process.env.MORVEN_SEED_TECHNICIAN_UID, 'TECHNICIAN', 'Demo technician'],
  [process.env.MORVEN_SEED_SHIFT_LEAD_UID, 'SHIFT_LEAD', 'Demo shift lead'],
  [process.env.MORVEN_SEED_SUPERVISOR_UID, 'SUPERVISOR', 'Demo supervisor'],
];
const members: SeedMember[] = [
  { uid: 'synthetic_technician', role: 'TECHNICIAN', displayName: 'Synthetic Technician (outgoing)', synthetic: true },
  { uid: 'synthetic_shift_lead', role: 'SHIFT_LEAD', displayName: 'Synthetic Shift Lead (incoming)', synthetic: true },
  { uid: 'synthetic_supervisor', role: 'SUPERVISOR', displayName: 'Synthetic Supervisor', synthetic: true },
  ...accounts.filter(([uid]) => Boolean(uid)).map(([uid, role, displayName]) => ({ uid: uid!, role, displayName, synthetic: false })),
];

initializeApp({ projectId });
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

await db.recursiveDelete(db.doc(`orgs/${ORG_ID}`));
await seedOrg(db, { orgId: ORG_ID, name: 'North Quay Commercial Building', scenario, members }, () => new Date().toISOString());
const assets = await db.collection(`orgs/${ORG_ID}/assets`).get();
console.log(`Seeded ${ORG_ID} (${scenario}) in ${projectId}${process.env.FIRESTORE_EMULATOR_HOST ? ' [emulator]' : ''}`);
for (const a of assets.docs) console.log(`  ${a.id.padEnd(8)} ${a.get('currentState')} (${a.get('checkOutcome')})`);
console.log(`  members: ${members.map((m) => `${m.uid}=${m.role}`).join(', ')}`);
