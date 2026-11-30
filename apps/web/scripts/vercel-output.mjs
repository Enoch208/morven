// Package the static export (out/) as Vercel Build Output v3 for `vercel deploy --prebuilt`.
// The web app depends on workspace packages outside apps/web, so it is built locally.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const out = `${root}.vercel/output`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/static`, { recursive: true });
cpSync(`${root}out`, `${out}/static`, { recursive: true });
writeFileSync(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: '/sw.js', headers: { 'cache-control': 'no-cache', 'service-worker-allowed': '/' }, continue: true },
    { src: '/_next/static/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/(.*)', headers: { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY' }, continue: true },
    { handle: 'filesystem' },
    { src: '/(.*)', status: 404, dest: '/404.html' },
  ],
}, null, 2));
console.log('wrote', out);
