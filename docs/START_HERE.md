# MORVEN — PRD + TRD Documentation Pack

**Project:** MORVEN (formerly SHIFTNOTE)  
**Positioning:** The Operational Truth Engine  
**Release target:** Google / Devpost #BuildHybridAI 2026  
**Official deadline:** Monday, 30 November 2026, 23:00 WAT (GMT+1)  
**Internal team target:** 21:00 WAT  
**Specification status:** Ready for planning and implementation; no implementation is claimed to exist solely because it appears in these documents.

## Documents

- **[MORVEN_PRD.md](MORVEN_PRD.md):** product thesis, users, scope, UX specification, numbered functional requirements, acceptance tests, risk/impact, judging criteria and release calendar.
- **[MORVEN_TRD.md](MORVEN_TRD.md):** Web Firebase hybrid architecture, exact data contracts, inference consent/routing, policy engine, security reference patterns, offline processing, failure/retry algorithms, benchmark design, code examples, testing and engineering work breakdown.
- **[assets/](assets/)**: rendered PNG copies of the TRD's architecture diagrams. The `.md` files contain the Mermaid source, which GitHub renders inline.

## Immediate build order

1. **Verify genuine Gemini Nano through Firebase AI Logic on an available Chrome desktop.** Click to initialize the local model and record real `response.inferenceSource == ON_DEVICE` before promising local AI. Confirm the official Chrome flags, SDK version and App Check.
2. **Implement one full FACP-02 discrepancy.** Technician claim at 16:12, conflicting inspection at 16:18, a failed Handover Check and source-linked reasons. Use an authoritative deterministic policy result, not a model-generated “verified” status.
3. **Implement append-only canonical evidence and offline recovery.** Save a typed note in IndexedDB, reconnect, submit the same stable event ID, and show server acceptance without duplicates.
4. **Demonstrate cloud reconciliation with consent.** Use Firebase AI Logic `ONLY_IN_CLOUD` for selected records only and show the real `IN_CLOUD` source. Local-only actions never silently fall back to cloud.
5. **Complete human resolution and submission proof.** Incoming acknowledgment, explicit open-work transfer versus verified closure, 50 synthetic benchmark cases, security tests, public hosted app, open-source repo/license and public three-minute demo.

## Rule for cutting scope

Protect P0: real Web hybrid inference, trustworthy Handover Checks, source provenance, offline typed capture, human authorization and fully functional hosted demo. Cut optional Android before degrading the Web end-to-end workflow. Do not claim a supported Android platform unless genuine native Firebase AI Logic inference was tested on supported hardware.

## Public-facing statement

**MORVEN — The Operational Truth Engine.** An evidence-backed, hybrid AI application that helps maintenance teams capture frontline observations, identify conflicting or missing verification, and transfer unresolved work responsibly across shifts.

**Safety boundary:** MORVEN supports documentary review. It does not itself certify physical equipment safety or replace required human inspections.
