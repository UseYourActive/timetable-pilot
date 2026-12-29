import { expect, test } from '@playwright/test';
import type { FilterOptions, Sheet } from '../src/api/client';
import { RUN, SHEETS } from './fixtures/sheets';

/**
 * The course projects of a group on a phone (#554): they have no hour in the list by day, so they stand
 * under it, and a long one wraps instead of widening the page. The server is replaced by fixed answers.
 */

const PROJECTS = [
  'к.пр. Проектиране и разработка на разпределени софтуерни системи с уеб интерфейс - 408ТВ - доц. д-р инж. Константинова-Александрова',
  // One word wider than the screen.
  `к.пр. ${'Електротехника'.repeat(6)}`,
];
const SHEET: Sheet = { ...SHEETS[0], electives: PROJECTS, notes: ['Занятията са в НУК'] };
const FILTERS: FilterOptions = {
  teachers: [],
  specialties: [SHEET.specialty],
  courses: [1],
  groups: ['1'],
  studyForms: ['FULL_TIME'],
  academicYears: ['2026/2027'],
  departments: [],
  faculties: [], rooms: [],
};

test.use({ viewport: { width: 360, height: 740 } });

test('long course projects wrap at 360 px and the page does not scroll sideways', async ({ page }) => {
  await page.route(/\/(api|auth)\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    const answers: Record<string, unknown> = {
      '/api/timetables': [RUN],
      [`/api/timetables/${RUN.id}/filters`]: FILTERS,
      [`/api/timetables/${RUN.id}/calendars`]: [],
      '/api/students/99210001/timetable': { timetableId: RUN.id, subgroup: 'а', sheets: [SHEET] },
    };
    return path in answers
      ? route.fulfill({ json: answers[path] })
      : route.fulfill({ status: path === '/auth/refresh' ? 401 : 404, json: { title: 'no answer' } });
  });
  await page.goto('/#search');
  await page.getByLabel('Факултетен номер').fill('99210001');
  await page.getByRole('button', { name: 'Покажи разписа' }).click();

  await expect(page.getByRole('heading', { name: 'Курсови проекти' })).toBeVisible();
  const items = page.getByRole('list', { name: 'Курсови проекти' }).getByRole('listitem');
  await expect(items).toHaveText(PROJECTS);
  for (const item of await items.all()) {
    const text = await item.locator('span').evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = range.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(element).lineHeight);
      return { right: box.right, lines: Math.round(element.getBoundingClientRect().height / line) };
    });
    expect(text.lines).toBeGreaterThan(1);
    expect(text.right).toBeLessThanOrEqual(360);
  }
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(360);
  await items.last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('course-projects-360.png') });
});
