# MORVEN

**Evidence-backed shift handover for maintenance teams.** When a technician writes "fixed", MORVEN
checks that claim against the inspections and tests on record, shows what doesn't add up, and makes
the next shift take named responsibility for any open work.

- **Live app:** https://morven-web.vercel.app (synthetic demo, no sign-up)
- **Demo video:** _link coming_
- **API health:** https://morven-api.vercel.app/api/health
- **Docs:** [Start here](docs/START_HERE.md) · [Backend](docs/BACKEND.md) · [Deploy](docs/DEPLOY.md) · [Test matrix](docs/TEST_MATRIX.md) · [Threat model](docs/THREAT_MODEL.md) · [PRD](docs/MORVEN_PRD.md) · [TRD](docs/MORVEN_TRD.md)

Built for the Google / Devpost **#BuildHybridAI 2026** hackathon. The repository was started on
22 Nov 2026 for this entry.

> **Safety boundary:** MORVEN supports documentary review. It does not certify physical equipment
> safety or replace required inspections. All demo data is synthetic.

## The problem

At 16:12 a technician logs: *"FACP-02 Zone 3 fault cleared, detectors operational, ready for
handover."* At 16:18 an inspection records that the Zone 3 bypass is still enabled and no
restoration test has been run. In a notes app or an AI summary, the first message reads as "done",
and the incoming shift inherits a fire alarm panel with a zone still bypassed. Handover
communication failures are a known maintenance risk ([PRD §1.3](docs/MORVEN_PRD.md)). MORVEN keeps
track of what was claimed, what was observed, what is still unknown and who has to act next.

## How it works

```mermaid
flowchart LR
  A["Capture<br/>note · inspection · test · photo"] -->|"offline outbox<br/>stable event ID"| B["Evidence ledger<br/>append-only"]
  B --> C{"Handover Check<br/>deterministic policy"}
  C -->|"FAIL / UNKNOWN<br/>with cited sources"| D["Transfer with open actions<br/>named owner acknowledges"]
  C -->|PASS| E["Human verification<br/>by a shift lead"]
  E --> F["Verified closure<br/>by a supervisor"]
```

1. **Evidence ledger.** Every note, inspection, test and photo becomes an append-only canonical
   event (`evt_{clientEventId}`, with a `recordHash`). Corrections supersede earlier records and
   never delete them. Each event keeps **when it happened** (`observedAt`, in the user's offset)
   separate from **when the server received it** (`recordedAt`).
2. **Handover Checks** ([`packages/policy`](packages/policy/src/engine.ts)). A pure, deterministic
   engine evaluates each asset against a versioned policy. `FIRE_PANEL_RESTORE` v1 needs an
   inspection recording bypass OFF and a functional test recording PASS, both after the repair
   claim, both from qualified roles, plus no unresolved fault report. Precedence is
   **FAIL > UNKNOWN > PASS**. Upload time is never used as event time: an old photo uploaded late is
   history, not new evidence, and an untrusted timestamp makes the result UNKNOWN. A free-text "done"
   can never satisfy a requirement. Every result cites its source events.
3. **Human-owned handover.** Software never marks equipment verified. A shift lead records a
   documentary verification that cites the current check run. A supervisor then finalizes in one of
   two ways: **verified closure**, allowed only when every asset is verified against its current
   check, or **transfer with open actions**, where every outstanding asset has a named owner who has
   acknowledged it and the asset stays unverified. A later failing record reopens the asset, and the
   old verification is kept and marked superseded.

## Hybrid AI, honestly

AI suggests and explains. The rules decide, and people sign. All model calls go through
**Firebase AI Logic** in [`apps/web/src/lib/ai.ts`](apps/web/src/lib/ai.ts).

| Path | Mode | What it does |
|---|---|---|
| Local extraction | `InferenceMode.ONLY_ON_DEVICE` (Chrome's built-in model) | Suggests candidate claims as exact quotes from the note. MORVEN computes the offsets itself, and a person must confirm each claim. Never falls back to cloud. |
| Cloud reconciliation | `InferenceMode.ONLY_IN_CLOUD` (`gemini-3.5-flash-lite`, Gemini Developer API) | Runs only after a consent dialog that lists the exact selected records. Returns a narrative and candidate discrepancies; cited IDs outside the selected set are stripped. |
| No AI | `HUMAN_ENTRY` | Select text in a note to make a claim by hand. The whole workflow works without a model. |

- **Provenance comes only from the SDK.** `ON_DEVICE` / `IN_CLOUD` labels are mapped from
  `response.inferenceSource`, never from `navigator.onLine` or which button was pressed. Without a
  result the label reads NOT RUN or UNAVAILABLE.
- **AI can't change a check.** Unconfirmed model claims are stored but ignored by the engine.
  Claims can only *raise* requirements; only structured human records satisfy them. The E2E test
  asserts FACP-02 is still "Needs review" after cloud reconciliation.
- **Every inference is audited on the device**: requested mode, actual source, SDK version, prompt
  version and consent scope, all shown on the Diagnostics screen.

**Current status (30 Nov 2026, per [DEPLOY.md](docs/DEPLOY.md)):**

- **On-device:** implemented, but a real `ON_DEVICE` result needs a desktop Chrome with the
  built-in model prepared. The repo doesn't record one yet. Other browsers show the real
  capability state instead.
- **Cloud:** Firebase AI Logic is enabled on `morven-7e7aa` and enforces App Check, and the web
  client sends reCAPTCHA Enterprise App Check tokens. A real, consented `IN_CLOUD` reconciliation
  ran on the live deployment on 30 Nov 2026 and is shown in the demo video; the Handover Check
  stayed at *Needs review*, because model output never changes a check. The automated E2E still
  accepts either `IN_CLOUD` or an honest "did not run", since a headless run may not get an App
  Check token.
- **App Check:** the client sends tokens, and Firebase AI Logic enforces them. The MORVEN API and
  Firestore don't enforce App Check yet (`MORVEN_ENFORCE_APP_CHECK=false`).

## Try it in 2 minutes

1. Open **https://morven-web.vercel.app** and press **Try the guided demo**. You are signed in
   anonymously and get your own isolated synthetic organisation (`demo_ds_*`), seeded with the
   FACP-02 discrepancy. Nothing you do touches anyone else's data.
2. A guide dock walks you through seven steps and ticks each one off from your own data. Each step
   names a role (Technician, Shift lead or Supervisor) and offers a one-click **Switch to …** button
   when you're in another role. Demo times are on 22 Nov 2026 (WAT, +01:00).

| Guide step | Role | What happens | TRD step |
|---|---|---|---|
| 1 | Technician | Open FACP-02. The 16:12 "fault cleared" claim and the 16:18 inspection (bypass still ON) are already on record. The conflict panel links both, and the check is FAIL. | D-01, D-03, D-04 |
| 2 | Shift lead | Start a handover, assign FACP-02 to yourself and accept responsibility. This is recorded as open work accepted, not as fixed. | D-06 |
| 3 | Technician | Submit the pre-filled 16:30 inspection: bypass OFF. | D-08 |
| 4 | Technician | Submit the pre-filled 16:35 functional test: PASS. FACP-02 becomes eligible for human verification. | D-08 |
| 5 | Shift lead | Record a documentary verification that cites the OFF and PASS records. | D-09 |
| 6 | Supervisor | Finalize the handover as **Close verified**. | D-10 |
| 7 | Technician | Submit a 16:40 failed test. FACP-02 reopens, and the earlier verification stays on record, marked superseded. | D-11 |

These steps are outside the guide:

- **D-02, on-device AI:** go to Capture, then *Suggest claims on this device*. It shows the
  browser's real model capability and extracts only on a prepared desktop Chrome.
- **D-05, cloud with consent:** on FACP-02, select records, choose *Review what will be sent*, then
  *Send with my consent*. The label shows the source the SDK reported, and the check doesn't change.
- **D-07, offline:** in DevTools, set the network to offline and capture a note. It stays in the
  on-device outbox as local-only, survives a reload, and syncs exactly once when you reconnect.
- **Diagnostics:** model capability, last inference (requested vs actual source), App Check status
  and consent records.

**Reset:** on the home page, go to *Your session* and press **Reset demo** (FACP-02 discrepancy or
baseline). It reseeds only your own organisation, up to 20 times a day.

## Run locally

Requirements: Node ≥ 22, pnpm 12 (`pnpm@12.21.0`), and **Java 21** for the Firebase Emulator Suite
suites (`firebase-tools` is a dev dependency).

```bash
pnpm install

# Backend gates (no emulator)
pnpm typecheck            # TypeScript across packages, functions, tests and scripts
pnpm test:unit            # unit, contract and benchmark tests
pnpm eval:rules           # rule engine on the 50 frozen cases → tests/benchmark/reports/rules-latest.json
pnpm check                # all three above
pnpm build:vercel         # HTTP API as Vercel Build Output in .vercel/output/
pnpm build                # Cloud Functions bundle (Blaze host; not deployed)

# Emulator suites (Java 21)
pnpm test:rules           # Firestore security rules denial matrix
pnpm test:integration     # staging → ledger → projection → handover, D-01…D-11, HTTP API, trigger
pnpm emulators            # build, then start the Auth/Functions/Firestore emulators

# Web client (apps/web)
pnpm web:dev                          # http://localhost:3000
pnpm web:build                        # static export in apps/web/out
pnpm --filter @morven/web typecheck
pnpm web:build && pnpm web:e2e        # Playwright: serves apps/web/out on :4322
```

The web client's public config defaults to the live API and Firebase project
(`apps/web/src/lib/config.ts`). Override it with `NEXT_PUBLIC_MORVEN_API`, `NEXT_PUBLIC_FIREBASE_*`
or `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` in `apps/web/.env.local`. The E2E suite talks to the **live
backend**: each run signs in a fresh anonymous user and resets its own demo org at the end. Use
`E2E_BASE_URL=https://morven-web.vercel.app pnpm web:e2e` to test the deployment. Deployment steps
are in [docs/DEPLOY.md](docs/DEPLOY.md).

## Architecture and repo map

```text
Browser: apps/web, static Next.js export on Vercel (morven-web)
 ├─ IndexedDB outbox (Dexie): drafts, consent records, inference audit
 ├─ Firebase AI Logic ── ONLY_ON_DEVICE → Chrome built-in model
 │                    └─ ONLY_IN_CLOUD (per-request consent) → Gemini Developer API
 ├─ Firebase Auth (anonymous) + App Check (reCAPTCHA Enterprise)
 ├─ Firestore under rules: read own org; create staging envelopes and photo docs only
 └─ Firebase callable protocol → POST /api/<command> on Vercel (morven-api, Node 22)
       functions/src: ingestion, projector, commands, demo seeding → Firestore (Admin SDK)
       daily cron → /api/sweep repairs anything a lost ingest call left staged
```

**Why Vercel on the Spark plan:** the TRD specified Cloud Functions and Cloud Storage, which need the
paid Blaze plan, and this project has no budget. So Firebase `morven-7e7aa` runs on the free Spark
plan, and the command layer is served from Vercel's free tier. Only the hosting wrapper changed. The
services, validation and invariants are the same code, and `functions/src/index.ts` still exports
them as Cloud Functions for Blaze. Ingestion is a client call to `POST /api/ingest` instead of a
trigger, and photos are compressed in the browser and stored as Firestore documents (≤ 900 KiB;
≤ 200 KiB in demo orgs). Details: [Hosting on the Spark plan](docs/BACKEND.md#hosting-on-the-spark-plan).

```text
apps/web            static Next.js client (App Router, output: export) + Playwright E2E
functions/src       services + hosts: http/ (Vercel, deployed) and index.ts (Cloud Functions, Blaze)
packages/domain     enums, Zod contracts, canonical types, span and hash helpers
packages/policy     deterministic Handover Check engine, demo policies, projection, finalize guard
packages/eval       synthetic-50-v2 corpus and benchmark runner
packages/fixtures   synthetic North Quay site, assets, members and event builders
firebase/           firestore.rules, firestore.indexes.json
tests/              unit · rules · integration · benchmark · live (deployed API, demo orgs only)
scripts/            seed-demo.mts, smoke-api.mjs
docs/               PRD, TRD, backend, deploy, test matrix, threat model, design system
```

## Quality evidence

- **CI** ([`backend-ci.yml`](.github/workflows/backend-ci.yml)) runs on every PR and every push to
  `main`, in two jobs. The first runs typecheck, unit tests, the rule benchmark, both bundles and a
  LICENSE check. The second runs the security rules and integration suites in the Firebase Emulator
  Suite (Java 21) and smoke-tests the built Vercel bundle against the emulators. CI covers the
  backend; the web client's E2E runs separately.
- **Test report** ([BACKEND.md](docs/BACKEND.md#test-report), 28 Nov 2026): unit 79/79; rules
  17/17 (upload-quota cases were added later and run in CI); integration 40/40 Firestore suites plus
  2/2 Functions trigger tests; API smoke 6/6 against production. The live suites in
  [`tests/live/reports`](tests/live/reports), re-run on 30 Nov after the upload quota, report 0
  failures: canonical scenario 48/48, ingestion contract 43 passed with 3 skipped, rules 9/9 (authz
  22 passed with 1 skipped, and latency 2/2, are from 28 Nov).
- **Web E2E** ([`apps/web/e2e`](apps/web/e2e)): the canonical scenario D-01…D-11 with the offline
  path, the seven-step guided demo, and an axe WCAG 2.1 A/AA scan of every route that fails on any
  serious or critical violation, plus a no-sideways-scroll check at phone width.
- **Benchmark** ([`rules-latest.json`](tests/benchmark/reports/rules-latest.json)): 50 synthetic,
  hand-labelled cases in five categories (12/10/10/10/8). The rule engine matches all 50 exactly on
  outcome, requirements and citations. Blocking recall is 34/34, normal-case false positives 0/14,
  false passes 0 and invalid citations 0. **Caveat:** the same team wrote the labels and the engine,
  from the demo policy text. 50 synthetic cases don't validate real-world safety, and AI extraction
  isn't measured (`RULES_ONLY`).
- **Security rules** ([`firestore.rules`](firebase/firestore.rules)): tenant isolation under
  `orgs/{orgId}` with active membership. Clients can only create staging envelopes, photo documents
  and their own upload counter; envelopes and photos are immutable. The ledger, check runs, projections, handovers and decisions are
  server-only and append-only. Roles come from server membership, never from the payload. Upload
  quota: each photo must be written together with a +1 on the uploader's own counter, capped at 12
  photos of ≤ 200 KiB per member in demo orgs (50 of ≤ 900 KiB elsewhere). Ingestion checks the
  images' magic bytes.
- **Threat model** ([THREAT_MODEL.md](docs/THREAT_MODEL.md)): 22 threats, each with the mitigation
  as built and the residual risk, from prompt injection to quota exhaustion on the free plan.

## Judging criteria

| Criterion | Where to look |
|---|---|
| Technological implementation | Firebase AI Logic with `ONLY_ON_DEVICE` / `ONLY_IN_CLOUD` and SDK-only provenance ([`ai.ts`](apps/web/src/lib/ai.ts)); deterministic engine ([`packages/policy`](packages/policy/src)) at 50/50 on the benchmark; idempotent offline outbox to ledger; emulator rule and integration tests in CI; live API suites. |
| Design | A guided seven-step demo that checks off progress from your own data; a conflict panel that cites both sources; separate states for needs review, claimed, eligible and recorded as verified; [design system](docs/design-system/); axe and phone-width E2E. |
| Potential impact | Facilities-maintenance handover, where communication failures are a recognised risk ([PRD §1.3](docs/MORVEN_PRD.md)). MORVEN stops a "fixed" note from quietly becoming "verified". It works offline and without AI, and its limits are stated. |
| Quality of idea | It tracks state rather than summarising: what is claimed, what is observed, what is unknown, and who acts next. It separates event time from upload time. AI suggests, the rules decide, and people sign. |

## Known limitations

- No real `ON_DEVICE` result has been captured yet: it needs a desktop Chrome with the built-in
  model prepared (see the status above). The demo video shows the honest "unavailable" state.
- App Check isn't enforced on the MORVEN API or Firestore yet. Until it is, a scripted visitor is
  limited only by the daily demo-session cap and Firestore quotas.
- The demo allows **50 new demo sessions a day across all visitors** to protect the free plan. If
  the cap is reached, the app says so.
- Spark-plan trade-offs: an event can sit staged until the client (or the daily sweep) calls
  ingest, and photos are capped at 900 KiB (200 KiB and 12 per member in demo orgs, enforced by the
  Firestore rules).
- The benchmark is synthetic, labelled by the team, and covers the rules only. The demo policies
  are illustrative, not safety codes, and there has been no real-world facility validation.
- Web client only; there's no Android app. Operational metrics, a kill switch and admin commands
  are not built ([open issues](docs/BACKEND.md#open-issues)).

## Team

**Enoch** ([Enoch208](https://github.com/Enoch208)) · **Johnny** ([Cage4D](https://github.com/Cage4D)) · **Peter**

## License and safety

[MIT](LICENSE). MORVEN supports documentary review. It does not certify physical equipment safety
or replace required inspections. Every organisation, asset, person and record in the demo is
synthetic.
