# MORVEN threat model (backend)

Derived from TRD §14. Lists each threat, the mitigation actually implemented in this repo,
and what remains. MORVEN supports documentary review; it does not certify physical safety.

| Threat | Implemented mitigation | Residual risk |
|---|---|---|
| Prompt injection in a note | Notes are data. The engine reads only typed structured fields from authorized records and human-confirmed, source-exact claims; claims can only raise requirements. Tested (benchmark A06, unit tests). | Poor model candidates still need human review. |
| Client forges a completed test | Structured `bypassStatus`/`testResult` accepted only on inspection/test records from policy-qualified roles; author role is resolved server-side at ingestion. | An authorized person can still record a false test; this is not physical certification. |
| Client forges claims or citations | Spans must match `originalText` exactly; claim asset must equal the envelope asset; verification/review citations must exist in the ledger / current check run. | — |
| Impersonation | Rules require `authorUid == request.auth.uid`; ingestion re-checks active membership in the org. Storage objects bound to uploader via metadata. | — |
| Cross-tenant access | Every path is under `orgs/{orgId}`; rules check active membership; callables resolve role from server membership; demo sessions are derived from the caller's UID. Emulator tests. | Admin misconfiguration. |
| Disabled member submits queued work | Membership is re-read inside the ingestion transaction. | — |
| Event deletion / mutation | Clients cannot update/delete canonical events, staging envelopes, check runs, projections, handovers, decisions or Storage objects. | Privileged platform administrators can still alter data; `recordHash` aids detection, not prevention. |
| Replayed / duplicate writes | Stable `clientEventId` → `evt_{clientEventId}` created once in a transaction; asset revision increments once; processing status repaired on replay; callables use idempotency keys and revision preconditions. | Malicious clients can mint new IDs; rate limiting beyond `maxInstances` is not yet implemented. |
| Race-based premature close | `finalizeHandover` evaluates the guard inside its transaction against current asset revisions; stale projections block (`CONCURRENT_UPDATE`). | High-concurrency behaviour validated only in emulator tests. |
| Stale projection wins | Projector commits only if the asset revision is unchanged; check-run IDs are per revision + policy version. | — |
| AI misreads timestamps | Separate `observedAt` / `recordedAt`; unknown authority, missing time or implausible future time → uncertain → `UNKNOWN`. | User clocks can be wrong. |
| Malicious file upload | Storage rules: canonical path, JPEG/PNG only with matching extension, ≤ 5 MB, create-only; ingestion re-reads server-observed metadata. | No malware scanning or content sniffing in MVP. |
| Log leakage | Function logs record IDs, status and reason codes only — never note text, prompts or tokens. Unexpected errors return a generic message. | — |
| Cloud AI without permission | Out of backend scope (client-side Firebase AI Logic). Org docs carry `cloudAiPolicy: PER_ACTION_CONSENT` for the client to enforce. | Must be verified by the frontend privacy tests (TRD §17.4). |
| App Check bypass | Enforced on all callables outside the emulator; App Check is never treated as authorization. | Firestore/Storage App Check enforcement is a console setting to enable at deploy. |
