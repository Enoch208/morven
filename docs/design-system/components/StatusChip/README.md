# StatusChip

Status chips show what the deterministic policy engine decided. They are tinted, with an icon and a word, so they read correctly in grayscale.

## Mapping
| Value | Class | Icon | Copy |
|---|---|---|---|
| `FAIL` / `NEEDS_REVIEW` | `mv-chip--fail` | x | Fail · Needs review |
| `UNKNOWN` / `CLAIMED_RESTORED` | `mv-chip--unknown` | help | Unknown · Claimed, not verified |
| `PASS` / `ELIGIBLE_FOR_HUMAN_VERIFICATION` | `mv-chip--pass` | check | Pass · Eligible for verification |
| `RECORDED_VERIFIED` | `mv-chip--verified` (solid) | rosette check | Documentarily verified |
| `NOT_APPLICABLE` / `UNVERIFIED` | `mv-chip--na` | minus | Not applicable · Nothing claimed |

Severity marks (`mv-sev--critical|blocker|warning|info`) sit next to a chip and never replace it.

## Rules
- **Policy results only.** AI output uses `ProvenanceTag`, never a chip.
- Never write "Safe", "Restored" or "OK". Verified means *documentarily* verified.
- UNKNOWN is never green and never uses a tick.
- When a chip changes, announce the new state in a polite live region: "FACP-02 now Eligible for verification".
