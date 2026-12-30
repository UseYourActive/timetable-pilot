import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests with real data, `npm run e2e`: the public search at phone and desktop width (#252), an exam session
 * from its file to the visitor (#270), which runs once and chooses its widths itself, editing a timetable by hand
 * (#295), a task for desktop width only, a class that is not held on one date (#889), which chooses its widths itself,
 * a class that moved with a corrected timetable, on a phone (#895), and the commitments of a teacher, which staff read
 * and lift on a phone (#900). They need the workspace server and the client
 * dev server (`node tools/workspace/setup.mjs --frontend`); E2E_BASE_URL points them at another client, for example
 * the running containers. global-setup.ts makes sure a timetable is published.
 * PLAYWRIGHT_CHROMIUM=/usr/bin/chromium uses a browser of the system, as in playwright.config.ts.
 */
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  outputDir: 'test-results',
  // The solver of the exam and editing tests must not take the processor from the search tests.
  workers: 1,
  forbidOnly: !!process.env.CI,
  // No retries: a test that passes only on the second try is a flaky test, not a green one.
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    locale: 'bg-BG',
    // A failure leaves a trace and a screenshot in test-results, which the CI job uploads.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {},
  },
  projects: [
    { name: 'phone', testMatch: 'search.spec.ts', use: { viewport: { width: 390, height: 844 } } },
    { name: 'desktop', testMatch: 'search.spec.ts', use: { viewport: { width: 1400, height: 900 } } },
    {
      name: 'exams',
      testMatch: 'exams.spec.ts',
      // A missing field is reported by its own step, not by the long limit of the test, which waits for the solver.
      use: { viewport: { width: 1400, height: 900 }, actionTimeout: 15_000 },
    },
    {
      name: 'lesson-cancellation',
      testMatch: 'lesson-cancellation.spec.ts',
      use: { viewport: { width: 1400, height: 900 }, actionTimeout: 15_000 },
    },
    {
      name: 'editing',
      testMatch: 'editing.spec.ts',
      use: { viewport: { width: 1400, height: 900 }, actionTimeout: 15_000 },
    },
    {
      name: 'teacher-commitments',
      testMatch: 'teacher-commitments-server.spec.ts',
      use: { viewport: { width: 390, height: 844 }, actionTimeout: 15_000 },
    },
    {
      // Publishes a timetable, and leaves one published for the others.
      name: 'moved-class',
      testMatch: 'moved-class-server.spec.ts',
      use: { viewport: { width: 390, height: 844 }, actionTimeout: 15_000 },
    },
  ],
});
