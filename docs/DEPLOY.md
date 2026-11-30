# Deploying MORVEN

A checklist for redeploying both halves from this repo, on the current accounts or your own.
MORVEN has three pieces:

| Piece | What it is | Current deployment |
|---|---|---|
| Firebase project | Auth, Firestore (rules + indexes), AI Logic, App Check | `morven-7e7aa` (Spark) |
| API | `functions/` built as Vercel Build Output; every command is `POST /api/<name>` | Vercel `morven-api`, `https://morven-api.vercel.app`, region `iad1` |
| Web client | `apps/web`, a static Next.js export | Vercel `morven-web`, `https://morven-web.vercel.app` |

Nothing here needs a paid plan. Never commit or paste a service-account key, `CRON_SECRET` or a
reCAPTCHA **secret** key.

## 1. Firebase

1. **Rules and indexes:** `npx firebase-tools deploy --only firestore --project <project-id>`.
   The rules include the **photo upload quota** (merged in #2): every evidence file must be
   written in one batch with the uploader's counter `orgs/{orgId}/uploadQuota/{uid}` =
   `{count: previous + 1, lastFile}`. Demo orgs allow 12 photos of ≤ 200 KiB per member; other
   orgs 50 of ≤ 900 KiB. **Deploy rules and the web client together** whenever this upload
   contract changes: old clients' uploads are denied by new rules, and new clients need the new
   rules. On 30 Nov 2026 the rules and the web client went out about a minute apart.
2. **Auth:** Anonymous and Email/Password are enabled. Apply them with `firebase deploy --only auth`;
   they're declared in `firebase.json`.
3. **Firebase AI Logic** (console: Build → AI Logic → Gemini Developer API). It is **on** for
   `morven-7e7aa` and **enforces App Check**: requests without a valid App Check token get
   `401 Firebase App Check token is invalid`. The web client sends tokens (step 4). On-device
   extraction doesn't use the API.
4. **App Check** is set up on `morven-7e7aa` as of 29 Nov 2026. For a new project or domain:
   1. Create a reCAPTCHA key with **score-based** integration (shown as **Fraud Defense**, i.e.
      reCAPTCHA Enterprise), and list every domain that serves the web app. The key must live in
      the **same Google Cloud project** as Firebase. A key made on the classic reCAPTCHA admin page
      is placed there and shows "View in Cloud Console".
   2. In the Firebase console, go to **App Check → Apps → morven-web → Register → Fraud Defense**
      and enter the **site key**. Not the secret key: the secret is only for the classic
      "reCAPTCHA v3" provider, which this app does not use. If the wrong value is saved, every
      token exchange fails with `403 App attestation failed`, or `400 App not registered` if the
      providers don't match.
   3. The web client uses `ReCaptchaEnterpriseProvider` with that site key (default in
      `apps/web/src/lib/config.ts`; override with `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`).
   4. Check it in a real browser: **Diagnostics → App Check** should read
      "reCAPTCHA Enterprise · Token issued". Headless and automated browsers are scored as bots
      and are refused (`403`); that's expected. After a failure, the SDK throttles token requests
      in that tab, so open a fresh tab to retest.
   5. Enforcement is currently **on for Firebase AI Logic only**. Leave **Cloud Firestore**
      unenforced: the live test scripts in `tests/live/` don't send App Check tokens.

## 2. API (Vercel)

| Variable | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | Service-account key JSON (raw or base64). **Sensitive**: set it in the dashboard only. |
| `CRON_SECRET` | Random string, 16+ characters. **Sensitive**. |
| `MORVEN_ALLOWED_ORIGINS` | Comma-separated web origins. Current value: `https://morven-web.vercel.app,http://localhost:3000,http://localhost:4322`. **Add any new web domain here**, or browsers on it will be blocked. |
| `MORVEN_ENFORCE_APP_CHECK` | `false` until the web app sends App Check tokens. Then remove it (enforcement is the default). Once it's removed, the `tests/live/` scripts and `scripts/smoke-api.mjs` are rejected unless they use an App Check debug token. |

Deploy from the repo root (the project link is in `.vercel/`):

```bash
node functions/build-vercel.mjs && npx vercel deploy --prebuilt --prod --yes
```

Don't run `vercel pull`, because it writes production variables into `.vercel/.env.*`. The build
doesn't need it. Vercel's daily cron calls `/api/sweep`. Demo caps (code defaults, overridable):
`MORVEN_DEMO_SESSIONS_PER_DAY` = 50 new demo sessions a day across all visitors, and
`MORVEN_DEMO_RESETS_PER_DAY` = 20 resets per session. Each E2E run and most live suites start
one or two demo sessions, so a full test pass uses roughly 8 of the 50.

## 3. Web client (Vercel)

All configuration is public and has working defaults in `apps/web/src/lib/config.ts`. The app is
built **locally** and uploaded prebuilt, so `NEXT_PUBLIC_*` values must be present **when you build**.
Setting them in the Vercel dashboard has no effect on a prebuilt deploy.

| Variable | When to set it |
|---|---|
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | Only for a different reCAPTCHA key (the default is the morven-7e7aa Fraud Defense site key). Without a key App Check isn't initialised and cloud AI gets 401. |
| `NEXT_PUBLIC_MORVEN_API` | Only if the API moves (default `https://morven-api.vercel.app`). |
| `NEXT_PUBLIC_FIREBASE_*` | Only for a different Firebase project (defaults are `morven-7e7aa`). |

Put them in `apps/web/.env.local` (git-ignored), then:

```bash
pnpm --filter @morven/web run deploy   # next build → scripts/vercel-output.mjs → npx vercel deploy --prebuilt --prod
```

## 4. Moving to a new domain or project

- Add the new web origin to `MORVEN_ALLOWED_ORIGINS` on the API and redeploy the API.
- Add the domain to the reCAPTCHA v3 key.
- For a different Firebase project, update the `NEXT_PUBLIC_FIREBASE_*` values, deploy rules and
  indexes, enable AI Logic and App Check there, and set `FIREBASE_SERVICE_ACCOUNT` on the API to a
  key from that project.

## 5. Verify a deployment

```bash
curl -s https://<api>/api/health                     # {"result":{"ok":true}}
curl -s -o /dev/null -D - -X OPTIONS https://<api>/api/ingest \
  -H "Origin: https://<web>" -H "Access-Control-Request-Method: POST" | grep -i allow-origin
node tests/live/canonical-scenario.mjs               # live API + rules, resets its own demo org
node tests/live/ingestion-contract.mjs               # ingestion contract, counted uploads, 12-photo cap
E2E_BASE_URL=https://<web> pnpm web:e2e              # guided demo, D-01…D-11 + offline, axe + phone layout
pnpm typecheck && pnpm test:unit && pnpm eval:rules  # backend gates
```

The emulator suites (`pnpm test:rules`, `pnpm test:integration`) need Java 21.

## 6. Known gaps (30 Nov 2026)

- **The API doesn't enforce App Check yet** (`MORVEN_ENFORCE_APP_CHECK=false`). The web app sends tokens, but enforcing would lock out any visitor whose browser can't obtain one, and the automated tests would need an App Check debug token.
- **`tests/live/authz.mjs`'s expired-token check** needs a token saved an hour earlier
  (`MORVEN_TOKEN_FILE`); otherwise it is skipped.
- **No real `ON_DEVICE` result yet:** a real on-device result needs a desktop Chrome with the
  built-in model prepared.
- **The GitHub repo is private.** The contest checklist asks for a public repo with an open-source
  licence.
