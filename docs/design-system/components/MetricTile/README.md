# MetricTile

A metric tile is one count on Overview, in Funnel Display at 48px.

## Rules
- Only show numbers computed from documents you actually read (assets, actions, outbox). There are no estimates or demo-only figures.
- When nothing was measured, use `mv-metric__value--null` with words ("Not run yet", "Not measured"). Never 0.
- Use the fail colour only for the blocked count, and only when it is above zero.
- Each tile links to the filtered list it counts.
