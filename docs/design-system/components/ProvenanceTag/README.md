# ProvenanceTag

A provenance tag shows where an AI suggestion actually ran. It is a cobalt outline mono tag, kept apart from policy chips.

## Variants
- `mv-prov` + laptop icon → `ON_DEVICE`
- `mv-prov` + cloud icon → `IN_CLOUD` (only after a consent record exists for those exact event IDs)
- `mv-prov--human` → `HUMAN_ENTRY` (manual claims)
- `mv-prov--none` (dashed) → `NOT RUN`, or `UNAVAILABLE` with the real error

## Rules
- The value comes **only** from `result.response.inferenceSource`. Never infer it from `navigator.onLine` or from which button was pressed.
- Place the tag above or beside the AI text it describes, with the label "AI interpretation". Never put it inside a check result row.
- Diagnostics shows the pair: `Requested: … · Actual: …`.
