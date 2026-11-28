# MORVEN threat model (backend)

Derived from TRD §14. Lists each threat, the mitigation actually implemented in this repo,
and what remains. MORVEN supports documentary review; it does not certify physical safety.

| Threat | Implemented mitigation | Residual risk |
|---|---|---|
| Prompt injection in a note | Notes are data. The engine reads only typed structured fields from authorized records and human-confirmed, source-exact claims; claims can only raise requirements. Tested (benchmark A06, unit tests). | Poor model candidates still need human review. |
| Client forges a completed test | Structured `bypassStatus`/`testResult` accepted only on inspection/test records from policy-qualified roles; author role is resolved server-side at ingestion. | An authorized person can still record a false test; this is not physical certification. |
| Untimed or skewed negative evidence hides a fault | Negative records with untrusted time make the requirement UNKNOWN unless server receipt proves they precede the satisfying evidence. Benchmark A07, unit S1a–d. | User clocks can still be wrong within the 5-minute skew tolerance. |
| Member erases inconvenient evidence via a correction | Only CORRECTION events supersede; they take effect only from the target's author, a verifier role, or with a CONFIRM_CORRECTION review by a verifier other than the correction's author. Benchmark C12, unit S2a–c, integration. | Collusion between a technician and a verifier. |
| Withdrawing a claim hides an open fault | Active negative evidence without a claim is still FAIL/UNKNOWN and outstanding at handover. Benchmark C04, unit S3a–b, integration. | — |
| History flooding pushes evidence out of the evaluated set | Projector fails closed above 2000 events per asset and logs an error; per-member daily staging cap. | A flood still blocks verification of that asset (fails safe, needs operator cleanup). |
| Client forges claims or citations | Spans must match `originalText` exactly; claim asset must equal the envelope asset; verification/review citations must exist in the ledger / current check run. | — |
| Impersonation | Rules require `authorUid == request.auth.uid`; ingestion re-checks active membership in the org. Attachment docs are bound to their uploader (`authorUid`), and ingestion rejects attachments whose uploader is not the event author. | — |
| Cross-tenant access | Every path is under `orgs/{orgId}`; rules check active membership; callables resolve role from server membership; demo sessions are derived from the caller's UID. Emulator tests. | Admin misconfiguration. |
| Disabled member submits queued work | Membership is re-read inside the ingestion transaction. | — |
| Event deletion / mutation | Clients cannot update/delete canonical events, staging envelopes, check runs, projections, handovers, decisions or attachment docs. | Privileged platform administrators can still alter data; `recordHash` aids detection, not prevention. |
| Replayed / duplicate writes | Stable `clientEventId` → `evt_{clientEventId}` created once in a transaction; asset revision increments once; processing status repaired on replay; callables use idempotency keys and revision preconditions. | A colliding `clientEventId` is rejected by payload-hash comparison. Per-member daily staging cap (500) and daily demo quotas; anonymous identities can still be minted, so App Check enforcement matters. |
| Race-based premature close | `finalizeHandover` evaluates the guard inside its transaction against current asset revisions; stale projections block (`CONCURRENT_UPDATE`). | High-concurrency behaviour validated only in emulator tests. |
| Stale projection wins | Projector commits only if the asset revision is unchanged; check-run IDs are per revision + policy version. | — |
| AI misreads timestamps | Separate `observedAt` / `recordedAt`; unknown authority, missing time or implausible future time → uncertain → `UNKNOWN`. | User clocks can be wrong. |
| Malicious file upload | Firestore rules: canonical path, JPEG/PNG only with matching extension, Bytes ≤ 900 KiB, exact fields, create-only; ingestion recomputes size/MD5 and checks magic bytes. | No malware scanning or full image decoding in MVP. |
| Log leakage | Function logs record IDs, status and reason codes only — never note text, prompts or tokens. Unexpected errors return a generic message. | — |
| Cloud AI without permission | Out of backend scope (client-side Firebase AI Logic). Org docs carry `cloudAiPolicy: PER_ACTION_CONSENT` for the client to enforce. | Must be verified by the frontend privacy tests (TRD §17.4). |
| App Check bypass | Enforced on every HTTP command unless `MORVEN_ENFORCE_APP_CHECK=false` (temporary, until the client sends tokens); never treated as authorization. | Firestore App Check enforcement is a console setting to enable at deploy. |
| Leaked service-account key | Held only in Vercel environment variables; never in the repo, logs or chat. | Anyone with Vercel project access can read it; rotate the key if a collaborator leaves. |
| Ingest/sweep abuse | Ingest requires active membership and only processes what is already staged (validated against its own author); sweep is lead+ and bounded; cron requires `CRON_SECRET`. | Vercel Hobby has no per-user rate limiting; Firestore quotas are the backstop. |
