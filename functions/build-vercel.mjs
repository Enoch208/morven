// Build the Spark-plan HTTP API as Vercel Build Output (v3) in .vercel/output/.
// One Node function serves every /api/<name> route (Hobby plans cap function count).
// Workspace packages and zod are bundled; firebase-admin is installed next to the
// bundle from the version pinned in functions/package.json.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const out = new URL('.vercel/output/', root);
const fn = new URL('functions/api.func/', out);
const pkg = JSON.parse(await readFile(new URL('functions/package.json', root), 'utf8'));
const external = ['firebase-admin'];

await rm(out, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await build({
  entryPoints: [new URL('functions/src/http/vercel.ts', root).pathname],
  outfile: new URL('index.mjs', fn).pathname,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  external: external.flatMap((d) => [d, `${d}/*`]),
  logLevel: 'info',
});
const json = (o) => JSON.stringify(o, null, 2) + '\n';
await writeFile(
  new URL('package.json', fn),
  json({
    private: true,
    type: 'module',
    dependencies: Object.fromEntries(external.map((d) => [d, pkg.dependencies[d]])),
    // jwks-rsa 4 (via firebase-admin) require()s jose, which is ESM-only from v6. Vercel's
    // Node launcher rejects require(esm) on every runtime, so pin jose 4 (dual CJS/ESM,
    // same importJWK/exportSPKI API that jwks-rsa uses).
    overrides: { jose: '4.15.9' },
  }),
);
execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock', '--loglevel=error'], {
  cwd: fn,
  stdio: 'inherit',
});
await writeFile(
  new URL('.vc-config.json', fn),
  json({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 }),
);
await writeFile(
  new URL('config.json', out),
  json({
    version: 3,
    routes: [{ src: '^/api/([A-Za-z][A-Za-z0-9]*)/?$', dest: '/api?__route=$1' }],
    // Hobby crons run at most once a day; clients call /api/ingest themselves, so this
    // only repairs work a lost call left behind. Vercel sends `Bearer $CRON_SECRET`.
    crons: [{ path: '/api/sweep', schedule: '0 4 * * *' }],
  }),
);
console.log('Vercel build output written to .vercel/output');
