import { defineConfig, devices } from '@playwright/test';

/** Port of `vite preview` for the browser tests; differs from dev (5173) and preview (4173) defaults. */
const PORT = 4179;

/** The speed measurements of Q005, a project of their own. */
const SPEED = 'q005-speed.spec.ts';

/** Need a server: playwright.search.config.ts (`npm run e2e`, #252, #270, #295, #889, #895, #900). */
const WITH_SERVER = ['search.spec.ts', 'exams.spec.ts', 'editing.spec.ts', 'lesson-cancellation.spec.ts', 'moved-class-server.spec.ts', 'teacher-commitments-server.spec.ts'];

const chromium = {
  ...devices['Desktop Chrome'],
  launchOptions: process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {},
};

/**
 * Browser tests of the built client (`npm run e2e:client`). The server is never needed: every test answers
 * the /api and /auth calls itself, so the measured time belongs to the page alone (Q005).
 * Locally a browser of the system can be used with PLAYWRIGHT_CHROMIUM=/usr/bin/chromium when
 * `npm run e2e:browser` (playwright install) does not support the operating system.
 * The speed tests run first and alone, then all others side by side (#1013). One file without the speed tests:
 * `npm run e2e:client -- --no-deps --project=chromium this-week.spec.ts`.
 * The main path against the whole Compose stack (#82) has its own playwright.stack.config.ts (`npm run e2e:stack`).
 */
export default defineConfig({
  testDir: 'e2e',
  // Every test answers its own calls and has a browser context of its own, so their order does not matter (#1013).
  fullyParallel: true,
  workers: process.env.CI ? '100%' : undefined,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 180_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    // Speed measurements must not share the processor with each other or with another test: one worker for them, and
    // the other project waits until they are done.
    { name: 'speed', testMatch: SPEED, fullyParallel: false, workers: 1, use: chromium },
    { name: 'chromium', testIgnore: [SPEED, ...WITH_SERVER], dependencies: ['speed'], use: chromium },
  ],
  webServer: {
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
