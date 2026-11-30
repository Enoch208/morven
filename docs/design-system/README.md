# MORVEN

**The Operational Truth Engine.** MORVEN helps maintenance teams hand over work safely between shifts. Technicians record what they observed. MORVEN keeps every record as an unchangeable, source-linked entry. A deterministic policy engine then checks each claim against the evidence, and an asset stays blocked until qualifying evidence exists and a named person verifies it.

This design system borrows its structure from an editorial, technical marketing aesthetic (tight grotesk headlines, mono section labels, hairline cards) and applies it to a working tool: a pure white page, black ink and a single cobalt accent. Every visual decision serves one rule. **Never let something look more certain than the records say it is.**

> MORVEN supports documentary review. It does not certify physical equipment safety or replace required human inspections.

---

## Using this system

- **Fonts** (all free on Google Fonts): Funnel Display for headings and numbers, Funnel Sans for UI and body text, Geist Mono for labels, times and IDs. Load them with:
  `https://fonts.googleapis.com/css2?family=Funnel+Display:wght@500;600&family=Funnel+Sans:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap`
- **Tokens** are CSS custom properties named after `tokens.json` entries, for example `var(--ink)`, `var(--cobalt-600)`, `var(--space-3)` and `var(--radius-lg)`. Never paste raw hex values into components.
- **Components** are plain CSS classes prefixed `mv-` in `components/bundle.css`, each with a live preview and a guideline. The Web app (Next.js, `apps/web`) wraps them in React components with the same names.
- **Icons**: Tabler Icons, *outline* style only, 1.5px stroke, 16px inline and 20px in buttons. See Iconography.

---

## Voice and content

MORVEN speaks like a careful shift supervisor. It is plain and specific, and it never sounds reassuring when it shouldn't.

| Do | Don't |
|---|---|
| "Claimed, not verified" | "Restored" |
| "Documentarily verified by Shift lead · 16:52" | "Safe" / "All good" |
| "Open action accepted. Equipment not verified." | "Handover complete" (when open work was transferred) |
| "No qualifying test recorded after the 16:12 claim." | "Something's missing" |
| "Not measured" | "0" / "—" for a metric nobody recorded |
| "Sent to cloud model with your consent: evt_claim, evt_inspection" | "AI analysed your data" |

Rules:

- **State the evidence, then the consequence.** "Inspection at 16:18 shows bypass ON. FACP-02 can't count as restored."
- **Name people and roles.** Every decision shows who made it and in what role.
- **Sentence case** for buttons and headings. **UPPERCASE only in mono labels** (`[02] CURRENT CHECKS`).
- **Show `null` as null.** Write "Not recorded", "Not run" or "Unknown", and never invent a value.
- Keep the user's original note **verbatim** and visually separate from anything AI suggested.
- Write all times as `HH:MM` with the offset available (`16:18 +01:00 WAT`), and show both *observed* and *recorded* times.

---

## Visual foundations

### Colour

The palette is **white paper, ink, cobalt**, plus three status families. Colour carries meaning only through the status families. Cobalt marks interaction and provenance, never an outcome.

| Role | Tokens | Rule |
|---|---|---|
| Ground | `paper`, `paper-raised`, `paper-sunken` | Page is `paper` (pure white), cards `paper-raised` (white, separated by `line` + `shadow-card`), wells `paper-sunken` (neutral grey). |
| Text | `ink`, `ink-secondary`, `ink-muted` | Three tiers only. `ink-muted` is the floor; nothing lighter for text. |
| Lines | `line`, `line-strong`, `line-control` | Hairlines are decorative; controls need `line-control` (3:1). |
| Accent | `cobalt-500` (fills), `cobalt-600` (text), `cobalt-on-ink` | `cobalt-500` is never text on paper. One accent per view. |
| Panels | `panel`, `panel-line`, `panel-text`, `panel-muted` | Ink panels hold conflicts and diagnostics. Status uses the `*-on-panel` tokens. |
| Hero glow | `glow-500`, `glow-300` | Dodger blue, used **only** by the animated pixel field in the homepage hero, on an `ink` ground. Never text, controls or status; cobalt stays the interaction accent. |
| Status | `fail-*`, `unknown-*`, `pass-*`, `na-*` | Each status has `-bg`, `-line`, `-text` (chips) and `-solid` (marks on paper). |

**Status is never colour alone.** Every status carries an icon *and* a word: ✕ Fail, ? Unknown, ✓ Pass, – Not applicable. Tested in grayscale.

**UNKNOWN never looks like PASS.** Unknown uses amber, and its icon is a question mark, never a tick.

| Outcome / state | Chip family | Copy |
|---|---|---|
| `FAIL`, `NEEDS_REVIEW` | fail | "Fail" · "Needs review" |
| `UNKNOWN`, `CLAIMED_RESTORED` | unknown | "Unknown" · "Claimed, not verified" |
| `PASS`, `ELIGIBLE_FOR_HUMAN_VERIFICATION` | pass (outline icon ✓) | "Pass" · "Eligible for verification" |
| `RECORDED_VERIFIED` | pass (filled seal icon) | "Documentarily verified" |
| `NOT_APPLICABLE`, `UNVERIFIED` | na | "Not applicable" · "Nothing claimed" |

Severities: `CRITICAL` and `BLOCKER` use `fail-solid` as a 3px bar plus the word. `WARNING` uses `unknown-solid`, and `INFO` uses `ink-muted`.

### Typography

- **Funnel Display 600, tracking −4% to −2%**: headings and numerals. Heavy and tight, with line height 0.95–1.2. Sizes: `display-xl` 72 · `display-lg` 56 · `heading-1` 40 · `heading-2` 28 · `heading-3` 20 · `stat` 48.
- **Funnel Sans**: all interface and body text. `body` 16/26 is the default; `small` 14/22 is the smallest running text.
- **Geist Mono**: section labels (`label`, 12px, +6% tracking, uppercase), and every time, ID, code and revision (`data`, 13px). If a person might copy it, set it in mono.
- Display type is never set below 20px. Mono is never set above 13px.

### Section labels

Every page section opens with the Conduit-style label: a 6px cobalt square, the index in brackets in `cobalt-600`, and the title in `ink-muted` caps. Example: `▪ [02] CURRENT CHECKS`. Index sections in page order.

### Spacing and layout

- **8px base, editorial density.** Rows are at least `row` (64px). Cards pad `space-3` (24px) on mobile and `space-4` (32px) on desktop. Sections are separated by `space-12` (96px) on desktop and `space-8` (64px) on mobile.
- Content is capped at `content-max` (1200px), with gutters of 24px (mobile) and 48px (desktop).
- Section header: label → `space-2` → heading (left) with an optional `body-lg` intro on the right at desktop widths, then `space-6` before the content.
- Asset detail uses three columns on desktop (state · timeline · checks) and stacks in that order on mobile.

### Shape, borders and depth

- **Radius:** controls `radius-md` (8px), cards and panels `radius-lg` (14px), mono tags `radius-xs` (4px), the arrow square `radius-sm` (6px). No pill buttons.
- **Cards:** `paper-raised` + 1px `line` + `shadow-card`. Rows inside a card are separated by hairlines, not nested cards.
- **Ink panels** (`panel`) have no shadow and no border. They are reserved for conflicts and diagnostics, so they always mean "look here".
- No gradients, no glows, no glassmorphism, no left-border accent cards. Two deliberate exceptions: the homepage hero's animated pixel field (`glow-*` on `ink`) and the footer wordmark's vertical fade.

### Motion

Keep motion quiet and functional: 120ms for hover and press, 200ms ease-out for panels opening. No looping animation except an indeterminate progress bar while the on-device model downloads. All motion is disabled under `prefers-reduced-motion`.

### Imagery

Evidence photos appear at their true aspect ratio in `radius-md` frames with a 1px `line` border, and the alt text is the photo's caption, or "Evidence photo for evt_…". No stock or decorative photography in the product.

---

## Iconography

Use Tabler Icons, outline only (1.5px stroke). Core set:

| Meaning | Icon |
|---|---|
| Fail / conflict | `x` inside the chip; `alert-triangle` for conflict callouts |
| Unknown | `help` (question mark) |
| Pass | `check` |
| Documentarily verified | `rosette-discount-check` |
| On-device inference | `device-laptop` |
| In-cloud inference | `cloud` |
| Human entry | `user` |
| Transfer open work | `arrows-exchange` |
| Evidence link | `arrow-up-right` (also the button arrow) |
| Offline / local only | `cloud-off` · `device-floppy` |

The button arrow `↗` is the system's signature glyph. Use it on primary actions and on every link that opens a source record.

---

## Hard rules (from PRD §8 and TRD §14.3)

1. Provenance labels (`ON_DEVICE`, `IN_CLOUD`) come only from the SDK's actual `inferenceSource`, never from which button was pressed. If nothing ran, show "Not run".
2. The **AI interpretation** tag and the **policy result** chip never share a component, a colour family or a row position.
3. `ACKNOWLEDGED_WITH_OPEN_ACTIONS` / transferred handovers are never green and never say "done".
4. "Finalize: all checks passed" stays visible but disabled, with the reason written beneath it, while blockers remain.
5. The ink **Synthetic demo data** strip shows on every screen in demo sessions.
6. Every critical flow works by keyboard. Focus is a 2px `focus` outline with a 2px offset. Status changes are announced in a polite live region.
