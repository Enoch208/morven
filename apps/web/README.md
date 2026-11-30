# MORVEN Web client (`apps/web`)

Static, client-rendered Next.js app (App Router, `output: 'export'`) for the MORVEN backend at
`https://morven-api.vercel.app`. Live: **https://morven-web.vercel.app** (Vercel project `morven-web`,
Hobby). Visual system: `docs/design-system/`. Backend contract: `docs/BACKEND.md`.

```bash
pnpm install                  # from the repo root
pnpm web:dev                  # http://localhost:3000
pnpm web:build                # static export in apps/web/out
pnpm web:e2e                  # Playwright: D-01..D-11 + offline, against the LIVE backend
E2E_BASE_URL=https://morven-web.vercel.app pnpm web:e2e   # same, against the deployment
pnpm --filter @morven/web run deploy                      # build, package, npx vercel deploy --prebuilt --prod (`run` is required: `deploy` alone is a built-in pnpm command)
```

- Built with webpack (`next build --webpack`): the shared packages use `./x.js` imports of `.ts`
  sources, which needs `resolve.extensionAlias`.
- Routes with runtime IDs use query strings (`/checks/?asset=&run=`, `/handovers/?id=`) because a
  static export can't pre-render them. `/assets/[assetId]` is pre-rendered for the three demo assets.
- Config is public and has defaults in `src/lib/config.ts`. Optional overrides:
  `NEXT_PUBLIC_MORVEN_API`, `NEXT_PUBLIC_FIREBASE_*`, and `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` (App Check is
  initialized only when this is set).
- Each E2E run signs in a fresh anonymous user (its own `demo_ds_*` org) and resets it at the end.
- Hybrid AI: local extraction is `ONLY_ON_DEVICE` and needs a desktop Chrome with the built-in model;
  cloud reconciliation is `ONLY_IN_CLOUD` after per-request consent and needs Firebase AI Logic enabled.
  Provenance labels come only from the SDK's `inferenceSource`.
- Playwright on WSL without root: Chromium needs `libnspr4`, `libnss3` and `libasound2`; extract them
  with `apt-get download` + `dpkg-deb -x` and point `LD_LIBRARY_PATH` at them.
