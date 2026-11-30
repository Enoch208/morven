import { expect, type Page } from '@playwright/test';

export type Role = 'Technician' | 'Shift lead' | 'Supervisor';

export async function switchRole(page: Page, role: Role) {
  await page.getByRole('button', { name: /▾$/ }).click();
  await page.getByRole('menuitemradio', { name: new RegExp(`^${role}`) }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^${role} ▾$`) })).toBeVisible();
}

export type Capture = {
  asset?: string;
  kind: 'Observation' | 'Repair claim' | 'Inspection' | 'Functional test' | 'Correction';
  observed: string | null; // "2026-11-22 16:12" or null for unknown
  note: string;
  bypass?: 'ON' | 'OFF' | 'Unknown';
  test?: 'Pass' | 'Fail' | 'Not run';
  claimQuote?: string;
  /** Attach one small PNG through the photo field (counted upload). */
  photo?: boolean;
  expectRecorded?: boolean;
};

// A valid 1×1 PNG: small enough to upload as-is (no re-encode) under the 200 KiB demo cap.
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Fill and submit the capture form; by default waits for the server to accept it. */
export async function capture(page: Page, c: Capture) {
  await page.goto(`/capture/?asset=${c.asset ?? 'FACP-02'}`);
  await expect(page.getByRole('heading', { name: 'Record what you observed.' })).toBeVisible();
  await expect(page.getByLabel('Asset')).toHaveValue(c.asset ?? 'FACP-02');
  await page.getByRole('group', { name: 'Record type' }).getByRole('button', { name: c.kind, exact: true }).click();
  if (c.observed === null) await page.getByLabel('Time unknown').check();
  else await page.getByLabel(/^Observed at/).fill(c.observed);
  const note = page.getByLabel(/^Note/);
  await note.fill(c.note);
  if (c.bypass) await page.getByRole('group', { name: 'Zone bypass' }).getByRole('button', { name: c.bypass, exact: true }).click();
  if (c.test) await page.getByRole('group', { name: 'Test result' }).getByRole('button', { name: c.test, exact: true }).click();
  if (c.photo) {
    await page.getByLabel(/^Photos/).setInputFiles({ name: 'evidence.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.getByText(/\.png$/).first()).toBeVisible();
  }
  if (c.claimQuote) {
    const start = c.note.indexOf(c.claimQuote);
    await note.evaluate((el, [s, e]) => { (el as HTMLTextAreaElement).focus(); (el as HTMLTextAreaElement).setSelectionRange(s!, e!); }, [start, start + c.claimQuote.length]);
    await page.getByRole('button', { name: 'Add claim from selected text' }).click();
    await expect(page.getByText(`“${c.claimQuote}”`)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Submit evidence' }).click();
  if (c.expectRecorded !== false) {
    const status = page.locator('#cap-status');
    await expect(status.getByText('Recorded in MORVEN')).toBeVisible({ timeout: 60_000 });
    const id = await status.locator('a.mv-mono').textContent();
    return id!.replace(' ↗', '').trim();
  }
  return null;
}

export async function assetState(page: Page, assetId: string, words: string) {
  await page.goto(`/assets/${assetId}/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.mv-asset-cols .mv-card').first().locator('.mv-chip').first()).toHaveText(words, { timeout: 45_000 });
}
