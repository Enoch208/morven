# Button

Buttons commit an action. The primary button is an ink fill with the cobalt arrow square, the system's signature.

## Variants
- **Primary** (`mv-btn mv-btn--primary` + `mv-btn__arrow`): one per view. Use it for the step that moves the work forward: Submit evidence, Record verification, Finalize. The square holds `arrow-up-right`, or `check` for finalize.
- **Secondary** (`mv-btn--secondary`): outlined with `line-control` (3:1). Use it for alternatives such as Request clarification or Reset demo.
- **Ghost** (`mv-btn--ghost`): cobalt text. Use it for navigation to a source record ("View source ↗").
- Sizes: `mv-btn--sm` (32px, inside rows), default (40px), `mv-btn--lg` (48px, mobile Capture).

## Rules
- Use sentence case and lead with the verb. Never "OK" or "Submit".
- **Keep disabled buttons visible.** Use `aria-disabled="true"` and not the `disabled` attribute, so the button stays focusable and its reason can be read. Always put the reason (`mv-btn-reason`) directly under the button and link it with `aria-describedby`.
- Never auto-retry a finalize after `CONCURRENT_UPDATE`. Show the error and let the person press the button again.
- The consumer provides the label, the icon choice and the click handler.
