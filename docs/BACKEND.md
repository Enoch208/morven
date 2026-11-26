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
functions/src       Cloud Functions v2: ingestion trigger, projector, callables, demo seeding
firebase/           firestore.rules, storage.rules, firestore.indexes.json
tests/unit          engine, finalize guard, ingestion contract tests (no emulator)
tests/rules         Firestore + Storage rule denial matrix (emulator)
tests/integration   staging → ledger → projection → handover flow, D-01..D-11 (emulator)
tests/benchmark     cases.jsonl (frozen labels), benchmark test, measured reports
scripts/seed-demo.ts  seeds the shared `demo_morven_01` synthetic tenant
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
| `pnpm build` | Bundle functions into `functions/deploy/` (esbuild; workspace packages inlined) |
| `pnpm emulators` | Build and start Auth/Functions/Firestore/Storage emulators |
| `pnpm seed:demo` | Seed `demo_morven_01` (set `FIRESTORE_EMULATOR_HOST` for the emulator) |

Deploy: `firebase use <project>` then `firebase deploy --only functions,firestore,storage`
(`pnpm build` runs as predeploy). App Check is enforced on every callable outside the emulator.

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
| `orgs/{orgId}/processing/{clientEventId}` | server | `PROCESSING` / `PROCESSED` / `REJECTED` + `reasonCode`. Only `PROCESSED` means accepted |
| `orgs/{orgId}/events/evt_{clientEventId}` | server | Append-only canonical ledger with `recordHash` |
| `orgs/{orgId}/handovers/{id}` (+ `actions`, `decisions`) | server | Revisioned; every change writes an immutable decision. Derived summary (`allChecksPass`, `outstandingAssetIds`, `staleActionIds`, `openActionCount`, `lastEvaluatedAssetRevisions`) is refreshed whenever an included asset is re-evaluated |
| `orgs/{orgId}/usage/{uid}_{day}` | server | Per-member daily staging counter (not client-readable) |
| `orgs/{orgId}/demoSessions/{sessionId}` | server | Owner-only read |

Storage: `orgs/{orgId}/evidence/{clientEventId}/{imageId}.{jpg|png}`, ≤ 5 MB, create-only,
with custom metadata `authorUid` equal to the uploader. Upload attachments **before** writing
the staging envelope that declares them.

Times are ISO-8601 strings. `observedAt` keeps the user's offset (FR-024); `recordedAt` is
server receipt (UTC). The engine never substitutes `recordedAt` for an unknown `observedAt`.

## Ingestion contract (offline outbox → ledger)

1. Client generates one stable `clientEventId` (6–80 chars, `[A-Za-z0-9_-]`) before saving a draft.
2. When online: upload attachments, then `set` `orgs/{orgId}/incomingEvents/{clientEventId}` with an
   `IncomingEventV1` (see `packages/domain/src/schemas.ts`). Retries reuse the same ID.
3. Watch `orgs/{orgId}/processing/{clientEventId}`. Show `PROCESSED` only when that doc says so.
4. Rejection reasons: `NO_MEMBERSHIP`, `BAD_SCHEMA`, `INVALID_ASSET`, `INVALID_EVIDENCE_PATH`,
   `MISSING_ATTACHMENT`, `BAD_CLAIM_SPAN`, `TOO_LARGE`, `POLICY_REJECTED`, `RATE_LIMITED`
   (500 staged submissions per member per UTC day).
5. A `clientEventId` must be collision-resistant (ULID/UUID). Replays are matched by payload
   hash; a different payload under an existing ID is rejected (`POLICY_REJECTED`).
6. `REJECTED` is final for that `clientEventId`: the staging doc cannot be updated or re-created.
   Only write the envelope after every attachment upload has finished. If a submission is
   rejected for a fixable reason (e.g. `MISSING_ATTACHMENT` after a failed upload), keep the draft,
   show the user the reason, and resubmit under a **new** `clientEventId`, re-uploading its
   attachments to the new `evidence/{clientEventId}/` path (the path is bound to the ID).

Candidate claims must quote `originalText.slice(start, end)` exactly and name the selected asset.
Only `humanConfirmed: true` claims influence checks. Use `inferenceSource: 'HUMAN_ENTRY'` for
manual (no-AI) claims so the product works without a model. `structuredFields`
(`bypassStatus`, `testResult`, `procedureId`, `testedComponent`) are accepted only on
`INSPECTION_RECORD` / `FUNCTIONAL_TEST` from roles the asset's policy qualifies, and only for
keys that policy recognises. Attachments must carry Storage custom metadata `authorUid` equal to the
event author. Only a `CORRECTION` may set `supersedesEventId`, and it must name an event on the same asset.

## Callable commands

All require Firebase Auth + App Check (deployed), validate input with Zod, resolve the role
from server membership, and return typed errors as `HttpsError.details.code`.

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

Error codes: `INSUFFICIENT_ROLE`, `CONCURRENT_UPDATE` (returns `currentRevision`),
`REQUIRED_EVIDENCE_MISSING`, `UNASSIGNED_OPEN_ACTION`, `NON_TRANSFERABLE_BLOCKER`,
`ALREADY_FINALIZED`, `BAD_SOURCE_REFERENCE`, `NOT_FOUND`, `INVALID_ARGUMENT`,
`EXPIRED_SESSION`, `NOT_DEMO_SESSION`, `RATE_LIMITED` (demo quotas).

`assignAction` always snapshots the asset's *current* check run onto the action.
`acknowledgeAction` rejects with `CONCURRENT_UPDATE` if that check has changed since assignment,
and `TRANSFER_WITH_OPEN_ACTIONS` requires every outstanding asset's acknowledged action to match
its current check run, so new blockers always need a fresh acknowledgment. A finalize replay
returns `replayed: true` only to the supervisor who finalized.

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
the IndexedDB outbox, consent UX, App Check client setup and the hosted deploy belong to the
frontend workstream. AI extraction metrics in the benchmark stay `null` until a real model run.
