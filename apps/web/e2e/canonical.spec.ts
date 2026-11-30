import { expect, test } from '@playwright/test';
import { assetState, capture, switchRole } from './helpers';

/**
 * Canonical demo D-01…D-11 (TRD §16) through the real UI against the live backend.
 * Payloads mirror tests/live/canonical-scenario.mjs. D-02 (ON_DEVICE) and D-05 (IN_CLOUD) need a
 * prepared Chrome model / Firebase AI Logic; here they assert the honest state instead and record
 * whether real inference ran.
 */
test.describe.configure({ mode: 'serial' });

// Keep the guided-demo dock minimised so it never covers the controls this test clicks.
test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem('morven.guide.open', '0')); });

test('canonical FACP-02 scenario, D-01…D-11, with the offline path', async ({ page, context }) => {
  const notes: string[] = [];

  await test.step('start an isolated BASELINE demo as technician', async () => {
    await page.goto('/demo/');
    await page.getByRole('group', { name: 'Scenario' }).getByRole('button', { name: /^Baseline/ }).click();
    await page.getByRole('button', { name: 'Start demo' }).click();
    await expect(page.getByRole('heading', { name: /What needs attention/ })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('Synthetic demo data').first()).toBeVisible();
  });

  await test.step('D-01/D-03: technician records the 16:12 repair claim, quoting the note', async () => {
    const id = await capture(page, {
      kind: 'Repair claim', observed: '2026-11-22 16:12',
      note: 'FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.',
      claimQuote: 'Zone 3 fault cleared',
    });
    notes.push(`claim ${id}`);
    await page.goto(`/assets/FACP-02/`);
    await expect(page.getByText('FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.').first()).toBeVisible();
    await expect(page.locator('.mv-asset-cols .mv-card').first().locator('.mv-chip').first()).toHaveText('Claimed, not verified');
  });

  await test.step('D-02: on-device AI shows the real capability and never claims ON_DEVICE without a result', async () => {
    await page.goto('/capture/?asset=FACP-02');
    const panel = page.locator('section', { has: page.getByRole('heading', { name: 'Suggest claims on this device' }) });
    await expect(panel.getByText(/On-device model: (READY|DOWNLOADABLE|DOWNLOADING|UNAVAILABLE|UNKNOWN)/)).toBeVisible();
    await expect(panel.locator('.mv-prov')).toHaveText(/NOT RUN|UNAVAILABLE/);
    test.info().annotations.push({ type: 'D-02', description: 'ON_DEVICE extraction needs a prepared desktop Chrome; headless shows the honest state only.' });
  });

  await test.step('D-04: supervisor records the 16:18 inspection with bypass ON → FAIL with two linked sources', async () => {
    await switchRole(page, 'Supervisor');
    await capture(page, { kind: 'Inspection', observed: '2026-11-22 16:18', note: 'Zone 3 bypass still enabled; no successful restoration test recorded.', bypass: 'ON' });
    await assetState(page, 'FACP-02', 'Needs review');
    const conflict = page.getByRole('region', { name: 'Conflict on FACP-02' });
    await expect(conflict).toBeVisible();
    await expect(conflict.locator('a')).toHaveCount(2);
  });

  await test.step('D-05: consented cloud reconciliation (IN_CLOUD when AI Logic is enabled); the check never changes', async () => {
    await page.goto('/assets/FACP-02/#reconcile');
    const panel = page.locator('#reconcile');
    for (const box of await panel.getByRole('checkbox').all()) await box.check();
    await panel.getByRole('button', { name: 'Review what will be sent' }).click();
    await expect(panel.getByRole('dialog')).toContainText('Send 2 records to a cloud model?');
    await panel.getByRole('button', { name: 'Send with my consent' }).click();
    const done = await Promise.race([
      panel.locator('.mv-prov', { hasText: 'IN_CLOUD' }).waitFor({ timeout: 60_000 }).then(() => 'IN_CLOUD'),
      panel.getByText('Cloud reconciliation did not run.').waitFor({ timeout: 60_000 }).then(() => 'NOT_RUN'),
    ]);
    test.info().annotations.push({ type: 'D-05', description: `cloud reconciliation: ${done}` });
    await expect(page.locator('.mv-asset-cols .mv-card').first().locator('.mv-chip').first()).toHaveText('Needs review');
  });

  await test.step('D-06: shift lead creates a handover, assigns FACP-02 to self and acknowledges', async () => {
    await switchRole(page, 'Shift lead');
    await page.goto('/handovers/');
    await page.getByRole('button', { name: 'Start handover' }).click();
    await expect(page.getByRole('heading', { name: /still carry open work/ })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Assign owner' }).click();
    await expect(page.getByText('Assigned, not yet acknowledged')).toBeVisible();
    await page.getByLabel(/I accept responsibility/).check();
    await page.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    await expect(page.getByText(/Open action accepted/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finalize' })).toHaveAttribute('aria-disabled', 'true');
  });

  await test.step('D-07: offline capture stays on this device and survives a refresh', async () => {
    await switchRole(page, 'Technician');
    await page.goto('/capture/?asset=FACP-02');
    await expect(page.getByRole('heading', { name: 'Record what you observed.' })).toBeVisible();
    await context.setOffline(true);
    await capture(page, { kind: 'Observation', observed: '2026-11-22 16:25', note: 'Going to clear the bypass and re-test Zone 3.', expectRecorded: false });
    await expect(page.locator('#cap-status').getByText('Waiting to upload')).toBeVisible();
    await page.reload();
    await expect(page.locator('#outbox').getByText('Going to clear the bypass and re-test Zone 3.')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#outbox').getByText('Waiting to upload').first()).toBeVisible();
  });

  await test.step('D-08: reconnect; offline note syncs once; bypass OFF 16:30 and test PASS 16:35 → eligible', async () => {
    await context.setOffline(false);
    await page.goto('/capture/');
    await expect(page.locator('#outbox').locator('.mv-list-row', { hasText: 'Going to clear the bypass' }).getByText('Recorded in MORVEN')).toBeVisible({ timeout: 90_000 });
    await capture(page, { kind: 'Inspection', observed: '2026-11-22 16:30', note: 'Zone 3 bypass now OFF at the panel.', bypass: 'OFF', photo: true });
    await capture(page, { kind: 'Functional test', observed: '2026-11-22 16:35', note: 'Zone 3 detector restoration test completed.', test: 'Pass' });
    await assetState(page, 'FACP-02', 'Eligible for verification');
    // The counted photo upload reached the ledger and renders from Firestore.
    await page.getByRole('button', { name: 'Show 1 photo' }).click();
    await expect(page.locator('img.mv-photo').first()).toBeVisible();
  });

  await test.step('D-09: shift lead records documentary verification citing the OFF and PASS records', async () => {
    await switchRole(page, 'Shift lead');
    await page.goto('/assets/FACP-02/#verify');
    const v = page.locator('#verify');
    await v.getByLabel(/I reviewed these records/).check();
    await v.getByRole('button', { name: 'Record verification' }).click();
    await expect(page.locator('.mv-asset-cols .mv-card').first().locator('.mv-chip').first()).toHaveText('Documentarily verified');
  });

  await test.step('D-10: supervisor creates a FACP-02 handover and finalizes verified closure', async () => {
    await switchRole(page, 'Supervisor');
    await page.goto('/handovers/');
    await page.getByRole('button', { name: 'Start handover' }).click();
    await expect(page.getByRole('heading', { name: 'All included checks pass.' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Finalize' }).click();
    await expect(page.getByRole('heading', { name: /Closed: every check passed and was verified/ })).toBeVisible();
    await expect(page.locator('.mv-chip', { hasText: 'Finalized · verified closure' })).toBeVisible();
  });

  await test.step('D-11: a later FAIL test at 16:40 reopens FACP-02; the earlier verification is kept as superseded', async () => {
    await switchRole(page, 'Technician');
    await capture(page, { kind: 'Functional test', observed: '2026-11-22 16:40', note: 'Zone 3 detector re-test failed.', test: 'Fail' });
    await assetState(page, 'FACP-02', 'Needs review');
    await expect(page.locator('#verify').getByText('Superseded by newer evidence')).toBeVisible();
  });

  await test.step('reset the demo org', async () => {
    await page.goto('/demo/');
    await page.getByRole('button', { name: 'Reset demo' }).click();
    await expect(page.getByText(/^Reset to /)).toBeVisible({ timeout: 90_000 });
    const s = await page.evaluate(() => localStorage.getItem('morven.session.v1'));
    test.info().annotations.push({ type: 'org', description: JSON.parse(s!).orgId });
  });
});
