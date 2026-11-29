# Field

Form fields in Capture take a mono caption, then the control, then help or error text.

## Parts
- `mv-field__label`: mono caps caption. Include the timezone for any time field.
- `mv-input`: 40px, `line-control` border. Use `textarea.mv-input` for notes and `readonly` for the immutable source note (sunken fill).
- `mv-segment`: single-choice segmented control (record type, bypass ON/OFF/UNKNOWN, test PASS/FAIL/NOT_RUN). Selected = ink fill.
- `mv-field__help` / `mv-field__error`: linked with `aria-describedby`. Errors name the fix.

## Rules
- The draft saves to IndexedDB before any network call. Show SyncState under the submit button.
- Times and IDs use the mono class.
- Validate limits client-side (note 1–4000 chars, at most 4 images, each 900 KiB or less after compression) and explain them in help text.
