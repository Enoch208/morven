# AssetRow

An asset row is one asset in a list card. It has a 64px minimum height and hairline dividers, and it is never a card nested in a card.

## Anatomy
Asset ID (Funnel Display 20) and name + criticality → severity mark (optional) → state chip. The whole row links to `/assets/[assetId]`.

## Rules
- Sort by severity, then recency.
- The chip shows `currentState`. The policy outcome lives on the asset page.
- On hover the row takes the `cobalt-50` wash. The focus ring wraps the whole row.
