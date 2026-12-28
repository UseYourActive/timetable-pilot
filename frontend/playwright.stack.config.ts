import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests of the main path (#82), `npm run e2e:stack`, against the running containers of compose.yaml
 * (`node tools/e2e/stack.mjs`). E2E_BASE_URL points them at another client, for example the dev server.
 * The accessibility check runs after the main path, so every page shows real data.
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  // No retries: a test that passes only on the second try is a flaky test, not a green one.
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8088',
    locale: 'bg-BG',
    // A failure leaves a trace and a screenshot in test-results, which the CI job uploads.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  projects: [
    { name: 'main-path', testMatch: 'main-path.e2e.ts' },
    { name: 'accessibility', testMatch: 'accessibility.e2e.ts', dependencies: ['main-path'] },
  ],
});
