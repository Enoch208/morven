# MORVEN backend

Reference for the Firebase backend: data layout, commands, ingestion contract and the
decisions taken where the PRD/TRD left room for interpretation. The source of truth for
*why* is [MORVEN_TRD.md](MORVEN_TRD.md); this file documents *what was built*.

> **Safety boundary:** MORVEN supports documentary review. It does not certify physical
> equipment safety or replace required human inspections.

## Layout

```text
packages/domain     shared enums, Zod contracts, canonical types, span + hash helpers
packages/policy     pure Handover Check engine, demo policies, projection, finalize guard
packages/fixtures   synthetic North Quay site, assets, members and event builders
packages/eval       synthetic-50-v1 corpus and the rule-engine benchmark runner
functions/src       services (ingestion, projector, commands, demo seeding) + two hosts:
                    http/ (Vercel, Spark plan; deployed) and index.ts (Cloud Functions, Blaze)
firebase/           firestore.rules, firestore.indexes.json
tests/unit          engine, finalize guard, ingestion contract tests (no emulator)
tests/rules         Firestore rule denial matrix, incl. attachment docs (emulator)
tests/integration   staging → ledger → projection → handover flow, D-01..D-11; HTTP API (emulator)
tests/benchmark     cases.jsonl (frozen labels), benchmark test, measured reports
scripts/seed-demo.mts seeds the shared `demo_morven_01` synthetic tenant
scripts/smoke-api.mjs smoke-tests a running HTTP API (emulators or a deployment)
```

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install the workspace (Node ≥ 22, pnpm 12) |
| `pnpm typecheck` | TypeScript across packages, functions, tests |
| `pnpm test:unit` | Unit + contract + benchmark tests (no emulator) |
| `pnpm test:rules` | Security rules denial matrix in the Emulator Suite (needs Java 21) |
| `pnpm test:integration` | End-to-end backend flow in the Emulator Suite (needs Java 21) |
| `pnpm eval:rules` | Run the rule engine on the frozen 50 cases; writes `tests/benchmark/reports/rules-latest.json` |
| `pnpm build:vercel` | Build the HTTP API as Vercel Build Output in `.vercel/output/` |
| `pnpm build` | Bundle the Cloud Functions host into `functions/deploy/` (Blaze only) |
| `pnpm emulators` | Build and start Auth/Functions/Firestore emulators |
| `pnpm seed:demo` | Seed `demo_morven_01` (set `FIRESTORE_EMULATOR_HOST` for the emulator) |

Deploy (Spark plan): `firebase deploy --only firestore --project <id>` for rules and indexes, and
the HTTP API on Vercel (see [Hosting on the Spark plan](#hosting-on-the-spark-plan)). App Check is
enforced unless `MORVEN_ENFORCE_APP_CHECK=false`.

## Data model (Firestore)

All paths are tenant-scoped; clients can only read their org and create staging envelopes.

| Path | Writer | Notes |
|---|---|---|
| `orgs/{orgId}` | server | `synthetic`, `demo`, `cloudAiPolicy: PER_ACTION_CONSENT`, banner, shifts |
| `orgs/{orgId}/members/{uid}` | server | `role`, `active`, `siteIds`. Roles never come from client payloads |
| `orgs/{orgId}/sites/{siteId}` | server | |
| `orgs/{orgId}/policyVersions/{policyId}_v{n}` | server | Immutable; re-validated with Zod on every read |
| `orgs/{orgId}/assets/{assetId}` | server | Identity + projection: `revision`, `evaluatedRevision`, `latestCheckRunId`, `checkOutcome`, `checkSeverity`, `currentState`, `unresolvedBlockerCount`, `humanVerification` |
| `…/assets/{assetId}/checkRuns/{rev}_{policyId}_v{n}` | server | Immutable evaluation snapshot. Superseded = any run that isn't `asset.latestCheckRunId` |
| `…/assets/{assetId}/verifications/ver_{checkRunId}` | server | Human documentary verification bound to one check run |
| `…/assets/{assetId}/reviews/{reviewId}` | server | Review decisions (clarify / challenge / dismiss / escalate) |
| `orgs/{orgId}/incomingEvents/{clientEventId}` | **client create only** | `IncomingEventV1` envelope; immutable after create |
| `orgs/{orgId}/evidence/{clientEventId}/files/{imageId}.{jpg\|png}` | **client create only** | Attachment bytes: exactly `authorUid` (= uploader), `contentType` (matches extension), `data` (Bytes, 1 B – 900 KiB); immutable |
| `orgs/{orgId}/processing/{clientEventId}` | server | `PROCESSING` / `PROCESSED` / `REJECTED` + `reasonCode`. Only `PROCESSED` means accepted |
| `orgs/{orgId}/events/evt_{clientEventId}` | server | Append-only canonical ledger with `recordHash` |
| `orgs/{orgId}/handovers/{id}` (+ `actions`, `decisions`) | server | Revisioned; every change writes an immutable decision. Derived summary (`allChecksPass`, `outstandingAssetIds`, `staleActionIds`, `openActionCount`, `lastEvaluatedAssetRevisions`) is refreshed whenever an included asset is re-evaluated |
| `orgs/{orgId}/usage/{uid}_{day}` | server | Per-member daily staging counter (not client-readable) |
| `orgs/{orgId}/demoSessions/{sessionId}` | server | Owner-only read |

Attachments (no Cloud Storage on Spark): the envelope declares the logical path
`orgs/{orgId}/evidence/{clientEventId}/{imageId}.{jpg|png}`, and the bytes live in the Firestore
document `orgs/{orgId}/evidence/{clientEventId}/files/{imageId}.{jpg|png}`. Compress each photo
to ≤ 900 KiB (Firestore's document limit is 1 MiB). Write attachments **before** the staging
envelope that declares them. Ingestion recomputes size and MD5 from the stored bytes and
accepts the declared type only when the magic bytes confirm it.

Times are ISO-8601 strings. `observedAt` keeps the user's offset (FR-024); `recordedAt` is
server receipt (UTC). The engine never substitutes `recordedAt` for an unknown `observedAt`.

## Ingestion contract (offline outbox → ledger)

1. Client generates one stable `clientEventId` (6–80 chars, `[A-Za-z0-9_-]`) before saving a draft.
2. When online: write attachment docs, then `set` `orgs/{orgId}/incomingEvents/{clientEventId}` with an
   `IncomingEventV1` (see `packages/domain/src/schemas.ts`). Retries reuse the same ID.
3. Call `POST /api/ingest {orgId, clientEventId}` (Spark plan has no trigger). It is idempotent:
   call it again on any failure or on app start for every outbox item not yet `PROCESSED`.
   A daily sweep and the lead-only `POST /api/sweep` repair anything a lost call left behind.
4. Watch `orgs/{orgId}/processing/{clientEventId}`. Show `PROCESSED` only when that doc says so.
5. Rejection reasons: `NO_MEMBERSHIP`, `BAD_SCHEMA`, `INVALID_ASSET`, `INVALID_EVIDENCE_PATH`,
   `MISSING_ATTACHMENT`, `BAD_CLAIM_SPAN`, `TOO_LARGE`, `POLICY_REJECTED`, `RATE_LIMITED`
   (500 staged submissions per member per UTC day).
6. A `clientEventId` must be collision-resistant (ULID/UUID). Replays are matched by payload
   hash; a different payload under an existing ID is rejected (`POLICY_REJECTED`).
7. `REJECTED` is final for that `clientEventId`: the staging doc cannot be updated or re-created.
   Only write the envelope after every attachment upload has finished. If a submission is
   rejected for a fixable reason (e.g. `MISSING_ATTACHMENT` after a failed upload), keep the draft,
   show the user the reason, and resubmit under a **new** `clientEventId`, re-writing its
   attachments under the new `evidence/{clientEventId}/` path (the path is bound to the ID).

Candidate claims must quote `originalText.slice(start, end)` exactly and name the selected asset.
Only `humanConfirmed: true` claims influence checks. Use `inferenceSource: 'HUMAN_ENTRY'` for
manual (no-AI) claims so the product works without a model. `structuredFields`
(`bypassStatus`, `testResult`, `procedureId`, `testedComponent`) are accepted only on
`INSPECTION_RECORD` / `FUNCTIONAL_TEST` from roles the asset's policy qualifies, and only for
keys that policy recognises. Attachment docs must have `authorUid` equal to the event author. Only a `CORRECTION` may set `supersedesEventId`, and it must name an event on the same asset.

## Callable commands

All require Firebase Auth + App Check (deployed), validate input with Zod, resolve the role
from server membership, and return typed errors with `details.code`. On the Spark deployment
each is `POST /api/<name>` speaking the callable wire protocol (see below); on Blaze the same
commands are also exported as Cloud Functions callables.

| Callable | Roles | Request (beyond `orgId`) |
|---|---|---|
| `createHandover` | SHIFT_LEAD, SUPERVISOR | `siteId, assetIds, outgoingShiftId, incomingShiftId, idempotencyKey, windowStart?, windowEnd?, participantUids?` |
| `assignAction` | SHIFT_LEAD, SUPERVISOR | `handoverId, actionId \| assetId, assigneeUid (lead/supervisor), expectedRevision` |
| `acknowledgeAction` | the assigned SHIFT_LEAD/SUPERVISOR | `handoverId, actionId, acceptResponsibility: true, note?, expectedRevision` |
| `finalizeHandover` | SUPERVISOR | `handoverId, mode: CLOSE_VERIFIED \| TRANSFER_WITH_OPEN_ACTIONS, expectedRevision, idempotencyKey, note?` |
| `recordVerification` | policy `verifierRoles` (SHIFT_LEAD, SUPERVISOR) | `assetId, expectedCheckRunId, citedEvidenceIds, confirmation: true, note?` |
| `recordReviewDecision` | SHIFT_LEAD, SUPERVISOR (CONFIRM_CORRECTION: policy verifiers, not the correction's author) | `assetId, kind, reason, eventIds, checkRunId?, idempotencyKey`. `CONFIRM_CORRECTION` takes exactly one CORRECTION event, makes it effective and re-evaluates the asset |
| `exportEvidenceBundle` | SHIFT_LEAD, SUPERVISOR | `handoverId` → redacted, labeled JSON |
| `startDemoSession` | any signed-in user (incl. anonymous) | `role, scenario: BASELINE \| FACP02_DISCREPANCY` → own isolated `demo_ds_*` org |
| `switchDemoRole` | demo session owner | `orgId, role` |
| `requestDemoReset` | demo session owner | `sessionId, scenario` |
| `ingest` | any active member | `clientEventId` → `IngestionResult` + `projection` (HTTP only; idempotent) |
| `sweep` | SHIFT_LEAD, SUPERVISOR, ADMIN | `after?` → bounded, resumable repair report (HTTP only) |

Error codes: `INSUFFICIENT_ROLE`, `CONCURRENT_UPDATE` (returns `currentRevision`),
`REQUIRED_EVIDENCE_MISSING`, `UNASSIGNED_OPEN_ACTION`, `NON_TRANSFERABLE_BLOCKER`,
`ALREADY_FINALIZED`, `BAD_SOURCE_REFERENCE`, `NOT_FOUND`, `INVALID_ARGUMENT`,
`EXPIRED_SESSION`, `NOT_DEMO_SESSION`, `RATE_LIMITED` (demo quotas).

`assignAction` always snapshots the asset's *current* check run onto the action.
`acknowledgeAction` rejects with `CONCURRENT_UPDATE` if that check has changed since assignment,
and `TRANSFER_WITH_OPEN_ACTIONS` requires every outstanding asset's acknowledged action to match
its current check run, so new blockers always need a fresh acknowledgment. A finalize replay
returns `replayed: true` only to the supervisor who finalized.

## Hosting on the Spark plan

**Deviation from the TRD.** The TRD specifies Cloud Functions (§8.3, §11.1) and Cloud Storage
(§13.3). Both need the paid Blaze plan, and this project has no budget, so the deployment runs on
Firebase **Spark** with the command layer on **Vercel's free tier**. Only the hosting wrapper
changed. The services, rules model, validation and every invariant are the same code on both hosts
(`functions/src/commands.ts`, `functions/src/services/pipeline.ts`).

| TRD | Spark deployment |
|---|---|
| Callable functions | `POST https://<vercel-app>/api/<name>`, same names and payloads |
| `onIncomingEventCreated` trigger | client calls `POST /api/ingest` after staging; daily cron + `POST /api/sweep` repair |
| Cloud Storage evidence objects | create-only Firestore attachment docs (≤ 900 KiB) |
| Functions runtime identity | service-account key in Vercel env vars only |

**Wire protocol.** Endpoints speak the Firebase callable protocol, so the Web client calls them
with `httpsCallableFromURL(getFunctions(app), API_BASE + '/api/createHandover')`, which attaches
the ID token and App Check token. Request `{"data": …}`; success `200 {"result": …}`; failure
`{"error": {"status": "PERMISSION_DENIED", "message", "details": {"code": "INSUFFICIENT_ROLE"}}}`
with 400/401/403/404/409/429/500. `GET /api/health` returns `{"result": {"ok": true}}`.

**Vercel setup.** Import the repo as a project with root directory `.`. `vercel.json` sets the
install and build commands (`functions/build-vercel.mjs` writes Build Output v3: one Node 22 function
for every `/api/<name>`, plus a daily cron). Environment variables (Production):

| Variable | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | service-account key JSON (raw or base64). **Paste it in the Vercel dashboard only; never commit it or share it in chat.** |
| `MORVEN_ENFORCE_APP_CHECK` | `false` until the Web client sends App Check tokens, then remove it |
| `MORVEN_ALLOWED_ORIGINS` | the Web app origin(s), comma-separated (default `*`; auth is by bearer token, not cookies) |
| `CRON_SECRET` | random string of 16+ characters; Vercel sends it to the cron sweep |

After deploying: `node scripts/smoke-api.mjs https://<vercel-app> <web-api-key>` (needs Anonymous
Auth enabled and App Check enforcement off).

### Live deployment

Everything here is public client configuration, so it is safe to commit. The service-account key and
`CRON_SECRET` live only in Vercel's encrypted environment variables.

**API base URL:** `https://morven-api.vercel.app`. Every command is `POST /api/<name>`, and
`GET /api/health` is the liveness check. Preview deployments sit behind Vercel login, but production
is public.

**Firebase project:** `morven-7e7aa` (display name "morven", Spark plan).

- **Firestore:** `(default)`, native mode, in `nam5` (US multi-region; this can't be changed). Rules
  and indexes are deployed from `firebase/`.
- **Authentication:** the Anonymous and Email/Password providers are enabled, declared in
  `firebase.json` under `auth.providers` and applied with `firebase deploy --only auth`.
- **Web app:** `morven-web`. Initialize the client with:

```js
const firebaseConfig = {
  apiKey: 'AIzaSyBIYod5HzJoDVcRdwBs-QVtegP2LA-0VQ0',
  authDomain: 'morven-7e7aa.firebaseapp.com',
  projectId: 'morven-7e7aa',
  storageBucket: 'morven-7e7aa.firebasestorage.app', // unused: evidence is stored in Firestore
  messagingSenderId: '293959677561',
  appId: '1:293959677561:web:983cc8e4cb0b7d4aef86a8',
  measurementId: 'G-ZNGD8HD9QK',
};
const API_BASE = 'https://morven-api.vercel.app';
// httpsCallableFromURL(getFunctions(app), `${API_BASE}/api/createHandover`)
```

**Vercel project:** `morven-api` on the Hobby plan (team `cage4ds-projects`). The function region
is `iad1`, chosen to be close to `nam5`. Production env vars: `FIREBASE_SERVICE_ACCOUNT`,
`CRON_SECRET`, `MORVEN_ENFORCE_APP_CHECK=false` and `MORVEN_ALLOWED_ORIGINS=*`. Tighten the origins
once the Web app URL is known. The project isn't Git-connected, because the repo belongs to another
GitHub account. To redeploy:

```bash
node functions/build-vercel.mjs && npx vercel deploy --prebuilt --prod --yes
```

**Verified on 28 Nov 2026:** `node scripts/smoke-api.mjs https://morven-api.vercel.app <apiKey>`
passes 6/6 (health, token rejection, anonymous sign-in, `startDemoSession`, member ingest, sweep
denied to technicians). `pnpm seed:demo` seeded `demo_morven_01` (`FACP02_DISCREPANCY`) with
synthetic members only.

**Runtime note:** firebase-admin pulls in `jwks-rsa` 4, which `require()`s the ESM-only `jose` 6.
Vercel's Node launcher refuses `require()` of ESM on every runtime, so the function crashed on load
(`ERR_REQUIRE_ESM`). To fix it, `build-vercel.mjs` pins `jose` to 4.15.9 via npm `overrides`. That
version is dual CJS/ESM and has the same `importJWK`/`exportSPKI` API.

**Not enabled yet, for the frontend or the owner:**

- **App Check:** reCAPTCHA v3 keys have to be created at google.com/recaptcha/admin, which no CLI
  can do. Until the client sends App Check tokens, enforcement stays off (`MORVEN_ENFORCE_APP_CHECK=false`).
- **Firebase AI Logic (Gemini Developer API):** the Firebase CLI can only deploy AI Logic prompt
  templates, not turn the service on. Enable it once in the console (Build → AI Logic → Get
  started → Gemini Developer API, which is free). No backend code depends on it.

**Trade-offs.** Ingestion now depends on the client (or the sweep) asking for it, so an event can
sit staged until the next call; the UI already shows staged versus processed. The sweep runs
at most daily on Hobby. Images are capped at 900 KiB and count towards Firestore storage and
read quotas. Vercel and Firestore regions should be close; the function runs in Vercel's default
region.

## Handover Check semantics

Pure, deterministic (`packages/policy/src/engine.ts`): same events + policy version + confirmed
corrections → same result. Precedence `FAIL` > `UNKNOWN` > `PASS`. Guiding rule: negative
evidence that cannot be proven to precede what would satisfy a requirement makes it `UNKNOWN`.

- **Anchor:** the latest human-confirmed, source-exact restoration claim. If any claim's time is
  uncertain, every requirement is `UNKNOWN` (`CLAIM_TIME_UNCERTAIN`).
- **Evidence requirement:** qualifying = right source type + structured field + qualified author
  role + trusted `observedAt` strictly after the anchor and within `maxAgeHours` of it. The latest
  qualifying value decides: required value → `PASS`; failing value → `FAIL`; anything else → `UNKNOWN`.
- **Trusted time:** `observedAtAuthority != UNKNOWN`, present, and not more than 5 minutes after
  server receipt. Server receipt (`recordedAt`) is used only as an *upper bound* on when something
  was observed — never as a substitute observation time.
- **Untimed negative evidence:** a failing record (bypass ON, test FAIL) or a confirmed fault report
  with an untrusted time makes the requirement `UNKNOWN` unless it was received before the
  satisfying record was observed (or before the claim).
- **Contemporaneous conflict:** passing and failing values from *different authors* within
  `contemporaneousWindowMinutes` → `FAIL` citing both.
- **Corrections** supersede (never delete) their target only when written by the target's author,
  by a policy verifier role, or confirmed by a `CONFIRM_CORRECTION` review. Otherwise the target
  stays in force, and a satisfying record under dispute becomes `UNKNOWN`
  (`CORRECTION_PENDING_REVIEW`). Superseding a correction restores its target.
- **No restoration claim:** `NOT_APPLICABLE` only if there is no active negative evidence. A known
  failing record or unresolved fault report makes the asset `FAIL`/`UNKNOWN`
  (`OPEN_NEGATIVE_EVIDENCE_WITHOUT_CLAIM`), so it is outstanding at handover.
- **History limit:** if an asset has more than 2000 events the projector cannot load the complete
  ledger and the evaluation fails closed (`UNKNOWN`, `EVENT_HISTORY_LIMIT_EXCEEDED`) and logs an error.
- **`NO_UNRESOLVED_FAULT_REPORT`:** a confirmed fault/failed-test claim observed after the anchor
  fails unless every evidence requirement is satisfied by evidence observed after the report.

Projection: `FAIL` → `NEEDS_REVIEW`; `UNKNOWN` → `CLAIMED_RESTORED` when a claim is pending,
otherwise `NEEDS_REVIEW`; `PASS` →
`ELIGIBLE_FOR_HUMAN_VERIFICATION`, or `RECORDED_VERIFIED` when a verification references the
current revision; `NOT_APPLICABLE` → `UNVERIFIED`. Any new event bumps the revision and reopens it.

## Interpretations of the spec

Where the documents were illustrative or silent, these choices were made (each is tested):

1. **Validity window** (`maxAgeHours`) is measured from the repair claim, not from evaluation
   time, so a seeded demo evaluates the same way during judging weeks later.
2. **AI never acts alone:** unconfirmed model claims are stored but ignored by the engine;
   claims only *raise* requirements, structured human records are the only way to satisfy them.
3. **Fault reports** became an explicit `NO_UNRESOLVED_FAULT_REPORT` requirement in each demo
   policy (TRD §10.3 step 5). Reports with an untrusted time make it `UNKNOWN` unless provably
   older than the satisfying evidence (changed after the backend review).
4. Contemporaneous conflicts require different authors, so a technician correcting their own
   entry minutes later is "latest wins", not a conflict. Open question for product: whether a
   later record from one party of a disagreement should count as reconciliation (today it does,
   if outside the window).
5. **Shift leads may read the member roster**, because they assign incoming owners (TRD's
   reference rule allowed only supervisors/admins).
6. **Acknowledgment** follows the callable table: only the assigned SHIFT_LEAD/SUPERVISOR. Owners
   are therefore assigned from those roles.
7. **Added commands** not named in TRD §8.3 but required by the PRD: `assignAction` (FR-052 named
   owner), `recordReviewDecision` (FR-051), `startDemoSession` / `switchDemoRole` (§15.1 `/demo`).
8. **Added collections** `assets/{id}/verifications` and `assets/{id}/reviews`, since asset
   verification is not tied to one handover.
9. **Canonical event ID** is `evt_{clientEventId}` (TRD §11.2 allows the mapping).
10. An accepted event's `synthetic` label comes from the tenant, never the client flag: demo tenants
    force `synthetic: true`, and real tenants always store `synthetic: false`.
11. **Quotas:** 500 staged submissions per member per day; demo sessions and resets have daily caps
    (`MORVEN_DEMO_SESSIONS_PER_DAY`, default 500; `MORVEN_DEMO_RESETS_PER_DAY`, default 20).

## Not built here

The Web client, Firebase AI Logic calls (local `ONLY_ON_DEVICE`, consented `ONLY_IN_CLOUD`),
the IndexedDB outbox (including the `POST /api/ingest` call after staging), image compression,
consent UX and App Check client setup belong to the frontend workstream. AI extraction metrics in the benchmark stay `null` until a real model run.
