# HandoverOutcome

The handover footer shows two outcome cards side by side, so that transferring open work can never be mistaken for verified closure (FR-053).

## Variants
- **Transfer** (`mv-outcome--transfer`): dashed amber border, `arrows-exchange` icon, a secondary button. Its body text must say the equipment is not verified.
- **Close verified** (`mv-outcome--close`): solid green-line card, `check` icon, the primary button. It stays visible but disabled (`aria-disabled`) with the blocking reason while any asset isn't `RECORDED_VERIFIED`.

## Rules
- After a transfer, the handover status chip is `mv-chip--unknown` with the copy "Open work accepted". Never use green.
- Finalize needs the supervisor role. Other roles see the card with "Supervisor finalizes this handover."
- Stack the cards on mobile, with Transfer first.
