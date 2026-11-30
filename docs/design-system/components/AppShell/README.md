# AppShell

The global shell (A-01) is the ink demo strip, then the top nav on paper. Below 768px the links move to a bottom tab bar.

## Parts
- `mv-strip`: 28px ink strip with a cobalt live dot, "Synthetic demo data" on the left and the safety boundary on the right. It shows on every screen in demo sessions (FR-002).
- `mv-nav`: brand (ink square with the cobalt corner), links for Overview, Handover, Assets, Capture, Review and Diagnostics, then the sync badge, the last provenance tag and the role switcher.
- `mv-tabs` (mobile): Overview, Handover, Capture, Review and Assets. Diagnostics moves into the role menu.
- Online/offline: when offline, the strip's right side reads "Offline · drafts saved on this device" with the `cloud-off` icon.

## Rules
- The last-inference tag shows `NOT RUN` until a real result exists.
- Mark the active link with `aria-current="page"`.
