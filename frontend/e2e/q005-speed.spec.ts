import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { Term } from '../src/api/client';
import { RUN, SHEET_COUNT, SHEETS } from './fixtures/sheets';

/**
 * Q005 (docs/quality/Q005-ui-speed.md): the first 10 of the 182 sheets of the whole university are
 * visible within 2 s after the data arrives. The server is replaced by a fixed answer, so only the
 * page is measured: from the end of the /sheets response to the first animation frame in which the
 * tenth sheet is in the page with a size.
 */

/** Q005: the first 10 sheets within 2 s; the build fails when the median of the runs is above it. */
const LIMIT_MS = 2000;
/** Measured runs; the median of them is held against the limit. One more run before them warms up. */
const RUNS = 10;
/** Sheets that must be visible. */
const FIRST = 10;
/**
 * Makes the page slow on purpose, to see the check fail: every sheet put into the page holds the
 * main thread this many milliseconds (Q005_SLOW_MS=200 npm run e2e:client). Unset in CI.
 */
const SLOW_MS = Number(process.env.Q005_SLOW_MS ?? 0);

const SHEETS_BODY = JSON.stringify(SHEETS);
const FILTERS = {
  teachers: [],
  specialties: [...new Set(SHEETS.map((s) => s.specialty))],
  courses: [1, 2, 3, 4],
  groups: [...new Set(SHEETS.map((s) => s.group))],
  studyForms: ['FULL_TIME'],
  academicYears: ['2026/2027'],
  departments: [],
  faculties: [], rooms: [],
};

/** A sheet of SheetView; the progress bar "Разписите се зареждат" has no space after "Разпис". */
const SHEET_SELECTOR = '[aria-label^="Разпис "]';

declare global {
  interface Window {
    __q005?: { shown?: number };
  }
}

const TERM: Term = { termStartDate: '2026-09-14', teachingWeeks: 15, nonTeachingDays: [] };

async function answerAsServer(page: Page) {
  await page.route(/\/(api|auth)\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: string) => route.fulfill({ status, contentType: 'application/json', body });
    if (path === '/auth/refresh') return json(401, '{"title":"no session"}');
    if (path === '/api/timetables') return json(200, JSON.stringify([RUN]));
    if (path === `/api/timetables/${RUN.id}/sheets`) return json(200, SHEETS_BODY);
    if (path === `/api/timetables/${RUN.id}/filters`) return json(200, JSON.stringify(FILTERS));
    if (path === '/api/term') return json(200, JSON.stringify(TERM));
    return json(404, '{"title":"not in the Q005 answer"}');
  });
}

/** Watches every frame from the start of the page and keeps the first in which the tenth sheet shows. */
function watchSheets({ first, selector, slowMs }: { first: number; selector: string; slowMs: number }) {
  window.__q005 = {};
  const frame = () => {
    const sheets = document.querySelectorAll(selector);
    if (sheets.length >= first && sheets[first - 1].getBoundingClientRect().height > 0) {
      window.__q005!.shown = performance.now();
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  if (slowMs > 0) {
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) {
          if (!(node instanceof Element)) continue;
          const added = (node.matches(selector) ? 1 : 0) + node.querySelectorAll(selector).length;
          const until = performance.now() + added * slowMs;
          while (performance.now() < until) {
            // Busy on purpose: the page is made slow to prove the check fails.
          }
        }
    }).observe(document, { childList: true, subtree: true });
  }
}

/** One page load; milliseconds from the arrival of the sheets to the tenth visible sheet. */
async function measure(page: Page, address = '/#timetables'): Promise<number> {
  // A new document each time: going to the same address again only changes the hash.
  await page.goto('about:blank');
  await page.goto(address);
  await page.waitForFunction(() => window.__q005?.shown !== undefined, undefined, { timeout: 60_000 });
  await expect(page.getByText(`${SHEET_COUNT} разписа, показани ${FIRST}`)).toBeVisible();
  return page.evaluate((id) => {
    const response = performance
      .getEntriesByType('resource')
      .find((e) => e.name.includes(`/api/timetables/${id}/sheets`)) as PerformanceResourceTiming | undefined;
    if (!response) throw new Error('the /sheets request was not seen');
    return window.__q005!.shown! - response.responseEnd;
  }, RUN.id);
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

test(`Q005: the first ${FIRST} of ${SHEET_COUNT} sheets appear within ${LIMIT_MS} ms`, async ({ page }) => {
  await answerAsServer(page);
  await page.addInitScript(watchSheets, { first: FIRST, selector: SHEET_SELECTOR, slowMs: SLOW_MS });

  await measure(page); // warm-up: the browser compiles the scripts once
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) times.push(Math.round(await measure(page)));
  const result = Math.round(median(times));

  const lines = [
    `### Q005 timetable view speed`,
    '',
    `First ${FIRST} of ${SHEET_COUNT} sheets after the data arrived, ${RUNS} runs${SLOW_MS ? `, made slow on purpose by ${SLOW_MS} ms a sheet` : ''}.`,
    '',
    '| Median | Fastest | Slowest | Limit | Result |',
    '| --- | --- | --- | --- | --- |',
    `| ${result} ms | ${Math.min(...times)} ms | ${Math.max(...times)} ms | ${LIMIT_MS} ms | ${result <= LIMIT_MS ? 'passed' : 'failed'} |`,
    '',
    `Runs: ${times.map((t) => `${t} ms`).join(', ')}`,
    '',
  ].join('\n');
  console.log(lines);
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/q005.json', JSON.stringify({ limitMs: LIMIT_MS, medianMs: result, runsMs: times, slowMs: SLOW_MS }));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines}\n`);
  test.info().annotations.push({ type: 'Q005 median', description: `${result} ms (runs ${times.join(', ')})` });

  expect(result, `median of ${RUNS} runs in ms`).toBeLessThanOrEqual(LIMIT_MS);
});

test(`Q005 in week mode: the first ${FIRST} of ${SHEET_COUNT} sheets of the public search appear within ${LIMIT_MS} ms`, async ({ page }) => {
  await answerAsServer(page);
  await page.addInitScript(watchSheets, { first: FIRST, selector: SHEET_SELECTOR, slowMs: SLOW_MS });
  const address = '/?studyForm=FULL_TIME#search';

  await measure(page, address); // warm-up
  await expect(page.getByText(/^Седмица \d+ \(/)).toBeVisible();
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) times.push(Math.round(await measure(page, address)));
  const result = Math.round(median(times));
  console.log(`Q005 in week mode: median ${result} ms (runs ${times.join(', ')})`);
  test.info().annotations.push({ type: 'Q005 week mode median', description: `${result} ms (runs ${times.join(', ')})` });

  expect(result, `median of ${RUNS} runs in ms`).toBeLessThanOrEqual(LIMIT_MS);
});
