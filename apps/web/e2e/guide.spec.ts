import { expect, test, type Page } from '@playwright/test';

/**
 * The guided demo a first-time visitor follows: one click from the homepage, then every step is
 * driven only through the dock (role switches, pre-filled forms) and must tick off from the
 * visitor's own data. Ends on the completion message, then resets the demo.
 */
const dock = (p: Page) => p.locator('#mv-guide');
async function settled(p: Page) { await expect(dock(p).locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 60_000 }); }
async function atStep(p: Page, n: number) { await settled(p); await expect(dock(p).locator('.mv-guide-dock__meta')).toContainText(`Step ${n} of 7`, { timeout: 60_000 }); }
async function switchTo(p: Page, role: string) { await dock(p).getByRole('button', { name: `Switch to ${role}` }).click(); await expect(p.getByRole('button', { name: new RegExp(`^${role} ▾$`) })).toBeVisible(); }
async function submitPrefilled(p: Page) {
  await expect(p.getByText('Filled in by the guided demo')).toBeVisible();
  const submit = p.getByRole('button', { name: 'Submit evidence' });
  await expect(submit).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });
  await submit.click();
  await expect(p.locator('#cap-status').getByText('Recorded in MORVEN')).toBeVisible({ timeout: 60_000 });
}

test('guided demo: seven steps from the homepage, driven by the dock', async ({ page: p }) => {
  await p.goto('/demo/');
  await expect(p.getByRole('heading', { level: 1 })).toContainText('actually fixed');
  await p.getByRole('button', { name: 'Try the guided demo' }).click();
  await expect(p.getByRole('heading', { name: /What needs attention/ })).toBeVisible({ timeout: 60_000 });

  await atStep(p, 1);
  await dock(p).getByRole('link', { name: 'Open FACP-02' }).click();
  await expect(p.getByRole('region', { name: 'Conflict on FACP-02' })).toBeVisible();

  await atStep(p, 2);
  await switchTo(p, 'Shift lead');
  await dock(p).getByRole('link', { name: 'Open handovers' }).click();
  await p.getByRole('button', { name: 'Start handover' }).click();
  await p.getByRole('button', { name: 'Assign owner' }).click({ timeout: 60_000 });
  await p.getByLabel(/I accept responsibility/).check();
  await p.getByRole('button', { name: 'Acknowledge', exact: true }).click();
  await expect(p.getByText(/Open action accepted/).first()).toBeVisible();

  await atStep(p, 3);
  await switchTo(p, 'Technician');
  await dock(p).getByRole('link', { name: 'Fill in the inspection' }).click();
  await submitPrefilled(p);

  await atStep(p, 4);
  await dock(p).getByRole('link', { name: 'Fill in the test' }).click();
  await submitPrefilled(p);

  await atStep(p, 5);
  await switchTo(p, 'Shift lead');
  await dock(p).getByRole('link', { name: 'Open verification' }).click();
  await p.locator('#verify').getByLabel(/I reviewed these records/).check();
  await p.locator('#verify').getByRole('button', { name: 'Record verification' }).click();
  await expect(p.locator('.mv-asset-cols .mv-chip').first()).toHaveText('Documentarily verified', { timeout: 60_000 });

  await atStep(p, 6);
  await switchTo(p, 'Supervisor');
  await dock(p).getByRole('link', { name: 'Open handovers' }).click();
  await p.getByRole('button', { name: 'Start handover' }).click();
  await expect(p.getByRole('heading', { name: 'All included checks pass.' })).toBeVisible({ timeout: 60_000 });
  await p.getByRole('button', { name: 'Finalize', exact: true }).click();
  await expect(p.getByRole('heading', { name: /Closed: every check passed/ })).toBeVisible();

  await atStep(p, 7);
  await switchTo(p, 'Technician');
  await dock(p).getByRole('link', { name: 'Fill in the failed test' }).click();
  await submitPrefilled(p);
  await settled(p);
  await expect(dock(p)).toContainText('You’ve seen the whole loop.', { timeout: 60_000 });

  await p.goto('/demo/#start');
  await p.getByRole('button', { name: 'Reset demo' }).click();
  await expect(p.getByText(/^Reset to /)).toBeVisible({ timeout: 90_000 });
  test.info().annotations.push({ type: 'org', description: await p.evaluate(() => JSON.parse(localStorage.getItem('morven.session.v1')!).orgId) });
});
