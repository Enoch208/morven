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
packages/eval       synthetic-50-v2 corpus and the rule-engine benchmark runner
functions/src       services (ingestion, projector, commands, demo seeding) + two hosts:
                    http/ (Vercel, Spark plan; deployed) and index.ts (Cloud Functions, Blaze)
firebase/           firestore.rules, firestore.indexes.json
tests/unit          engine, finalize guard, ingestion contract tests (no emulator)
tests/rules         Firestore rule denial matrix, incl. attachment docs (emulator)
tests/integration   staging → ledger → projection → handover flow, D-01..D-11; HTTP API (emulator)
tests/benchmark     cases.jsonl (frozen labels), benchmark test, measured reports
tests/live          scripts that test the deployed API + rules (demo sessions only); reports/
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
| `orgs/{orgId}/processing/{clientEventId}` | server | `PROCESSED` / `REJECTED` + `reasonCode`. Only `PROCESSED` means accepted. Ingestion is synchronous, so `PROCESSING` (TRD §8.2) is never written: no document yet means not processed |
| `orgs/{orgId}/events/evt_{clientEventId}` | server | Append-only canonical ledger with `recordHash` |
| `orgs/{orgId}/handovers/{id}` (+ `actions`, `decisions`) | server | Revisioned; every change writes an immutable decision. Derived summary (`allChecksPass`, `outstandingAssetIds`, `staleActionIds`, `openActionCount`, `lastEvaluatedAssetRevisions`) is refreshed whenever an included asset is re-evaluated, for handovers still `UNDER_REVIEW`; a finalized handover keeps the summary it was finalized with |
| `orgs/{orgId}/usage/{uid}_{day}` | server | Per-member daily staging counter (not client-readable) |
| `orgs/{orgId}/demoSessions/{sessionId}` | server | Owner-only read |

Attachments (no Cloud Storage on Spark): the envelope declares the logical path
`orgs/{orgId}/evidence/{clientEventId}/{imageId}.{jpg|png}`, and the bytes live in the Firestore
document `orgs/{orgId}/evidence/{clientEventId}/files/{imageId}.{jpg|png}`. Compress each photo
to ≤ 900 KiB (≤ 200 KiB in demo orgs; Firestore's document limit is 1 MiB). Write attachments
**before** the staging envelope that declares them. Each file must be created in one batched write
together with the uploader's counter `orgs/{orgId}/uploadQuota/{uid}` =
`{count: previous + 1, lastFile: "{clientEventId}/{fileName}"}` (read your own counter first;
start at 1). One increment admits exactly one file; the rules cap the count at 12 per member in
demo orgs and 50 elsewhere, which bounds Spark storage use. Ingestion recomputes size and MD5 from the stored bytes and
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
    (`MORVEN_DEMO_SESSIONS_PER_DAY`, default 50; `MORVEN_DEMO_RESETS_PER_DAY`, default 20). Photo
    uploads are capped per member per org by the rules (12 × 200 KiB in demo orgs, 50 × 900 KiB elsewhere).

## Not built here

The Web client, Firebase AI Logic calls (local `ONLY_ON_DEVICE`, consented `ONLY_IN_CLOUD`),
the IndexedDB outbox (including the `POST /api/ingest` call after staging), image compression,
consent UX and App Check client setup belong to the frontend workstream. AI extraction metrics in the benchmark stay `null` until a real model run.

## Test report

**Date:** 28 Nov 2026 (WAT). **Code under test:** commit `ba875af` on `morven-backend-tests`
(the production build deployed at 19:24 WAT, `dpl_HMHtsuHtE85RNwxVdmuEr3BZ7Zyz`, includes the one
server fix below). Later commits only add tests and docs. **Target:** `https://morven-api.vercel.app`,
Firebase `morven-7e7aa` (Spark), Vercel `morven-api` (Hobby, `iad1`, App Check enforcement off).
Everything ran through the public API and the client SDK under security rules. No Admin credentials
were used.

### Gates (TRD §17.1, §19.4)

| Gate | Result |
|---|---|
| `pnpm typecheck` | PASS |
| `pnpm test:unit` | PASS, 79/79 (78 before this session, plus 1 new) |
| `pnpm eval:rules` | PASS, 50/50 on `synthetic-50-v2`, split 12/10/10/10/8. Blocking recall 34/34, normal false positives 0/14, **rule false-pass count 0** (TRD §17.6), invalid citations 0 |
| `pnpm test:rules` (emulator, Temurin 21 JRE) | PASS, 17/17 |
| `pnpm test:integration` (emulator) | PASS, 40/40 Firestore suites (29 before, plus 11 new in `coverage-gaps`) and 2/2 Functions trigger tests |
| `gh pr checks 2` (before this session's commits) | PASS: both jobs (unit/benchmark/bundles, emulator suite + API smoke) |
| `node scripts/smoke-api.mjs https://morven-api.vercel.app <apiKey>` | PASS, 6/6 |
| Live suites, `tests/live/*.mjs` | canonical 48/48 · ingestion contract 41 pass, 3 skipped · authz 22 pass, 1 skipped · rules 9/9 · latency 2/2 · **0 failures** |

The benchmark moved to `synthetic-50-v2`: case S03 now covers late failing evidence outside the
validity window (a GEN-01 FAIL 25 h after the claim must override the in-window PASS). The other 49
labels are unchanged. The v1 S03 (test observed before the claim) duplicated S01 and S09.

### Spec coverage

U = unit, B = benchmark, E = emulator (`tests/rules`, `tests/integration`), L = live
(`tests/live/<script>`, results in `tests/live/reports/*-latest.json`). Every row passed. Skipped live
rows are listed under "Skipped".

**Policy matrix (TRD §17.2)**

| ID | Tests | Result |
|---|---|---|
| P-001 | U `policy-engine` P-001 · L `canonical` D-03 | PASS |
| P-002 | U P-002 · E `backend-flow` D-04 · L `canonical` D-04 | PASS |
| P-003 | U P-003 · B M-cases | PASS (not run live) |
| P-004 | U P-004 · E D-08 · L `canonical` D-08, `ingestion-contract` DOOR-04 | PASS |
| P-005 | U P-005 · B S01 · L `ingestion-contract` (PASS observed 14:00, claim 15:10) | PASS |
| P-006 | U P-006 · B C06 · E D-11 · L `canonical` D-11 | PASS |
| P-007 | U P-007 · B S02, S09 · L `ingestion-contract` (early PASS ignored; late-uploaded old FAIL is history) | PASS |
| P-008 | U P-008, S1a–d · B S04 · L `ingestion-contract` (null time, UNKNOWN authority, future clock; untimed FAIL → UNKNOWN) | PASS |
| P-009 | U P-009 · B C05 · L `canonical` (preset 16:18 ON vs 16:21 OFF, two authors → FAIL citing both) | PASS |
| P-010 | U `partitionCitations` · E verification/review `BAD_SOURCE_REFERENCE` · L `canonical`, `authz` | PASS |
| P-011 | E `backend-flow`, `review-findings` (concurrent) · L `ingestion-contract` (2 sequential + 3 concurrent replays; 4 racing first deliveries) | PASS |
| P-012 | U P-012 (check-run IDs carry the policy version) | PASS (not run live; demo policies have a single version) |
| P-013 | U `handover` · E D-06 · L `canonical` (`REQUIRED_EVIDENCE_MISSING`) | PASS |
| P-014 | U · E · L `canonical` (`UNASSIGNED_OPEN_ACTION` naming DOOR-04) | PASS |
| P-015 | U · E · L `canonical` (transfer succeeds, FACP-02 stays `NEEDS_REVIEW`) | PASS |
| P-016 | U P-016 · E D-11 · L `canonical` D-11 | PASS |

**Security tests (TRD §17.3)**

| Requirement | Tests | Result |
|---|---|---|
| Unauthenticated users can't query org resources | E rules · L `rules` (incl. `demo_morven_01`) | PASS |
| No update/delete of accepted events or policies | E rules (all roles) · L `rules` (20 server-only paths × set/update/delete, as technician and supervisor) | PASS |
| Org A member can't read org B | E rules, `coverage-gaps` (every command) · L `rules`, `authz` | PASS |
| Technician can't finalize | E `backend-flow` · L `authz` matrix, `canonical` | PASS |
| No stale-revision finalize or evidence bypass | E · L `canonical` (`CONCURRENT_UPDATE` with `currentRevision`; `REQUIRED_EVIDENCE_MISSING`) | PASS |
| No `authorUid` change or role claim in payload | E rules, U contract · L `ingestion-contract`, `authz` (strict schemas → 400; role comes from membership) | PASS |
| Oversized text, invalid MIME, overwrite, unapproved path | E rules · L `ingestion-contract` (13 attachment cases, 4 size limits) | PASS |
| Forged spans; structured fields only from authorized forms | U, E · L `ingestion-contract` (`BAD_CLAIM_SPAN` ×2, `POLICY_REJECTED` ×2, AI and photo claims never satisfy) | PASS |
| Disabled member can't ingest a queued event | U, E `backend-flow`, `coverage-gaps` (HTTP, even when a lead asks) | PASS (E only: no public API can deactivate a member) |
| Replayed deliveries are idempotent | E `review-findings`, `trigger` · L `ingestion-contract` | PASS |

**Canonical demo (TRD §16), backend-testable steps**

| Step | Live assertion (`canonical-scenario.mjs`; also E `backend-flow`) | Result |
|---|---|---|
| D-01/D-03 | HUMAN_NOTE "Zone 3 fault cleared; ready for handover", 16:12 user-entered, exact-span claim → `PROCESSED`, `evt_{id}`, verbatim text, `recordHash`, revision 0→1, `UNKNOWN`/`CLAIMED_RESTORED`; client update/delete denied | PASS |
| D-02/D-05 (backend half) | event carrying `ON_DEVICE`/`IN_CLOUD` claims accepted and labeled client-reported; check unchanged (FAIL) | PASS |
| D-04 | INSPECTION bypass ON 16:18 → `FAIL`/`BLOCKER` citing both events, explanation and requirement codes | PASS |
| D-06 | handover, assign, acknowledge → `ACKNOWLEDGED`, asset still `NEEDS_REVIEW`; transfer → `ACKNOWLEDGED_WITH_OPEN_ACTIONS`, asset unverified | PASS |
| D-07 (backend half) | resubmitting the same `clientEventId` gives one canonical event (P-011 rows above) | PASS |
| D-08 | bypass OFF 16:30 + test PASS 16:35 → `PASS`/`ELIGIBLE_FOR_HUMAN_VERIFICATION` | PASS |
| D-09 | technician denied; stale run → `CONCURRENT_UPDATE`; invented or non-qualifying citation → `BAD_SOURCE_REFERENCE`; shift lead → `RECORDED_VERIFIED` | PASS |
| D-10 | supervisor `CLOSE_VERIFIED` → `FINALIZED`; replay `replayed: true`; new key → `ALREADY_FINALIZED`; decisions carry actor, role, time, reason, prior/new state, evidence | PASS |
| D-11 | FAIL 16:40 → `FAIL`/`NEEDS_REVIEW`; old PASS run and verification kept; open handover summary refreshed; finalized handover unchanged; export shows the verification as not current | PASS |
| Preset | `FACP02_DISCREPANCY`: FACP-02 `NEEDS_REVIEW`/FAIL, GEN-01 `ELIGIBLE`/PASS, DOOR-04 `CLAIMED_RESTORED`/UNKNOWN (same `seedOrg` path as `demo_morven_01`) | PASS |
| Reset | `requestDemoReset` restores identical projections and seed `recordHash`es for both scenarios | PASS |

**Functional requirements**

| FR | Tests | Result |
|---|---|---|
| FR-001 | E rules · L `authz` (10 commands × 3 roles), `rules` | PASS (ADMIN column E only) |
| FR-002 | E export · L org banner, event `synthetic`, export labels | PASS |
| FR-003 | E rules, `coverage-gaps` · L `rules`, `authz` | PASS |
| FR-010 | U · L `INVALID_ASSET` (unknown asset, wrong site) | PASS |
| FR-012 | L `canonical` (shifts, status, revision, assets, actions) | PASS |
| FR-020 | E · L verbatim `originalText`, claims stored separately | PASS |
| FR-021 | E rules, `http-api` · L JPEG/PNG, limits, magic bytes, photo never a test | PASS |
| FR-022 | E rules · L events, envelopes and attachments are immutable | PASS |
| FR-024 | U · L observed time keeps its offset; recorded time is server receipt; late upload isn't new evidence | PASS |
| FR-033 | U · L malformed claims → `BAD_SCHEMA`/`BAD_CLAIM_SPAN`; AI claims never verify | PASS |
| FR-040 | U determinism · B | PASS |
| FR-041 | U · L D-03/D-08, DOOR-04 | PASS |
| FR-042 | U · B · L P-007, P-009 | PASS |
| FR-043 | U provenance · L D-04/D-10 citations | PASS |
| FR-044 | E · L D-11 | PASS |
| FR-045 | U I-02 · L D-05, `ingestion-contract` | PASS |
| FR-051 | E · L verification, review and handover decisions; `CONFIRM_CORRECTION` self-confirmation refused · E replay re-evaluation | PASS |
| FR-052 | U · E · L named owner, P-014 | PASS |
| FR-053 | L acknowledgment never verifies; distinct statuses and export labels | PASS |
| FR-054 | E `backend-flow`, `coverage-gaps` (HMAC) · L no raw UIDs, synthetic/safety/NOT VERIFIED labels, role#hmac8 labels unlinkable across bundles | PASS |
| FR-060 | E · L P-011 rows | PASS |

**Ingestion reason codes (TRD §8.2).** Live, each with a matching `processing/{id}` and no canonical
event: `BAD_SCHEMA` (never staged; bad `observedAt`; bad enum), `INVALID_ASSET` (×2),
`INVALID_EVIDENCE_PATH` (wrong event, other org, JPEG bytes declared PNG), `MISSING_ATTACHMENT`,
`BAD_CLAIM_SPAN` (×2), `POLICY_REJECTED` (×4, incl. a collision with seeded `evt_gen01_claim`).
`TOO_LARGE`, `NO_MEMBERSHIP` and `RATE_LIMITED` ran in the emulator (see "Skipped"). `RATE_LIMITED` is
outside TRD §8.2 and is documented as interpretation 11.

**Skipped live, with reason.** (1) `TOO_LARGE` as a reasonCode: the rules reject over-4000-character
text, more than 12 claims, more than 4 attachments and files over 900 KiB at staging (verified live),
so ingestion never sees them; E `coverage-gaps` covers the reasonCode. (2) `NO_MEMBERSHIP` / disabled
member: no public API deactivates a member; covered in E. (3) `RATE_LIMITED`: would cost about 2,500
writes; covered in E (`review-findings`, plus HTTP 429 for demo resets in `coverage-gaps`). (4) The
ADMIN role: demo sessions can't hold it; covered in E. (5) App Check 401/403: enforcement is off in
production.

### Live results

| Script | Checks | Client-side operations |
|---|---|---|
| `smoke-api.mjs` | 6/6 | 5 API calls |
| `canonical-scenario.mjs` | 48/48 | 47 API calls, 59 SDK reads, 9 SDK writes |
| `ingestion-contract.mjs` | 41 pass, 0 fail, 3 skipped | 43 API calls, 73 reads, 60 writes |
| `authz.mjs` | 22 pass, 0 fail, 1 skipped (ADMIN); the expired-token row used a real ID token 37 min past `exp` | 89 API calls, 3 reads, 2 writes |
| `rules.mjs` | 9/9 | 8 API calls, 39 reads, 123 denied write attempts |
| `latency.mjs --cold` | 2/2 | 69 API calls, 11 writes, 3 redeploys |

The scripts count only client-side operations. Firestore reads and writes made by the server for each
API call aren't metered here. Over the whole session the API served a few hundred requests, well within
Spark's daily quotas. There was no load test. One attempted authz run failed in the Firebase Auth client during anonymous sign-in, before it created anything (the error code wasn't captured); the immediate re-run passed.

### Latency (TRD §18.3)

Client-side wall time from a WAT-region machine. Requests enter through Vercel's `fra1` edge and run in
`iad1`, against Firestore `nam5`. Calls are sequential, measured on 28 Nov, 19:24–19:27 WAT.

| Route | Cold (first call on a fresh deployment) | Warm p50 | Warm max | n |
|---|---|---|---|---|
| `GET /api/health` | 940 ms | 314 ms | 519 ms | 20 |
| `POST /api/ingest` | 3,053 ms | 1,224 ms (fresh 1,224, replay 1,330) | 2,045 ms | 20 (10 fresh + 10 replays) |
| `POST /api/createHandover` | 2,272 ms | 548 ms (fresh 658, replay 464) | 1,012 ms | 20 (10 fresh + 10 replays) |

Health p50 is mostly network round trip from this machine. An ingest replay costs as much as a fresh
ingest, because every call re-runs the projector and the handover-summary refresh (see "Open issues").

### Operations (TRD §18.1)

- **Logs:** `npx vercel logs --json` returned 323 records (17:28–18:27 UTC; Hobby keeps about an hour):
  315 info, 8 warn, 0 errors. The 8 warnings are a firebase-admin deprecation notice printed once per
  cold start ("The `credentials` option is deprecated"). Scanning the logs for note text from the test
  runs, `eyJ`/`Bearer` tokens, JPEG/PNG signatures (`ffd8`, `/9j/`, `iVBOR`), `private_key`, the API key
  and `originalText` found nothing. Log payloads hold only `orgId`, `clientEventId`, `assetId`,
  `checkRunId`, revisions, statuses, reason codes and sweep counts.
- **Deployment:** the cron is registered (`/api/sweep`, `0 4 * * *`). The project's function region is
  `iad1` (`x-vercel-id: fra1::iad1::…`; the log `region` field is the edge PoP). Node is 22.x. The
  bundle ships `jose` 4.15.9. Deployed indexes match `firebase/firestore.indexes.json`, and the deployed
  rules behave the same as the emulator suite (`rules.mjs`). The CLI can't download the live ruleset to
  diff it. Whether the cron has actually run can't be confirmed, because its last run fell outside log
  retention.
- **§18.1 metrics emitted today** (as structured logs): ingest attempted/accepted/rejected by
  `reasonCode`, and `callable_conflict_rejected` by command (`<command> rejected` with `code`).
  **Missing:** source type on ingest logs, `projector_revision_lag`, `canonical_duplicate_prevented`
  (replays aren't distinguished in logs), and `check_outcome_count` (projection logs carry no outcome).
  Inference, offline-queue and upload-retry metrics belong to the client.

### Bugs fixed

1. **Oversize request bodies were reported as malformed JSON** (`functions/src/http/vercel.ts`,
   `ce6d554`). The adapter stopped reading at the 256 KiB cap but dropped the chunk that crossed it, so
   the router saw a truncated body under the cap. The request was still rejected (400), but with the
   wrong message. Found by `authz.mjs`, fixed, unit-tested, redeployed and re-verified live.

### Spec deviations and findings

| # | Finding | Documented? |
|---|---|---|
| 1 | Vercel endpoints, `POST /api/ingest` instead of a trigger, Firestore attachments of at most 900 KiB, App Check off | Yes ("Hosting on the Spark plan") |
| 2 | `RATE_LIMITED` reasonCode not in TRD §8.2 | Yes (interpretation 11) |
| 3 | Only an assigned SHIFT_LEAD/SUPERVISOR can acknowledge (TRD §13.1 says a technician "if assigned") | Yes (interpretation 6) |
| 4 | **TRD §13.1 gives ADMIN "Submit authorized test record: Yes", and §8.3 lets a policy-qualified TECHNICIAN record verification.** The demo policies list `TECHNICIAN, SHIFT_LEAD, SUPERVISOR` as inspectors and `SHIFT_LEAD, SUPERVISOR` as verifiers, so an ADMIN's bypass/test record is `POLICY_REJECTED`. That's per-policy data, which the TRD allows, but the ADMIN exclusion wasn't stated anywhere. Not changed: changing it means a new policy version (published versions are immutable), which is a product decision | **No**, recorded here |
| 5 | TRD §8.2 `PROCESSING` status is never returned or written (ingestion is synchronous) | Fixed in the data-model table above |
| 6 | Handover summaries refresh only while `UNDER_REVIEW`; finalized handovers keep their closure summary | Fixed in the data-model table above |
| 7 | An asset that is `UNKNOWN` with a pending claim projects to `CLAIMED_RESTORED`, even when untimed negative evidence caused it (seen live on GEN-01) | Yes ("Projection"), consistent with TRD §6.2 |
| 8 | Nobody but its synthetic members can read `demo_morven_01`, so clients can't show it. Judges get the same data through `startDemoSession` with `FACP02_DISCREPANCY` | No; frontend should use demo sessions |
| 9 | Vercel's edge firewall answers an `alg: none` JWT with its own 403 (`x-vercel-mitigated: deny`), not the callable `EXPIRED_SESSION` 401. Bad-signature, expired and missing tokens get the typed 401 | Platform behaviour, recorded here |
| 10 | GET on a POST route returns 400 `INVALID_ARGUMENT`, not 405. This matches the Firebase callable protocol | Recorded here |

### Open issues

- **Frontend-owned gates the backend can't close** (PRD §15, TRD §22.2): real `ON_DEVICE` and
  `IN_CLOUD` inference with SDK-reported provenance; the cloud-consent denial test; App Check
  attestation (reCAPTCHA keys come from the owner, then remove `MORVEN_ENFORCE_APP_CHECK=false`);
  offline capture surviving refresh, and the Playwright E2E; accessibility; the hosted Web app,
  video and Devpost entry.
- **Ingest replays re-project:** each `POST /api/ingest` replay re-runs the projector and the summary
  refresh (p50 1.3 s). It's correct and idempotent, but it costs reads on every client retry. Skipping
  projection when `evaluatedRevision >= assetRevision` would make replays cheap.
- **Countable §18.1 metrics** (above), the kill switch (§18.4), out-of-service recording and admin
  commands are still unbuilt, as HANDOFF.md listed before.
- **Product questions** from HANDOFF.md are unchanged (reconciling contemporaneous disagreement;
  site-scoped database reads). The ADMIN-as-inspector question (finding 4) is new.

### Live data created by these tests

Every org is a per-user demo session. Each script reset its orgs with `requestDemoReset` at the end
(BASELINE or FACP02_DISCREPANCY, as started). The smoke test's org was never modified. The 16 orgs are:
`demo_ds_30f96c2cf66e5ee1`, `demo_ds_41e43c1077d67f4c`, `demo_ds_479afe0de8deec6d`, `demo_ds_47ff2be85a5e4c81`, `demo_ds_49045a44dd31def9`, `demo_ds_502efbe209399396`, `demo_ds_5c83bbc2cde7139c`, `demo_ds_75faf24f5821bf4f`, `demo_ds_774b145be8a95aae`, `demo_ds_7d31c8024dfed973`, `demo_ds_945d908a8628f1dd`, `demo_ds_95817fa12d7c3ed6`, `demo_ds_ba4e8662ced95eae`, `demo_ds_c3141ddd4aa3776b`, `demo_ds_e3df149f9299ac72`, `demo_ds_ee894278a879bd78`. Their
anonymous Auth users also remain. No public API deletes either; both are synthetic and hold only
reset demo data. `demo_morven_01` was only read (denied), never written. No other orgs were created.

### Re-running

```bash
node scripts/smoke-api.mjs https://morven-api.vercel.app <webApiKey>
node tests/live/canonical-scenario.mjs
node tests/live/ingestion-contract.mjs
MORVEN_TOKEN_FILE=/path/to/private/file node tests/live/authz.mjs   # run twice, an hour apart, for the expired-token row
node tests/live/rules.mjs
node tests/live/latency.mjs            # add --cold to redeploy and time one cold call per route
```
