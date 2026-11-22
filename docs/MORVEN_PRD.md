# MORVEN

## Product Requirements Document (PRD)

**Operational truth, verified.**  
**Product:** MORVEN, formerly SHIFTNOTE  
**Category:** Hybrid AI operational intelligence / evidence-backed shift handover  
**Document version:** 1.0 · Build baseline  
**Prepared:** 22 November 2026  
**Target submission:** #BuildHybridAI 2026, 30 November 2026, 23:00 WAT (GMT+1)  
**Status:** Execution specification; implementation and empirical performance remain to be verified  
**Audience:** Product, engineering, design, QA, security, Devpost judges  
**Owner:** MORVEN founding team; named DRIs to be assigned in kickoff

> **One-sentence pitch:** MORVEN is an offline-capable operational truth engine that turns frontline observations into traceable evidence, detects missing or conflicting information, and prevents unresolved maintenance work from being silently marked complete at shift handover.

> **Naming note:** The original working concept was **SHIFTNOTE**. The official project and submission name is **MORVEN**. “Formerly SHIFTNOTE” is for internal continuity, not the public product tagline.

---

# 1. Executive decision and product thesis

### 1.1 The decision

Build **one deeply completed vertical workflow** for building maintenance teams, then demonstrate a second platform **only if true Firebase hybrid inference is validated early**. The core differentiator is **Handover Checks**: deterministic, evidence-referenced tests for whether a claimed asset state is supported by timely, appropriate observations and required verification actions. Generative AI extracts and explains candidate facts; it is **not** the source of authority for equipment status or safety approval.

### 1.2 The category we are creating

A conventional notes app remembers what someone said. A handover summarizer converts notes into a report. MORVEN maintains **what is claimed, what is observed, what remains unknown, and who must act next** across time. The long-term company thesis is an *operational system of record for the physical world*; the hackathon wedge is facilities-maintenance handovers.

### 1.3 Why this specific problem

Maintenance involves information transfers across people, time, devices and evidence types. A “repaired” message can coexist with an unresolved bypass, a photograph taken before the repair, or a missing test record. Incoming technicians need to know which statement is current and which checks remain outstanding. The UK Health and Safety Executive recommends structured handover, clear logs and cross-checks by incoming personnel; it identifies communication failures during maintenance handovers as a serious risk. See the source register at the end.

### 1.4 Differentiation

- **State, not just prose:** the unit of value is a verified asset state and its unresolved obligations, rather than an AI summary.
- **Event-time awareness:** distinguish when an incident happened from when evidence was uploaded; old evidence does not automatically overturn newer checks.
- **Cited and reversible conclusions:** every check links to contributing evidence; new evidence can reopen a prior review without modifying history.
- **Real hybrid architecture:** local inference on supported devices, optional consent-gated cloud reconciliation, and transparent reporting of where inference ran.
- **Human authority:** an operator may record decisions and acknowledge risk; AI never issues a safety certificate.

### 1.5 Design principles

1. **Prove it or label it unknown.** Absence of evidence never becomes an invented pass.
2. **No silent cloud transmission.** A local-only user never triggers implicit cloud fallback.
3. **Append, do not rewrite.** Corrections create new evidence events rather than erasing older ones.
4. **A useful product without AI.** Manual capture and human handovers remain usable on unsupported devices.
5. **One amazing workflow before many features.** The entire primary scenario must work live, without hardcoded AI results.
6. **Operationally honest language.** Use “needs review,” “recorded as verified” and “check passed”; never claim autonomous safety certification.

# 2. Goals, non-goals and success measures

### 2.1 Primary goal

Help an outgoing technician and an incoming supervisor transfer responsibility for three demonstration assets while making conflicting, stale and incomplete evidence unmistakable and actionable.

### 2.2 Product goals

- G-01: Capture a typed field note with optional JPEG/PNG evidence and associate it with the right asset and time.
- G-02: Extract structured candidate claims via Firebase AI Logic, locally where supported, with visible inference provenance.
- G-03: Run server-verifiable Handover Checks that identify open blockers and reasons linked to source events.
- G-04: Make the incoming shift explicitly acknowledge unresolved actions; require human approval to complete a handover.
- G-05: Continue capturing while offline on a prepared supported desktop device; reconcile on reconnect without duplicating events.
- G-06: Deliver a complete, testable, visually polished public demo and open-source project by the deadline.

### 2.3 Non-goals in the November MVP

- Replacing maintenance management systems, statutory inspections, industrial control systems or emergency procedures.
- Automatically changing plant equipment, issuing permits to work, or declaring equipment legally safe.
- Reliable offline audio transcription, offline video/PDF understanding, unrestricted background agents or autonomous work order execution.
- Custom-trained computer vision for fault detection or equipment model recognition.
- Enterprise SSO, paid plans, multi-company billing, broad marketplace integrations, localization or complex analytics.
- Building iOS unless a complete Web path and tested Android path are finished early.

### 2.4 Release success targets (targets, not observed results)

| Measure | MVP acceptance target | Measurement method |
|---|---|---|
| Critical handover scenario | Fully reproducible end-to-end without mocked AI outputs | Independent tester following script |
| Rule-engine correctness | 100% pass on hand-authored deterministic policy unit tests | CI test suite |
| Structured extraction validity | >= 95% of outputs parse and pass schema, with invalid output handled safely | 50-case evaluation corpus |
| Blocking discrepancy recall | >= 90% on labeled high-risk blocking cases (stretch target) | Labeled benchmark; publish actual figure |
| False-positive rate | <= 15% on normal or stale-evidence cases (stretch target) | Labeled benchmark; publish actual figure |
| Offline capture | A typed observation is saved and displayed with network disabled | Chrome device test |
| Local inference | One real on-device SDK response confirmed as ON_DEVICE | Screen recording plus diagnostics |
| Cloud processing | One real consented cloud SDK response confirmed as IN_CLOUD | Screen recording plus diagnostics |
| Provenance | 100% of displayed check reasons link to extant evidence IDs | Automated contract tests |
| Handover integrity | Cannot finalize a blocked handover through normal UI or server command | E2E + callable authorization tests |
| Accessibility | Critical flow keyboard navigable; labeled controls and readable states | Manual audit and automated checks |

Time-to-task targets (e.g., seconds to capture) must be measured on specified devices. Do not state performance improvements without a baseline or evidence.

### 2.5 North-star and supporting metrics

**North-star candidate:** percentage of significant unresolved handover items explicitly seen and acknowledged by the incoming shift. Supporting: captured observations per shift, % with evidence links, median time from a discrepancy flag to acknowledgment, unverified claims per handover, false-positive rate and actual on-device versus cloud inference share. In hackathon materials, report only metrics from the synthetic evaluation or clearly labeled pilot feedback.

# 3. Customers, personas and jobs-to-be-done

### 3.1 Beachhead market

Small-to-mid-size building operations teams responsible for commercial property maintenance: fire alarm control panels, access-control doors, backup generators, power distribution and other assets with handover-critical procedures. This is a demonstration market choice, not proof of market demand.

### 3.2 Primary personas

**P1 — Outgoing maintenance technician (creator).** Works under time pressure, may have weak connectivity, and wants to record what happened without filling a long form. Jobs: attach an observation; identify equipment; state what was done; preserve proof; hand over exceptions.

**P2 — Incoming shift lead (reviewer).** Needs an accurate starting picture and the ability to challenge claims, inspect source evidence, and take responsibility for open tasks. Jobs: see blockers first; compare versions; ask for clarification; acknowledge accepted work and unresolved actions.

**P3 — Facilities/operations supervisor (accountable owner).** Needs visibility into recurring unresolved issues and whether required checks occurred before closure. Jobs: enforce agreed policy; audit provenance; reopen questionable decisions; avoid unowned risks.

**P4 — Admin/test operator (demo setup).** Seeds a safe synthetic building, provisions team access, manages rule templates, and shares a controlled demo environment with judges.

### 3.3 Jobs-to-be-done

- “When my shift ends while work is unfinished, help the next team understand exactly what has been done, what remains unresolved, and what proof exists.”
- “When two records disagree, show me the conflicting statements, their times, their source types, and why one has not resolved the other.”
- “When I am offline, let me continue capturing and processing supported observations without pretending they have already reached my team.”
- “When someone attempts to mark an issue complete, make missing required tests or approvals impossible to overlook.”

# 4. Scope and release tiers

| Tier | Feature set | Ship rule |
|---|---|---|
| P0 — indispensable | Auth/demo access, asset register, typed note capture, image attachment, Firebase AI Logic hybrid text extraction, evidence ledger, deterministic checks, supervisor review, handover acknowledgment, offline typed capture, sync state, citations, test/demo | All must work for the primary Web scenario |
| P1 — high value | Local JPEG/PNG interpretation where supported, enhanced analytics, Android companion on supported hardware | Add only when P0 is stable; cross-record cloud reconciliation is P0 and must be demonstrated |
| P2 — future | Speech transcription, PDF work orders, sensors/IoT, QR scan, integrations, image defect recognition, native iOS, predictive risk analytics | Document roadmap; do not present as shipped |

**Platform gate:** The Web platform is the release baseline. Android enters the submission only after verified, real on-device Firebase AI Logic inference on an available device, using native SDK calls, and full parity for one capture-to-handover path. Otherwise submit an exceptional Web-only application.

# 5. End-to-end canonical scenario

**Site:** North Quay Commercial Building (fictional). **Assets:** FACP-02 fire alarm panel, GEN-01 backup generator, DOOR-04 access-controlled fire door. **Shift:** outgoing technician to incoming shift lead. All records are synthetic and visibly labeled as such.

1. **16:12 — Claim:** Outgoing technician enters “FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.” This becomes an assertion with `observedAt=16:12`; it is *not* a verified restoration.
2. **16:18 — Evidence:** An inspection note records “Zone 3 bypass still enabled; no successful restoration test recorded.” MORVEN associates the note with FACP-02 and cites the source event.
3. **Cross-check:** Policy `FIRE_PANEL_RESTORE_V1` requires a recorded bypass-off confirmation and a successful test after the repair claim. One condition fails and one is unknown. The asset is **NEEDS REVIEW**, not “safe” or “restored.”
4. **Hybrid explanation:** A device-supported local model extracts fields from the first note. When allowed, a cloud model synthesizes the conflicting records into a concise explanation; the deterministic engine, not the cloud response, decides which checks pass.
5. **Incoming review:** The incoming lead opens the failed check, sees the two source events and times, and acknowledges an assigned verification action. Approval of the *handover with open work* can occur only under explicit policy; **asset verification** remains blocked.
6. **16:35 — Corrective evidence:** A technician records the bypass disabled and a subsequent successful restoration test. The server recomputes the asset state. The check may pass, contingent on exact policy conditions; the review history remains immutable.
7. **Handover:** The shift lead records final acknowledgment. Dashboard shows resolved items, outstanding items, decisions, and a read-only evidence timeline.

**Temporal edge case:** A photo uploaded at 18:00 but captured at 14:00 must not automatically contradict an inspection conducted at 16:35. MORVEN compares `observedAt` (if trusted) with `recordedAt`; uncertain timestamps are labeled unknown. A file’s camera metadata is not unconditionally trusted.

# 6. Detailed functional requirements

The acceptance criteria are normative. A requirement is complete only when its acceptance tests pass using an actual deployed instance or a reproducible local emulator.

### 6.1 Identity, organization and demo tenancy

**FR-001 — Authentication and roles [P0].** Users access MORVEN via Firebase Authentication and join an organization with roles `TECHNICIAN`, `SHIFT_LEAD`, `SUPERVISOR` or `ADMIN`. Demo judges can use a seeded test account or safe guest demo without receiving administrative production access. **Acceptance:** role-specific actions are enforced in UI *and* backend; unauthenticated writes fail.

**FR-002 — Demo data banner [P0].** All seeded records, screenshots and guided examples are labeled “Synthetic demo data.” **Acceptance:** no reasonable observer would interpret them as verified real incidents or customer testimonials.

**FR-003 — Organization isolation [P0].** A member of organization A cannot read or write organization B’s assets, evidence, checks or handovers. **Acceptance:** cross-tenant emulator tests fail closed.

### 6.2 Asset registry and shift context

**FR-010 — Asset identity [P0].** Each asset has stable ID, name, type, site, location/zone, accountable team, criticality level and policy template. **Acceptance:** all incoming evidence resolves to an existing asset; an ambiguous mention requires a manual choice.

**FR-011 — Asset summary [P0].** The asset page shows latest projected status, unresolved blocker count, evidence list, last verification state and pending human actions. **Acceptance:** data sources and timestamps are visible and linked.

**FR-012 — Shift context [P0].** A handover has outgoing shift, incoming shift, status, time window, participants and linked asset set. **Acceptance:** viewing a handover reveals the included assets and unresolved actions.

### 6.3 Capture and provenance

**FR-020 — Structured capture [P0].** A technician can enter a typed note, choose asset and observation time, set note classification, and submit. **Acceptance:** original note is retained verbatim; parsed claims are stored separately.

**FR-021 — Image evidence [P0].** A technician can attach one or more JPEG/PNG images as evidence subject to size limits; a photo never counts as a successful equipment test by itself. **Acceptance:** files show local/uploaded status and are associated with source event IDs.

**FR-022 — Immutable source record [P0].** Once synchronized, source text, author, timestamps, and evidence references cannot be silently overwritten or deleted. Corrections are new superseding events. **Acceptance:** client update/delete attempts fail and the UI exposes supersession links.

**FR-023 — Offline drafts [P0].** User can create text observations and save attachments offline after initial app setup. Drafts and queued events have clear sync labels: `LOCAL_ONLY`, `QUEUED`, `UPLOADING`, `STORED`, `PROCESSED`, `REJECTED`. **Acceptance:** no “processed” badge is shown before canonical server acceptance.

**FR-024 — Timestamps [P0].** Show both “observed” and “recorded” time; display clock confidence and timezone. **Acceptance:** a late-uploaded historical photograph is not treated as a new observation solely because it was uploaded later.

### 6.4 Hybrid AI extraction and cloud boundaries

**FR-030 — Local claim extraction [P0].** On supported prepared desktop Chrome, use the Firebase AI Logic hybrid SDK to extract asset ID, claim type, proposed state, observation time if stated, actionable items and exact source spans from typed text. **Acceptance:** actual on-device SDK call occurs and output passes validation; unsupported hardware gets an honest fallback state.

**FR-031 — Inference provenance [P0].** A completed inference shows actual `ON_DEVICE` or `IN_CLOUD` when reported by the SDK, plus operation type, timestamp and model configuration version. **Acceptance:** a “local” label cannot be shown for a cloud result.

**FR-032 — Explicit cloud permission [P0].** Where organization/user policy disallows cloud AI, MORVEN uses local-only mode and never permits automatic cloud fallback. A separate consented action may permit cloud processing of specified selected data. **Acceptance:** refusal and offline states never transmit protected content to cloud inference.

**FR-033 — Model robustness [P0].** Invalid JSON, missing fields, hallucinated evidence IDs and low-confidence asset mapping produce a reviewable draft, not an accepted fact. **Acceptance:** intentionally malformed responses cannot mark an asset verified.

**FR-034 — Cross-record cloud synthesis [P0].** With permission, cloud AI can summarize multiple records, surface candidate discrepancies and cite source IDs. **Acceptance:** every citation resolves to an actual record; generated suggestions never bypass deterministic rules.

**FR-035 — Local image extraction [P1].** Supported Chrome hardware may process a JPEG/PNG alongside text using the hybrid SDK. **Acceptance:** device-side mode is demonstrated only where actual output confirms local execution; otherwise show a supported fallback or disable.

### 6.5 Handover Checks — flagship feature

**FR-040 — Policy-driven evaluation [P0].** Rules evaluate a typed asset state against timely evidence. Output: `PASS`, `FAIL`, `UNKNOWN` or `NOT_APPLICABLE`, with a severity and evidence IDs. **Acceptance:** same validated input and rule version yield the same result.

**FR-041 — Restoration rule [P0].** For a fire alarm panel, a “restored” claim cannot pass without subsequent recorded bypass-off confirmation and successful functional test. **Acceptance:** a completion claim alone fails/unknowns required conditions; only appropriate later evidence can satisfy them.

**FR-042 — Temporal reconciliation [P0].** Compare event observation times, recording times, validity windows and provenance class. **Acceptance:** a pre-repair photo does not alone overturn a later valid test; two conflicting contemporaneous records are flagged for review.

**FR-043 — Explainability [P0].** Every failed or unknown check exposes plain-language explanation, required condition and references to source events. **Acceptance:** clicking a source takes the user to original text/photo and metadata, never an invented record.

**FR-044 — Reopening [P1].** New relevant evidence can invalidate a prior check run, trigger a new evaluation and change the asset’s current review state. **Acceptance:** previous results remain visible with `SUPERSEDED` flag and timestamps.

**FR-045 — No AI-only approval [P0].** AI can propose interpretation; it cannot independently create a verified test or authorize handover completion. **Acceptance:** changing AI text cannot change canonical check status without valid underlying events.

### 6.6 Reviews, acknowledgment and audit

**FR-050 — Review queue [P0].** Supervisors see grouped blocked, unknown, action-needed and recently resolved assets. **Acceptance:** sorting by severity, recency and owner functions; blocked items never disappear on model failure.

**FR-051 — Human review [P0].** Reviewer can confirm a correction, request clarification, assign an action or challenge a proposed extraction. **Acceptance:** every decision records actor, time, reasons, prior state and supporting evidence.

**FR-052 — Handover acknowledgment [P0].** Incoming reviewer acknowledges each open action or the complete open-action set as permitted by policy; the system records named owner. **Acceptance:** no open action is silently assigned to no one.

**FR-053 — Distinct completion states [P0].** Distinguish `ACKNOWLEDGED_WITH_OPEN_ACTIONS` from `ALL_CHECKS_PASS` and `HANDOVER_FINALIZED`. **Acceptance:** accepting responsibility for an issue never silently verifies the equipment.

**FR-054 — Export/audit view [P1].** Present a printable or copyable handover record listing current state, blockers, acknowledgment, versioned checks and evidence references. **Acceptance:** export clearly labels unverified or synthetic data.

### 6.7 Reliability and accessibility

**FR-060 — Sync robustness [P0].** Retry-safe event IDs avoid duplicates after intermittent connectivity. **Acceptance:** retried submission creates one logical source event and one accepted acknowledgment.

**FR-061 — Failure transparency [P0].** Show specific states for no local model, model downloading, offline cloud request, invalid AI extraction, unsynced images and server check pending. **Acceptance:** never show a fabricated successful check or a blank screen in these cases.

**FR-062 — Keyboard and mobile-responsive UI [P0].** Main Web screens have accessible focus, named buttons, non-color status indicators and responsive layout. **Acceptance:** critical operations work by keyboard; status distinctions remain understandable in grayscale.

# 7. Information architecture and screen specifications

### 7.1 Navigation

- **Overview:** site health overview, critical unresolved checks, next handovers, recently changed assets.
- **Handover workspace:** outgoing and incoming participants, checklist progress, action ownership, finalization.
- **Assets:** browse and drill into a single asset with evidence timeline, state, policy and check history.
- **Capture:** lightweight entry screen, auto/selected asset, add note and optional photo, review extracted fields.
- **Review queue:** discrepancy cards with links to evidence, timestamps, cause and action workflow.
- **Settings/diagnostics:** capability detection, local model preparation, privacy consent, sync queue and demo instructions.

### 7.2 Screen 1 — Overview

**Goal:** answer in five seconds: “What needs attention before handover?” Components: workspace/site selector; top-level metrics (blocked / unknown / open actions); critical cards; recent activity; active shift card; sync and inference badges. **Zero state:** one explicit “Load sample building” path for demo only. **Never:** generic metrics without underlying records.

### 7.3 Screen 2 — Capture drawer / full-screen form

Fields: asset search, observed time, note body, attachment picker, classification (“observation,” “repair claim,” “inspection,” “functional test”), cloud permission indicator, save. After a local AI extraction, show **Source note** (immutable after submit) and **Suggested fields** (editable before submit) side-by-side. Ambiguous asset mapping requires selection. Support skip-AI manual mode.

**Microcopy:** “Extracted locally on this device” only when reported by SDK; “Cloud processing permitted for this item” when explicitly opted in; “Stored on this device, not yet synchronized” for local drafts.

### 7.4 Screen 3 — Asset truth view

Left: current review state, unresolved conditions, next actions. Center: timeline ordered by observed time, with recorded/uploaded times accessible. Right: active Handover Checks grouped by pass/fail/unknown, evidence citations and one-click “inspect reasoning.” Separate **AI interpretation** badge from **policy check result** badge.

### 7.5 Screen 4 — Discrepancy resolution

Side-by-side evidence cards; field-by-field conflict summary; event times, source class, attachments and supersession indicators; policy explanation; actions **Request verification**, **Attach correcting evidence**, **Assign follow-up**, **Dismiss candidate as not applicable** (requires reason) and **Escalate**. Dismissal must not erase mandatory failing rules.

### 7.6 Screen 5 — Handover workspace

Header: shifts, participants, time window and acknowledgment status. Body: a checklist of open actions, asset check status, responsible incoming owner and proof. Footer: **Acknowledge open work** (allowed with unresolved items, explicitly labeled) versus **Finalize all checks passed** (disabled if mandatory blockers remain). Show detailed explanation when blocked.

### 7.7 Screen 6 — Hybrid diagnostics

A dedicated judge-friendly panel displaying browser/platform, model capability (`READY`, `DOWNLOADING`, `UNAVAILABLE`, `UNKNOWN`), currently selected consent mode, actual inference source of last request, sync queue depth and last successful synchronization. Never expose raw authentication tokens or private prompts.

# 8. State and interaction contracts

### 8.1 Core display states

| Domain | State | Meaning |
|---|---|---|
| Evidence | `LOCAL_ONLY` | Exists on device, not yet accepted by server |
| Evidence | `QUEUED` | Locally queued and waiting for network / credentials |
| Evidence | `UPLOADING` | Sending the required attachments and staging record |
| Evidence | `STORED` | Submitted to server staging, not yet canonically accepted |
| Evidence | `PROCESSED` | Accepted in canonical ledger; event ID and server time confirmed |
| Evidence | `REJECTED` | Denied or invalid; user must inspect and retry/correct |
| Check | `PASS` | Policy condition met by applicable evidence |
| Check | `FAIL` | Direct evidence demonstrates a violated condition |
| Check | `UNKNOWN` | Required proof is missing or not sufficiently trustworthy |
| Check | `NOT_APPLICABLE` | Policy does not apply to this asset/state |
| Handover | `DRAFT` / `UNDER_REVIEW` | Not acknowledged/finalized |
| Handover | `ACKNOWLEDGED_WITH_OPEN_ACTIONS` | Incoming owner accepted outstanding responsibility |
| Handover | `FINALIZED` | Required policy checks met and human approval recorded |

**Product language rule:** `UNKNOWN` is not equivalent to `PASS`; `ACKNOWLEDGED_WITH_OPEN_ACTIONS` is not equivalent to `FINALIZED` or equipment being physically safe.

### 8.2 Service state narratives

- **No internet + prepared local model:** capture, extract locally, queue event; no cloud call.
- **No internet + no prepared local model:** capture manually, queue event; tell user AI processing is unavailable.
- **Internet + no local model + cloud consent:** process through Firebase AI Logic cloud with actual source marked `IN_CLOUD`.
- **Internet + no local model + no consent:** manual capture only, never silent cloud fallback.
- **Local model initializing:** show progress and safe manual path; first download may require significant time and network.
- **Server unavailable:** draft and local display remain usable; do not pretend canonical checks or handover finalization succeeded.
- **Conflicting evidence:** show check result and human review, never auto-delete or replace competing observations.

# 9. Trust, privacy and responsible operation

### 9.1 Consent model

- Explicitly separate **local processing** from **sharing selected data with Gemini cloud models**.
- Default sample workspace may use synthetic public demonstration data, but consent behavior must still be real.
- A cloud-required action presents data scope and asks permission before inference; consent stored with version and actor.
- If cloud permission is false, client uses `ONLY_ON_DEVICE`, never `PREFER_ON_DEVICE` because that mode can automatically fall back to cloud.
- Do not upload private evidence *to Firebase storage* while presenting a “fully local” mode as though it implied zero sync. Storage sync and model inference are distinct disclosures.

### 9.2 Boundaries and integrity

- User input, OCR-like text extracted from images and LLM output are untrusted inputs.
- Evidence is a recorded assertion, not incontrovertible physical truth. Provenance must make the basis visible.
- The app is decision support, not a substitute for site regulations, inspections or professional authorization.
- No raw real customer/personnel records in the public demo or GitHub repository.
- Requests to cloud AI should be minimized to source records needed for the task, with explicit selection and permission.

# 10. Benchmarks, user research and validation

### 10.1 Synthetic evaluation corpus

Build **50 manually labeled cases** across one coherent asset ontology:

| Category | N | Expected decision focus |
|---|---:|---|
| Contradictory asset status | 12 | Cross-source conflict at comparable times |
| Missing required test/verification | 10 | `UNKNOWN` rather than fabricated pass |
| Stale / out-of-order evidence | 10 | Proper event-time handling |
| Consistent evidence | 10 | Avoid false alarms |
| Ambiguous / partial observations | 8 | Ask for clarification or preserve unknown |

For each case store: case ID, asset type, input source events, timestamps, expected normalized claims, expected Handover Check results and severity, expected citations, and a short rationale. Publish test corpus/license in repo; explicitly mark synthetic.

### 10.2 Evaluations

- **AI extraction:** schema-validity, asset ID accuracy, action/claim recall and hallucinated citation rate, broken down by `ON_DEVICE`/`IN_CLOUD` where possible.
- **Rules:** exact expected outcome match; do not permit any observed false `PASS` on mandatory blocker tests.
- **End-to-end:** time from note submission to displayed explanation and handover action, tested on specified device/network.
- **Human validation:** ideally 3–5 short usability sessions with maintenance/technical workers or close domain proxies. If no such interviews occur, say so; do not invent endorsements.
- **Ablation:** demonstrate that an AI summary alone might say “cleared,” while Handover Checks still reject the unverified state; do not claim comparative superiority without test evidence.

### 10.3 Usability script

Ask a tester to (a) locate current blocked assets, (b) submit a record offline, (c) inspect which evidence caused a check to fail, (d) resolve or acknowledge outstanding work, and (e) explain whether the asset is verified. Record task success and confusion points, not only praise.

# 11. Judge-facing differentiation matrix

The hackathon rules describe **four equally weighted criteria (1–5 each)**. These are our designed evidence packages, not predictions of scores.

| Criterion | Proof we intend to submit | Failure that would weaken score |
|---|---|---|
| Technological implementation | Genuine Firebase hybrid calls, inference source proof, offline behavior, policy tests, idempotent data flow, App Check | Fake offline mode, hardcoded results, missing runtime calls |
| Design | Seamless technician-to-supervisor workflow; clear blocked/unknown distinctions; polished states and accessible layout | Fragmented pages, confusing badges, unusable demo account |
| Potential impact | Narrow facilities-maintenance scenario, HSE context, measurable risk detection, transparent limits, tester feedback | Generic “saves time” claims without evidence |
| Quality of idea | Operational state verification with temporal evidence and human checkpoints, rather than an AI note summarizer | Differentiation based only on summarization or broad feature count |

**Tie-break awareness:** Technological Implementation is the first criterion in the official tie-break order. This prioritizes a real on-device demonstration and working verification engine ahead of decorative features.

# 12. Launch/demo requirements

### 12.1 Judge-ready trial

- Hosted URL with stable uptime and a quick-start account or safe public demonstration mode.
- Synthetic scenario that can be reset without corrupting others’ data; per-session or per-user demo namespace.
- One clearly visible local inference, one consented cloud inference, one discrepancy check and one human handover action.
- Capability panel that proves `ON_DEVICE` versus `IN_CLOUD` from real SDK results.
- No misleading performance numbers, user testimonials, safety claims or unsupported platform claims.

### 12.2 Three-minute YouTube video storyboard

| Timestamp | Content | Judge takeaway |
|---|---|---|
| 0:00–0:18 | One line of problem + the contradictory fire panel claim | Problem is immediate and concrete |
| 0:18–0:52 | Capture typed note and extract locally; show source | On-device AI is real |
| 0:52–1:22 | Disconnect and create another note; show queue | Offline functionality is real |
| 1:22–1:55 | Reconnect, consent to cloud reconciliation, reveal failed check | Hybrid AI and deterministic verification |
| 1:55–2:30 | Inspect citations, attach follow-up and handover acknowledgment | Complete end-to-end product |
| 2:30–3:00 | Evaluation results, repo, optional Android proof | Engineering maturity and impact |

All footage must be genuine application execution and clearly identify any prerecorded portion. Final video must be public on YouTube, in English or subtitled, and no more than three minutes for evaluated content.

### 12.3 Submission completion checklist

- Public GitHub/GitLab repository, complete source and setup, visible open-source `LICENSE` (Apache-2.0 recommended).
- Firebase AI Logic imported and **actually called** in runtime code, documented and reproducible.
- Proper Firebase App Check setup; debug tokens private; production/demo credentials protected.
- Hosted testable app, YouTube video, team roster, problem/solution details and platform choice.
- Explicit declaration of new work built during the contest if reusing previous code.
- Synthetic-only data and permissioned assets; project available free during judging.
- Final submission completed before **30 Nov 2026, 23:00 WAT**; avoid a last-minute submission.

# 13. Delivery schedule and team ownership

| Date (WAT) | Product/design output | Engineering exit gate |
|---|---|---|
| Nov 22 | Scope lock, UX map, 1 flagship scenario, decision log | Repo, Firebase project, test device inventory |
| Nov 23 | Screen wireframes and claim schema | First real on-device Firebase AI Logic response; App Check |
| Nov 24 | Asset, capture, timeline screens | Event persistence, offline draft, unit tests; Android go/no-go |
| Nov 25 | Review/handovers UX | Deterministic policy engine + citation-linked checks |
| Nov 26 | Cloud permission and diagnostics | Consented cloud path + re-evaluation + security rules |
| Nov 27 | UX polish and full sample experience | Deployed E2E flow; optional Android demonstration |
| Nov 28 | User test and copy pass | 50-case benchmark, chaos tests, accessibility QA |
| Nov 29 | Demo narrative, submission copy | 3-min screen recording, README, license, smoke tests |
| Nov 30 | Final screenshot and link verification | Submit early; no new risky features |

**Workstream A (product + frontend):** screens, copy, demo script, feedback. **Workstream B (AI + verification):** Firebase SDK integration, schemas, prompts, policy engine and benchmark. **Workstream C (data + reliability):** Firestore rules, Cloud Functions, offline sync, CI, hosting and Devpost delivery. One person is nominated release owner; specific names are to be confirmed at kickoff.

### 13.1 Scope sacrifice order if time compresses

Cut in this order: general integrations → extra assets beyond the three demo assets → image understanding beyond attachment storage → analytics beyond basic counts → Android if its gate fails → cosmetic animations. **Do not cut:** real Firebase inference, core Handover Checks, provenance, human acknowledgment, security, working demo or submission materials.

# 14. Decision log, assumptions and risks

| ID | Decision / risk | Current policy | Owner/action |
|---|---|---|---|
| D-01 | Product name | MORVEN; formerly SHIFTNOTE | All team materials update |
| D-02 | Primary platform | Web with supported desktop Chrome | Validate device on Nov 23 |
| D-03 | Android | Conditional native companion; not a WebView shortcut | Go/no-go Nov 24 |
| D-04 | Hybrid permission | Local-only if no cloud consent; no implicit fallback | Implement and test |
| D-05 | Canonical asset state | Deterministic server rules, not LLM output | Rule-engine owner |
| D-06 | Evidence | Immutable source; corrections appended | Firestore/server owner |
| D-07 | Audio/PDF | Not part of offline MVP | Clearly disclose |
| R-01 | Model downloads/hardware | Prepare supported hardware in advance | Device owner |
| R-02 | Experimental SDK change | Pin tested dependencies; feature flag secondary platform | Tech owner |
| R-03 | Cold-start/Cloud quota | Warm demo only after disclosure; manual fallback, monitoring | Release owner |
| R-04 | Overly broad scope | Prioritize single outstanding flow | All DRIs |
| R-05 | Misleading safety claims | Human-in-the-loop and “recorded verified” language | Product owner |

### 14.1 Open questions resolved by defaults for immediate development

- **Real organization access?** Use synthetic demo tenancy; do not wait for enterprise accounts.
- **Actual workflow standard?** Use explicitly documented *demo policies*, not authoritative regulatory rules.
- **Who approves?** `SHIFT_LEAD` may acknowledge open actions, `SUPERVISOR` may finalize when checks pass; administrators can manage policies but cannot invent evidence.
- **When to call cloud?** Only when online, selected data are consented, and the action benefits from cross-record reconciliation.
- **What if model is absent?** Preserve full manual capture, show honest unavailability, and continue core workflow.

# 15. Release acceptance / definition of done

A release candidate passes only if all of these hold:

1. A judge can reach the hosted application and identify the synthetic scenario without outside instructions.
2. A note can be captured, locally inferred on supported hardware, schema-validated and retained with original source text.
3. The canonical fire-panel scenario produces a linked, explainable blocking check.
4. The check cannot be transformed into `PASS` by a free-form AI response or UI bypass.
5. A new appropriately timed verification event can change the current result while preserving previous history.
6. Offline typed capture is visibly queued and later synchronized without duplicates.
7. The explicit cloud consent gate, genuine inference-source telemetry and App Check are working.
8. The handover acknowledgment/finalization semantics are distinct and enforced on the server.
9. Security rules, core unit tests and one complete browser E2E test pass.
10. Repo, documentation, license, demo video and Devpost entry satisfy official requirements.

# 16. Source register and documentation

References are cited for product rationale and technical contest constraints, **not** as claims that the prototype is certified safe or validated by third parties. Retrieved/checked on 22 November 2026.

1. Google / Devpost, *#BuildHybridAI 2026 — Official Rules*: https://firebasehybridaihackathon.devpost.com/rules
2. Devpost, *#BuildHybridAI 2026 Overview*: https://firebasehybridaihackathon.devpost.com/
3. Firebase, *Build hybrid experiences in Web apps*: https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
4. Firebase, *Configuration options for hybrid Web apps*: https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options
5. Firebase, *Generate structured output for hybrid Web apps*: https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output
6. Firebase, *Firebase AI Logic App Check*: https://firebase.google.com/docs/ai-logic/app-check
7. UK Health and Safety Executive, *Shift handover*: https://www.hse.gov.uk/humanfactors/topics/shift-handover.htm
8. Firebase, *Cloud Firestore offline persistence*: https://firebase.google.com/docs/firestore/manage-data/enable-offline
9. Firebase, *Android hybrid inference*: https://firebase.google.com/docs/ai-logic/hybrid/android/get-started

---

**Approved concept in one line:** MORVEN is the evidence-backed operational truth engine that lets maintenance teams capture what they observed, test what they claim, and hand over what remains unresolved—with real, consent-aware hybrid Firebase AI inference.
