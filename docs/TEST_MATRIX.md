# MORVEN backend test matrix

Maps TRD §17 test IDs to the tests that implement them. "Emulator" suites need Java 21 and
run in CI (`.github/workflows/backend-ci.yml`) via `pnpm test:rules` / `pnpm test:integration`.

## Deterministic policy (TRD §17.2)

| ID | Given | Expected | Test |
|---|---|---|---|
| P-001 | Restoration claim only | UNKNOWN | `tests/unit/policy-engine.test.ts` |
| P-002 | Claim + later bypass ON | FAIL, both cited | `policy-engine.test.ts`, integration D-04 |
| P-003 | Bypass OFF, no test | UNKNOWN (missing test) | `policy-engine.test.ts` |
| P-004 | OFF + PASS after claim | PASS, before human verification | `policy-engine.test.ts`, integration D-08 |
| P-005 | Test before claim | never PASS | `policy-engine.test.ts` |
| P-006 | FAIL after PASS | FAIL (reopen) | `policy-engine.test.ts` |
| P-007 | Old photo uploaded late | upload time not evidence time | `policy-engine.test.ts`, benchmark S02 |
| P-008 | Ambiguous capture time | UNKNOWN | `policy-engine.test.ts`, benchmark S04 |
| P-009 | Contemporaneous inspector conflict | FAIL, both cited | `policy-engine.test.ts`, benchmark C05, live `canonical-scenario.mjs` |
| P-010 | Model cites nonexistent ID | rejected | `policy-engine.test.ts` (`partitionCitations`), integration (verification/review `BAD_SOURCE_REFERENCE`) |
| P-011 | Same event ingested twice | one canonical record, one revision | integration (emulator) |
| P-012 | Policy version change | runs explicitly versioned | `policy-engine.test.ts`; check-run IDs include version |
| P-013 | Close verified with open blocker | rejected | `tests/unit/handover.test.ts`, integration |
| P-014 | Transfer with unassigned work | rejected | `handover.test.ts`, integration |
| P-015 | Transfer with acknowledged owner | succeeds, asset stays unverified | `handover.test.ts`, integration |
| P-016 | Late failure after verification | reopens, history kept | `policy-engine.test.ts`, integration D-11 |

## Contract (TRD §17.1)

`tests/unit/ingest-core.test.ts`: oversize (`TOO_LARGE`), unknown fields / enums / id mismatch
(`BAD_SCHEMA`), impersonation and disabled members (`NO_MEMBERSHIP`), wrong asset/site
(`INVALID_ASSET`), forged or cross-asset spans (`BAD_CLAIM_SPAN`), attachment path/type/size
checks, privileged structured fields by role and policy (`POLICY_REJECTED`), corrections,
deterministic `recordHash`, client-asserted inference source cannot verify.

## Security rules (TRD §17.3) — `tests/rules/security-rules.test.ts` (emulator)

| Requirement | Covered |
|---|---|
| Unauthenticated users cannot read org resources | ✓ |
| Technician cannot update/delete accepted events or policies | ✓ (all roles) |
| Org A member cannot read org B assets, events, handovers | ✓ |
| Technician cannot call `finalizeHandover` | integration (`INSUFFICIENT_ROLE`) |
| Supervisor cannot finalize a stale revision | integration (`CONCURRENT_UPDATE`) |
| Cannot change `authorUid` or claim a role in payload | ✓ rules + contract |
| Oversized text, invalid MIME, attachment overwrite, unapproved path | ✓ |
| Attachment magic bytes, author binding, server-computed size/MD5 (`tests/integration/http-api`) | ✓ |
| HTTP host: token/App Check enforcement, validation, error mapping, CORS, cron secret (`tests/unit/http-router`) | ✓ |
| HTTP ingest idempotency, membership gate, sweep repair + cursor (`tests/integration/http-api`) | ✓ |
| Built Vercel bundle against Auth/Firestore emulators (`scripts/smoke-api.mjs`, CI) | ✓ |
| Forged claim spans cannot create accepted events | contract + integration |
| Disabled member cannot ingest queued events | contract + integration + rules |
| Replayed triggers are idempotent | integration (P-011) |

## Benchmark (TRD §17.5–17.7)

`pnpm eval:rules` over `tests/benchmark/cases.jsonl` (50 synthetic cases, 12/10/10/10/8).
`tests/benchmark/benchmark.test.ts` guards label freezing, category split, zero false passes
and zero invalid citations. AI extraction metrics are not measured by this runner.

## Backend review regressions

| Finding | Unit | Benchmark | Emulator |
|---|---|---|---|
| 1 Untimed negative evidence | `policy-engine.test.ts` S1a–d | A07 | `review-findings.test.ts` |
| 2 Unreviewed supersession | S2a–c, chain, dispute | C12 | correction + CONFIRM_CORRECTION |
| 3 Open fault without claim | S3a–b | C04 | claim withdrawal + handover |
| 4 History truncation | truncation test | — | (limit not reached in tests) |
| 5 Stale acknowledgment | `handover.test.ts` | — | transfer + acknowledge rejection |
| 6 Stale handover summary | — | — | summary refresh |
| 7 UID leak in export | — | — | `backend-flow.test.ts` export |
| 8 Seed-ID collision | — | — | collision test |
| 9 Upload binding | `ingest-core.test.ts` | — | — |
| 10 Demo repair | — | — | missing member doc |
| 11 Finalize replay by another caller | — | — | second supervisor |
| Duplicate / reordered delivery, racing projectors | — | — | `review-findings.test.ts` |
| Real trigger path | — | — | `trigger.test.ts` (Functions emulator) |

## Coverage-audit additions (session 4) — `tests/integration/coverage-gaps.test.ts` (emulator)

| Gap | Test |
|---|---|
| ADMIN column of TRD §13.1 for every command | `authorization matrix` › ADMIN |
| Cross-tenant and unauthenticated denial for every command | `authorization matrix` |
| Site scoping (`requireSite`) on every site-scoped command and on ingestion | `site scoping` |
| `TOO_LARGE` and `NO_MEMBERSHIP` through `POST /api/ingest` | `ingestion reason codes` |
| Tenant-only `synthetic` label on a real (non-demo) tenant | `tenant-only synthetic label` |
| `CONFIRM_CORRECTION` replay finishes an interrupted re-evaluation | `CONFIRM_CORRECTION replay` |
| HMAC export labels: format, stability, unlinkability, no raw UIDs | `HMAC export labels` |
| Demo-reset quota surfaces as HTTP 429 `RATE_LIMITED` | `demo quotas` |
| Oversize bodies through the Vercel adapter | `tests/unit/http-router.test.ts` › Vercel adapter body reader |
| Late failing evidence outside the validity window | benchmark S03 (`synthetic-50-v2`) |

## Live deployment — `tests/live/` (run with `node tests/live/<script>.mjs`)

Anonymous users, the HTTP API and the client SDK under rules; every org is a `demo_ds_*`
session that the script resets at the end. Results and per-ID mapping are in
`tests/live/reports/*-latest.json` and the [test report](BACKEND.md#test-report).

| Script | Covers |
|---|---|
| `canonical-scenario.mjs` | D-01…D-11, D-02/D-05 backend half, FACP02_DISCREPANCY preset, export labels, deterministic reset |
| `ingestion-contract.mjs` | every reasonCode, P-005/007/008/011, attachments, synthetic label, AI-only claims, §17.8 faults |
| `authz.mjs` | role × command matrix, cross-tenant, payload roles, tokens (incl. a genuinely expired one), sweep/cron, HTTP edges |
| `rules.mjs` | server-only writes, tenant reads, cross-tenant and unauthenticated denial on production rules |
| `latency.mjs` | p50/max for health, ingest, createHandover; `--cold` forces one cold call per route |

## Not yet covered by backend tests

- E2E browser flow, offline outbox and privacy/network tests (frontend workstream).
- Real `ON_DEVICE` / `IN_CLOUD` inference (manual hardware gate, TRD §19.4).
- App Check 401/403 fault injection: enforcement is off in production until the Web client sends tokens.
