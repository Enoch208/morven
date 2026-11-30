# MORVEN

**The Operational Truth Engine.**

MORVEN is an evidence-backed, hybrid AI application that helps maintenance teams capture frontline observations, spot conflicting or missing verification, and hand unresolved work over responsibly across shifts.

> **Safety boundary:** MORVEN supports documentary review. It does not certify physical equipment safety or replace required human inspections.

## Status

Early development for the Google / Devpost **#BuildHybridAI 2026** hackathon (deadline 30 November 2026, 23:00 WAT).

## Backend (this repo today)

The Firebase backend is implemented: append-only evidence ledger, idempotent ingestion,
deterministic Handover Checks, race-safe projections, human handover/verification commands,
security rules and a 50-case synthetic benchmark. The Web client is a separate workstream.

```bash
pnpm install
pnpm typecheck && pnpm test:unit   # unit, contract and benchmark tests
pnpm eval:rules                    # rule engine on the 50 frozen synthetic cases
pnpm test:rules                    # security rules in the Emulator Suite (Java 21)
pnpm test:integration              # end-to-end backend flow in the Emulator Suite (Java 21)
pnpm build:vercel                  # build the HTTP API for Vercel (Spark-plan hosting)
```

See [docs/BACKEND.md](docs/BACKEND.md) for the data model, ingestion contract, callable API and
the spec interpretations taken, plus [docs/TEST_MATRIX.md](docs/TEST_MATRIX.md) and
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Docs

- [Start here](docs/START_HERE.md): build order and scope-cutting rule
- [Product Requirements (PRD)](docs/MORVEN_PRD.md)
- [Technical Requirements (TRD)](docs/MORVEN_TRD.md)
- [Backend reference](docs/BACKEND.md)

## License

[MIT](LICENSE)
