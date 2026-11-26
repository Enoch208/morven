// Bundle Cloud Functions into functions/deploy/ with a clean package.json.
// Workspace packages (@morven/*) and zod are inlined, so Cloud Build never sees
// `workspace:` dependencies. firebase-admin / firebase-functions stay external.
import { build } from 'esbuild';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';

const here = new URL('.', import.meta.url);
const out = new URL('./deploy/', here);
const pkg = JSON.parse(await readFile(new URL('./package.json', here), 'utf8'));
const external = ['firebase-admin', 'firebase-functions'];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: [new URL('./src/index.ts', here).pathname],
  outfile: new URL('./index.js', out).pathname,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: external.flatMap((d) => [d, `${d}/*`]),
  logLevel: 'info',
});
await writeFile(
  new URL('./package.json', out),
  JSON.stringify(
    {
      name: 'morven-functions',
      private: true,
      type: 'module',
      main: 'index.js',
      engines: { node: '22' },
      dependencies: Object.fromEntries(external.map((d) => [d, pkg.dependencies[d]])),
    },
    null,
    2,
  ) + '\n',
);

// Let the Functions emulator find the SDK (it looks in <source>/node_modules/.bin).
// `firebase deploy` ignores node_modules by default, so this link is never uploaded;
// Cloud Build installs the dependencies listed above instead.
await symlink('../node_modules', new URL('./node_modules', out), 'dir');
