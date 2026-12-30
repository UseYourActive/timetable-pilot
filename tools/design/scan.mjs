#!/usr/bin/env node
// Design check of the rendered pages (#217, Q009). Opens every page of the client in Chromium at desktop and
// phone width, as a visitor and as a planner, and hands each page as it is shown to the detector of Impeccable
// (`impeccable detect --cdp`): the detector reads the open page through the local DevTools port and never loads
// it itself. The findings go to design-scan/findings.json, the Markdown for the pull request to
// design-scan/report.md, and one GitHub annotation per kind of finding to stdout.
//
//   cd frontend && npm run design:scan              against http://localhost:8088 (node tools/e2e/stack.mjs)
//   DESIGN_BASE_URL=http://localhost:5173 ...         another client, for example the dev server
//   DESIGN_SESSION_TOKEN=$(cat .run/staff-token) ...  no auth service (agent workspace): the login answers with it
//   DESIGN_SCREENSHOTS=<dir> ...                      also a full-page picture of each page (before and after, #218)
//
// The run ends with 0 whatever it finds; it ends with 1 only when the scan itself could not run, and then the
// report says so. What blocks a merge is decided afterwards by `report.mjs --gate` in the job `design` of ci.yml (#446).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { annotations, comment, sourceOf } from './report.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const frontend = path.join(root, 'frontend');
const require = createRequire(path.join(frontend, 'package.json'));

/** The two widths of the ticket: the desktop of the planner and a phone of a student (390 x 844, as the e2e test). */
export const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
];

/** The tabs of App.tsx, like frontend/e2e/accessibility.e2e.ts; staff pages need the login. */
export const PAGES = [
  { hash: 'search', tab: 'Моят разпис', staff: false },
  { hash: 'timetables', tab: 'Разписи', staff: false },
  { hash: 'exams', tab: 'Изпити', staff: false },
  { hash: 'generate', tab: 'Генериране', staff: true },
  { hash: 'import', tab: 'Импорт', staff: true },
  { hash: 'teachers', tab: 'Преподаватели', staff: true },
  { hash: 'settings', tab: 'Настройки', staff: true },
];

/**
 * The detector talks to nobody but the browser on localhost: no telemetry, no update check, no sign-in offer
 * (docs/quality/Q009-design-detector.md, "Network"). --no-config: the verdicts live in tools/design/rules.mjs.
 */
export const DETECTOR_ENV = {
  IMPECCABLE_OFFLINE: '1',
  IMPECCABLE_NO_TELEMETRY: '1',
  IMPECCABLE_NO_UPDATE_CHECK: '1',
  IMPECCABLE_NO_SIGN_IN_OFFER: '1',
  IMPECCABLE_NO_STALENESS_CHECK: '1',
  IMPECCABLE_NO_BROWSER: '1',
  DO_NOT_TRACK: '1',
};

/** Runs the pinned detector of frontend/node_modules on the open page whose URL contains `target`. */
export function detect(port, target) {
  const bin = path.join(frontend, 'node_modules', 'impeccable', 'cli', 'bin', 'cli.js');
  const args = [bin, 'detect', '--cdp', String(port), '--target', target, '--json', '--no-config'];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: frontend, env: { ...process.env, ...DETECTOR_ENV } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      // 0: nothing found, 2: findings; anything else is a failure of the detector.
      if (code !== 0 && code !== 2) {
        reject(new Error(`impeccable detect ended with ${code}: ${err.trim().slice(0, 500)}`));
        return;
      }
      try {
        resolve(JSON.parse(out || '[]'));
      } catch {
        reject(new Error(`impeccable detect wrote no JSON: ${out.slice(0, 200)} ${err.slice(0, 300)}`));
      }
    });
  });
}

/** Chromium of the pinned Playwright (or PLAYWRIGHT_CHROMIUM) with its DevTools port open on localhost only. */
export function launch(port) {
  const { chromium } = require('playwright');
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM || undefined;
  return chromium.launch({ executablePath, args: [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1'] });
}

/** Waits until the page has its data and nothing moves any more (the same wait as the accessibility test). */
export async function settle(page) {
  await page.getByRole('progressbar', { name: /^Зареждане|се зареждат/ }).first().waitFor({ state: 'detached', timeout: 30_000 }).catch(() => undefined);
  await page.waitForFunction(
    () => document.getAnimations().every((a) => a.effect?.getComputedTiming().iterations === Infinity),
    undefined,
    { timeout: 15_000 },
  );
}

async function login(page, base, token) {
  if (token) {
    const session = { accessToken: token, expiresIn: 3600, roles: ['staff'] };
    await page.route('**/auth/login', (route) => route.fulfill({ json: session }));
    await page.route('**/auth/refresh', (route) => route.fulfill({ json: session }));
  }
  await page.goto(`${base}/#generate`);
  const logout = page.getByRole('button', { name: 'Изход' });
  // With a token the refresh on page load already signs in; otherwise the login form asks.
  await logout.or(page.getByLabel('Потребителско име')).first().waitFor({ timeout: 30_000 });
  if (await logout.isVisible()) return;
  await page.getByLabel('Потребителско име').fill(process.env.E2E_USERNAME ?? 'staff.dev');
  await page.getByLabel('Парола').fill(process.env.E2E_PASSWORD ?? 'dev-staff-password');
  await page.getByRole('button', { name: 'Вход', exact: true }).click();
  await page.getByRole('button', { name: 'Изход' }).waitFor({ timeout: 30_000 });
}

/**
 * Scans every page at every width. Each result: { page, role, viewport, findings }.
 * `sideways` says whether the window scrolls horizontally (D5.4: only a table or sheet in its own area may).
 * @param {{ base: string, port?: number, token?: string, shots?: string, log?: (line: string) => void }} options
 */
export async function scan({ base, port = 9333, token, shots, log = console.error }) {
  const browser = await launch(port);
  const results = [];
  try {
    for (const viewport of VIEWPORTS) {
      for (const role of ['visitor', 'planner']) {
        // One page open at a time, so --target finds exactly this one.
        const context = await browser.newContext({ viewport, locale: 'bg-BG' });
        const page = await context.newPage();
        if (role === 'planner') await login(page, base, token);
        for (const { hash, tab } of PAGES.filter((p) => role === 'planner' || !p.staff)) {
          await page.goto(`${base}/#${hash}`);
          await page.getByRole('tab', { name: tab }).waitFor({ timeout: 30_000 });
          await settle(page);
          const findings = await detect(port, `#${hash}`);
          const sideways = await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          );
          if (shots) {
            mkdirSync(shots, { recursive: true });
            await page.screenshot({ path: path.join(shots, `${hash}-${role}-${viewport.name}.png`), fullPage: true });
          }
          log(`${tab} (${role}, ${viewport.name}): ${findings.length} findings${sideways ? ', scrolls sideways' : ''}`);
          results.push({ page: tab, hash, role, viewport: viewport.name, sideways, findings });
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.join(root, 'design-scan');
  mkdirSync(out, { recursive: true });
  const base = (process.env.DESIGN_BASE_URL ?? process.env.E2E_BASE_URL ?? 'http://localhost:8088').replace(/\/$/, '');
  let results = [];
  let crash = null;
  try {
    results = await scan({ base, token: process.env.DESIGN_SESSION_TOKEN, shots: process.env.DESIGN_SCREENSHOTS });
  } catch (error) {
    crash = error instanceof Error ? error.message : String(error);
    console.error(`The design scan could not run: ${crash}`);
  }
  writeFileSync(path.join(out, 'findings.json'), `${JSON.stringify({ crash, results }, null, 2)}\n`);
  writeFileSync(path.join(out, 'report.md'), comment({ results, crash, source: sourceOf(process.env) }));
  for (const line of annotations({ results, crash })) console.log(line);
  process.exitCode = crash ? 1 : 0;
}
