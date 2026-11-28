// Live latency (TRD §18.3 engineering intent; no SLO is specified) for health, ingest and
// createHandover: ~20 calls each, reporting p50 and max of measured client-side wall time
// from this machine. Nothing here is a load test: calls are sequential.
//
//   node tests/live/latency.mjs            warm runs only
//   node tests/live/latency.mjs --cold     also measure one cold call per route: before
//                                          each, redeploy the existing .vercel/output
//                                          (`npx vercel deploy --prebuilt --prod --yes`),
//                                          so the next request hits a fresh instance
import { execFileSync } from 'node:child_process';
import { SITE, check, envelope, newId, newUser, rawFetch, shutdown, sleep, stage, writeReport } from './lib.mjs';

const COLD = process.argv.includes('--cold');
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))];
  return { n: s.length, min: Math.round(s[0]), p50: Math.round(q(0.5)), max: Math.round(s[s.length - 1]) };
};
function redeploy() {
  const out = execFileSync('npx', ['vercel', 'deploy', '--prebuilt', '--prod', '--yes'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return /https:\/\/[a-z0-9-]+\.vercel\.app/.exec(out)?.[0] ?? 'unknown';
}

const U = await newUser('latency');
const s = (await U.call('startDemoSession', { role: 'TECHNICIAN', scenario: 'BASELINE' })).result;
const orgId = s.orgId;
const cold = {};
const coldRaw = {};

async function coldCall(label, fn) {
  if (!COLD) return;
  const url = redeploy();
  await sleep(3000);
  const r = await fn();
  cold[label] = Math.round(r.ms);
  coldRaw[label] = { status: r.status, deployment: url.replace(/^https?:\/\//, ''), vercelId: r.headers.get('x-vercel-id') };
}

// --- cold probes (each on a fresh deployment) ----------------------------------------
await coldCall('health', () => rawFetch('/api/health'));
const coldEvent = envelope(U, { assetId: 'GEN-01', originalText: 'Latency probe (cold)', observedAt: '2026-11-22T14:50:00+01:00', observedAtAuthority: 'USER_ENTERED' });
if (COLD) await stage(U, orgId, coldEvent);
await coldCall('ingest', () => U.call('ingest', { orgId, clientEventId: coldEvent.clientEventId }));
await U.call('switchDemoRole', { orgId, role: 'SHIFT_LEAD' });
await coldCall('createHandover', () => U.call('createHandover', { orgId, siteId: SITE, assetIds: ['DOOR-04'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: newId('cold') }));
await U.call('switchDemoRole', { orgId, role: 'TECHNICIAN' });

// --- warm series ---------------------------------------------------------------------
await rawFetch('/api/health'); // make sure this instance is up
const health = [];
for (let i = 0; i < 20; i++) health.push((await rawFetch('/api/health')).ms);

const ingestFresh = [];
const ingestReplay = [];
const ids = [];
for (let i = 0; i < 10; i++) {
  const env = envelope(U, { assetId: 'GEN-01', originalText: `Latency probe ${i}`, observedAt: '2026-11-22T14:50:00+01:00', observedAtAuthority: 'USER_ENTERED' });
  await stage(U, orgId, env);
  const r = await U.call('ingest', { orgId, clientEventId: env.clientEventId });
  if (r.result?.status !== 'PROCESSED') throw new Error(`ingest failed ${JSON.stringify(r.body)}`);
  ingestFresh.push(r.ms);
  ids.push(env.clientEventId);
}
for (const id of ids) ingestReplay.push((await U.call('ingest', { orgId, clientEventId: id })).ms);

await U.call('switchDemoRole', { orgId, role: 'SHIFT_LEAD' });
const hoFresh = [];
const hoReplay = [];
const keys = [];
for (let i = 0; i < 10; i++) {
  const key = newId('lat');
  const r = await U.call('createHandover', { orgId, siteId: SITE, assetIds: ['DOOR-04'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: key });
  if (r.status !== 200) throw new Error(`createHandover failed ${JSON.stringify(r.body)}`);
  hoFresh.push(r.ms);
  keys.push(key);
}
for (const key of keys) hoReplay.push((await U.call('createHandover', { orgId, siteId: SITE, assetIds: ['DOOR-04'], outgoingShiftId: 'shift_A', incomingShiftId: 'shift_B', idempotencyKey: key })).ms);

const latency = {
  coldMs: COLD ? cold : null,
  health: stats(health),
  ingest: { all: stats([...ingestFresh, ...ingestReplay]), fresh: stats(ingestFresh), replay: stats(ingestReplay) },
  createHandover: { all: stats([...hoFresh, ...hoReplay]), fresh: stats(hoFresh), replay: stats(hoReplay) },
};
console.log(JSON.stringify(latency, null, 1));
check(['§18.3'], 'latency measured for health, ingest and createHandover (20 calls each)', health.length === 20 && ingestFresh.length + ingestReplay.length === 20 && hoFresh.length + hoReplay.length === 20, latency);

const reset = await U.call('requestDemoReset', { sessionId: s.sessionId, scenario: 'BASELINE' });
check(['§13.5'], 'latency org reset to BASELINE', reset.status === 200, reset.body);
await writeReport('latency', {
  createdOrgs: [orgId],
  finalState: { [orgId]: 'BASELINE (reset)' },
  client: `${process.platform} ${process.version}; measured client-side wall time over the public internet`,
  latency,
  coldDetail: COLD ? coldRaw : null,
});
await shutdown();
