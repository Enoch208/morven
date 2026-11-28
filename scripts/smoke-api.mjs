// Smoke-test a running MORVEN HTTP API (local `vercel dev`/emulator or a deployment).
//   node scripts/smoke-api.mjs <baseUrl> [webApiKey]
// Signs in anonymously (Auth emulator when FIREBASE_AUTH_EMULATOR_HOST is set), then
// checks health, auth rejection, a demo session and membership-gated ingestion.
// Needs App Check enforcement off (MORVEN_ENFORCE_APP_CHECK=false) on the target.
const [base, apiKey = 'demo-key'] = process.argv.slice(2);
if (!base) throw new Error('usage: node scripts/smoke-api.mjs <baseUrl> [webApiKey]');

const emu = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const authUrl = `${emu ? `http://${emu}/` : 'https://'}identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`;

async function call(name, data, token) {
  const res = await fetch(`${base}/api/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ data }),
  });
  return { status: res.status, body: await res.json() };
}

function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) process.exitCode = 1;
}

const health = await fetch(`${base}/api/health`).then((r) => r.json());
check('health', health?.result?.ok === true, health);

const anon = await call('startDemoSession', { role: 'TECHNICIAN' });
check('rejects missing ID token', anon.status === 401, anon);

const signUp = await fetch(authUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) }).then((r) => r.json());
check('anonymous sign-in', typeof signUp.idToken === 'string', signUp);
const token = signUp.idToken;

const session = await call('startDemoSession', { role: 'TECHNICIAN' }, token);
check('startDemoSession', session.status === 200 && typeof session.body.result?.orgId === 'string', session);
const orgId = session.body.result?.orgId;

const ingest = await call('ingest', { orgId, clientEventId: 'smoke_missing_0001' }, token);
check('ingest (member, nothing staged)', ingest.status === 200 && ingest.body.result?.status === 'REJECTED', ingest);

const sweep = await call('sweep', { orgId }, token);
check('sweep denied to technicians', sweep.status === 403, sweep);
