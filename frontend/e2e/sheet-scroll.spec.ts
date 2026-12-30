import { expect, test, type Page } from '@playwright/test';
import type { FilterOptions, Sheet } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { RUN, SHEETS } from './fixtures/sheets';

/**
 * A timetable grid wider than its card is reached with Tab and scrolled with the arrow keys, one that fits is no Tab
 * stop, and each week of a part-time group has its own name (F11, F14, D10.3, #935). The server is replaced by fixed
 * answers: a weekly sheet and two weeks of one part-time group.
 */
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1400, height: 900 };
const TEACHER = { id: 't1', name: 'доц. д-р Иванов' };
const FILTERS: FilterOptions = {
  teachers: [TEACHER], specialties: [], courses: [], groups: [], studyForms: [], academicYears: [], departments: [], faculties: [], rooms: [],
};
const TOKEN = `x.${btoa(JSON.stringify({ preferred_username: 'planner' }))}.y`;

/** One week of a part-time group, from Monday to Friday. */
function week(number: number, dates: string[]): Sheet {
  const base = SHEETS[1];
  const dateOf = (day: string) => dates[base.days.findIndex((d) => d.day === day)];
  return {
    ...base,
    key: `part-time/${number}`,
    entries: base.entries.map((e) => ({ ...e, lessonId: `${e.lessonId}-${number}`, date: dateOf(e.day) })),
    days: base.days.map((d) => ({ ...d, date: dateOf(d.day), label: dateOf(d.day).split('-').reverse().join('.') + ' г.' })),
  };
}
const ANSWER = [
  SHEETS[0],
  week(1, ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04']),
  week(2, ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11']),
];
const NAMES = [
  'Разпис Софтуерни и интернет технологии 1 курс група 1',
  'Разпис Компютърни системи и технологии 2 курс група 1, 31.08.2026 г. – 04.09.2026 г.',
  'Разпис Компютърни системи и технологии 2 курс група 1, 07.09.2026 г. – 11.09.2026 г.',
];

/** Staff on „Разписи“ with the published timetable, filtered by a teacher. */
async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.route(/\/(api|auth)\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/auth/refresh') return json(200, { accessToken: TOKEN, expiresIn: 300, roles: ['staff'] });
    if (path === '/api/timetables') return json(200, [RUN]);
    if (path === '/api/datasets') return json(200, [{ id: RUN.datasetId, name: 'ai-sit.json', warnings: [] }]);
    if (path === `/api/timetables/${RUN.id}/filters`) return json(200, FILTERS);
    if (path === `/api/timetables/${RUN.id}/sheets`) return json(200, ANSWER);
    return json(404, { title: 'not in the answers of this test' });
  });
  await page.goto('/#timetables');
  const filtered = page.waitForResponse((r) => new URL(r.url()).searchParams.get('teacher') === TEACHER.id);
  await page.getByRole('combobox', { name: 'Преподавател' }).fill(TEACHER.name);
  await page.getByRole('option', { name: TEACHER.name }).click();
  await filtered;
  await expect(sheets(page)).toHaveCount(ANSWER.length);
}

const sheets = (page: Page) => page.locator('section[aria-label^="Разпис "]');
const tabStops = (page: Page) => page.locator('section[aria-label^="Разпис "][tabindex="0"]');

test('at 390 px Tab reaches each grid, a ring shows it and the right arrow key scrolls it', async ({ page }, testInfo) => {
  await open(page, PHONE);
  await expect(tabStops(page)).toHaveCount(ANSWER.length);
  await expectNoSeriousViolations(page);
  for (const name of NAMES) {
    const sheet = page.getByRole('region', { name, exact: true });
    await expect(sheet).toHaveCount(1);
    for (let i = 0; i < 60 && !(await sheet.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(sheet).toBeFocused();
    await expect(sheet).toHaveCSS('outline-style', 'solid');
    await expect(sheet).toHaveCSS('outline-width', '2px');
    expect(await sheet.evaluate((e) => e.scrollLeft)).toBe(0);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => sheet.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  }
  await testInfo.attach('focus', { body: await page.screenshot({ path: testInfo.outputPath('focus-390.png') }), contentType: 'image/png' });
});

test('at 1400 px the grids fit and are no Tab stops', async ({ page }) => {
  await open(page, DESKTOP);
  await expectNoSeriousViolations(page);
  await expect(page.locator('section[aria-label^="Разпис "][tabindex]')).toHaveCount(0);
  for (const name of NAMES) await expect(page.getByRole('region', { name, exact: true })).toHaveCount(1);
});

test('the Tab stops come and go with the width of the window', async ({ page }) => {
  await open(page, DESKTOP);
  for (const [size, stops] of [[DESKTOP, 0], [PHONE, ANSWER.length], [DESKTOP, 0]] as const) {
    await page.setViewportSize(size);
    await expect(tabStops(page)).toHaveCount(stops);
  }
});
