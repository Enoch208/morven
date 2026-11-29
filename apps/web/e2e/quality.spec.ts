import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Accessibility (axe, WCAG 2 A/AA) on every route, signed out and in a demo session, plus a
 * no-horizontal-overflow check at phone width (FR-062, TRD §15.3).
 */
const PUBLIC = ['/demo/'];
const APP = ['/overview/', '/assets/', '/assets/FACP-02/', '/capture/', '/review/', '/handovers/', '/diagnostics/'];

async function axe(page: import('@playwright/test').Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('load');
  await page.waitForTimeout(2500);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('nextjs-portal').analyze();
  return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes[0]?.target.join(' ') }));
}

test('accessibility and mobile layout on every route', async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  const report: Record<string, unknown> = {};
  for (const path of PUBLIC) report[path] = await axe(page, path);

  await page.goto('/demo/');
  await page.getByRole('button', { name: 'Try the guided demo' }).click();
  await expect(page.getByRole('heading', { name: /What needs attention/ })).toBeVisible({ timeout: 60_000 });
  for (const path of APP) report[path] = await axe(page, path);
  console.log(JSON.stringify(report, null, 1));
  test.info().annotations.push({ type: 'axe', description: JSON.stringify(report) });
  const serious = Object.entries(report).flatMap(([p, vs]) => (vs as { impact: string; id: string }[]).filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${p} ${v.id}`));
  expect(serious, 'serious or critical axe violations').toEqual([]);

  // Phone width: nothing may scroll sideways.
  const state = await page.context().storageState();
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: state });
  const m = await phone.newPage();
  const wide: string[] = [];
  for (const path of [...PUBLIC, ...APP]) {
    await m.goto(path);
    await m.waitForTimeout(2000);
    const over = await m.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) wide.push(`${path} +${over}px`);
  }
  await phone.close();
  expect(wide, 'pages wider than a 390px phone').toEqual([]);

  await page.goto('/demo/#start');
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByText(/^Reset to /)).toBeVisible({ timeout: 90_000 });
});
