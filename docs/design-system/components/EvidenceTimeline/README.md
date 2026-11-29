# EvidenceTimeline

The evidence timeline is the canonical ledger for one asset, ordered by `observedAt`. Mono times sit left of a hairline rail, with one node per event.

## Anatomy
Observed time (`HH:MM`) above the recorded time (`rec HH:MM`) → node → author role and source type (mono caps) → verbatim text with claim spans highlighted (`<mark>`) → row of chips, structured fields, provenance and the event link.

## Nodes
- Hollow cobalt circle: a claim
- Solid red square: failing evidence
- Solid green circle: passing evidence
- Dashed amber circle: inconclusive or untrusted time

## Rules
- The text is **verbatim** and never edited. Corrections appear as new entries, and the superseded entry gets `mv-tl--superseded` with a link to its replacement.
- Show the timezone once in the section header ("Times in WAT, +01:00").
- Claim spans highlight the exact `sourceSpan`. The tag beside the span says where the claim came from.
