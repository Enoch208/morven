# ConflictCallout

The conflict callout is the dark ink panel that appears when records disagree. It is the only ink surface in a normal page, so it always reads as "look here".

## Anatomy
Mono label in `fail-on-panel` with the alert icon and the explanation code in plain words → Funnel Display title stating the finding → one muted sentence → two source cells, each with time, author role, a verbatim quote and the event ID link.

## Rules
- Every source cell links to a real `evt_…`. Never show a conflict without both sources.
- Use it for `CLAIM_CONTRADICTED*`, `CONTEMPORANEOUS_CONFLICT` and `LATEST_EVIDENCE_VIOLATES_REQUIREMENT`. Missing evidence alone is a requirement row, not a callout.
- Use at most one callout per asset view. More conflicts go in a list inside the same panel.
