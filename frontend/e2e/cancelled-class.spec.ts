import { expect, test, type Page } from '@playwright/test';
import type { FilterOptions, Sheet, Term } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { RUN, SHEETS } from './fixtures/sheets';

/**
 * A class that is not held on a date says „Отпада на …“ on the public search (F10, F11, #888), on a phone and on a
 * wide screen. The server is replaced by fixed answers and the clock by a fixed day of teaching week 2.
 */

const TEACHER = 't1';
const TERM: Term = { termStartDate: '2026-09-14', teachingWeeks: 15, nonTeachingDays: [] };
const FILTERS: FilterOptions = {
  teachers: [{ id: TEACHER, name: 'доц. д-р Иванов' }],
  specialties: [SHEETS[0].specialty],
  courses: [1],
  groups: ['1'],
  studyForms: ['FULL_TIME'],
  academicYears: ['2026/2027'],
  departments: [],
  faculties: [], rooms: [],
};
const weeks = (parity: number) => Array.from({ length: 15 }, (_, i) => i + 1).filter((week) => week % 2 === parity);
const lesson = { ...SHEETS[0].entries[0], day: 'TUESDAY', subgroup: '*', teacherId: TEACHER };
/** One cell for an even-week class, which is grey in its weeks and marked on two dates, and one of odd weeks. */
const SHEET: Sheet = {
  ...SHEETS[0],
  entries: [
    { ...lesson, lessonId: 'all', startHour: 1, subject: 'Бази от данни', subjectShort: 'БД', weekNumbers: [...weeks(1), ...weeks(0)], cancelledDates: ['2026-09-22', '2026-10-06'] },
    { ...lesson, lessonId: 'even', startHour: 3, subject: 'Логика', subjectShort: 'ЛОГ', parity: 'EVEN', weekNumbers: weeks(0), cancelledDates: ['2026-09-22'] },
    { ...lesson, lessonId: 'odd', startHour: 3, subject: 'Физика', subjectShort: 'ФИЗ', parity: 'ODD', weekNumbers: weeks(1) },
  ],
  days: [
    {
      day: 'TUESDAY',
      label: 'вторник',
      rows: [{
        subgroup: 'а',
        cells: [[1, [0]], [3, [1, 2]]].map(([startHour, entries]) => ({
          startHour: startHour as number, colSpan: 2, rowSpan: 1, entries: entries as number[], shaded: false,
        })),
      }],
    },
  ],
};

async function open(page: Page, width: number, termStatus = 200) {
  await page.setViewportSize({ width, height: 850 });
  await page.clock.setFixedTime(new Date('2026-09-23T10:00:00'));
  await page.route(/\/(api|auth)\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/term') return json(termStatus, termStatus === 200 ? TERM : { title: 'broken' });
    if (path === '/api/timetables') return json(200, [RUN]);
    if (path === `/api/timetables/${RUN.id}/filters`) return json(200, FILTERS);
    if (path === `/api/timetables/${RUN.id}/sheets`) return json(200, [SHEET]);
    if (path === `/api/timetables/${RUN.id}/calendars`) return json(200, []);
    return json(path === '/auth/refresh' ? 401 : 404, { title: 'not in the answers of this test' });
  });
  await page.goto(`/?teacher=${TEACHER}#search`);
}

/** The sheet of the group (a list on a phone, the grid on a wide screen) and the list of the teacher. */
const places = (page: Page) => [
  page.locator('[aria-label^="Разпис "]'),
  page.getByRole('region', { name: 'Седмицата на преподавателя' }),
];

async function expectFits(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

for (const width of [360, 390, 1366]) {
  test(`a class says on which date it is not held at ${width} px`, async ({ page }) => {
    await open(page, width);
    await expect(page.getByText('Седмица 2 (')).toBeVisible();
    for (const place of places(page)) {
      await expect(place.getByText('Отпада на 22.09')).toHaveCount(2);
      await expect(place.getByText('Отпада на 22.09').first()).toBeVisible();
    }
    await expectFits(page);
    await expectNoSeriousViolations(page);
    if (process.env.WEEK_SCREENSHOTS)
      await page.screenshot({ path: `${process.env.WEEK_SCREENSHOTS}/cancelled-week-${width}.png`, fullPage: true });

    await page.getByRole('button', { name: 'Следваща седмица' }).click();
    await expect(page.getByText('Седмица 3 (')).toBeVisible();
    for (const place of places(page)) {
      await expect(place.getByText(/Бази от данни|БД/).first()).toBeVisible();
      await expect(place).not.toContainText('Отпада');
    }

    await page.getByRole('switch', { name: 'Цял семестър' }).click();
    for (const place of places(page)) {
      await expect(place.getByText('Отпада на 22.09, 06.10')).toBeVisible();
      await expect(place.getByText(/Отпада/)).toHaveCount(2);
    }
    await expectFits(page);
    await expectNoSeriousViolations(page);
    if (process.env.WEEK_SCREENSHOTS)
      await page.screenshot({ path: `${process.env.WEEK_SCREENSHOTS}/cancelled-term-${width}.png`, fullPage: true });
  });
}

test('without the term a class shows all its dates', async ({ page }) => {
  await open(page, 390, 500);
  for (const place of places(page)) await expect(place.getByText('Отпада на 22.09, 06.10')).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(0);
});
