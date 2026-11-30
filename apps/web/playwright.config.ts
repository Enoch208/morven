import { defineConfig } from '@playwright/test';

/**
 * E2E against the static export (`pnpm build` → out/) served locally, talking to the LIVE
 * backend (https://morven-api.vercel.app, Firebase morven-7e7aa). Each run signs in a fresh
 * anonymous user, so it gets its own isolated demo_ds_* org, and resets it at the end.
 * Set E2E_BASE_URL to run against a deployment instead.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 8 * 60_000,
  expect: { timeout: 45_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'e2e/report/latest.json' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:4322',
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npx -y serve@14 out -l 4322',
    url: 'http://localhost:4322/demo/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
