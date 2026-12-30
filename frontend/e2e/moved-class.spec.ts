import { expect, test, type Page } from '@playwright/test';
import type { FilterOptions, Sheet, Term, TimetableStatus } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { RUN, SHEETS } from './fixtures/sheets';

/**
 * The public search says when the timetable was published and where a moved class was before (F2, F10, F11, #895), on
 * a phone and on a wide screen. The server is replaced by fixed answers and the clock by a fixed day of teaching week 2.
 */

const TEACHER = 't1';
const PUBLISHED: TimetableStatus = {
  ...RUN,
  publishedAt: '2026-10-12T10:00:00Z',
  replacedTimetableId: '50505050-5050-4050-8050-505050505051',
};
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
/** A moved class of one hour in the narrowest cell, and a cell of a moved even-week class (grey) and an odd-week one. */
const SHEET: Sheet = {
  ...SHEETS[0],
  entries: [
    { ...lesson, lessonId: 'all', startHour: 1, hours: 1, subject: 'Бази от данни', subjectShort: 'БД', weekNumbers: [...weeks(1), ...weeks(0)], cancelledDates: ['2026-09-22'], earlier: { day: 'THURSDAY', startHour: 11, room: 'ЛАБОРАТОРИЯ-1202-ТВ' } },
    { ...lesson, lessonId: 'even', startHour: 3, subject: 'Логика', subjectShort: 'ЛОГ', parity: 'EVEN', weekNumbers: weeks(0), earlier: { day: 'MONDAY', startHour: 3, room: '202 ТВ' } },
    { ...lesson, lessonId: 'odd', startHour: 3, subject: 'Физика', subjectShort: 'ФИЗ', parity: 'ODD', weekNumbers: weeks(1) },
  ],
  days: [
    {
      day: 'TUESDAY',
      label: 'вторник',
      rows: [{
        subgroup: 'а',
        cells: [
          { startHour: 1, colSpan: 1, rowSpan: 1, entries: [0], shaded: false },
          { startHour: 2, colSpan: 1, rowSpan: 1, entries: [], shaded: false },
          { startHour: 3, colSpan: 2, rowSpan: 1, entries: [1, 2], shaded: false },
          ...Array.from({ length: 9 }, (_, i) => ({ startHour: 5 + i, colSpan: 1, rowSpan: 1, entries: [], shaded: false })),
        ],
      }],
    },
  ],
};

async function open(page: Page, width: number, search = `teacher=${TEACHER}`) {
  await page.setViewportSize({ width, height: 850 });
  await page.clock.setFixedTime(new Date('2026-09-23T10:00:00'));
  await page.route(/\/(api|auth)\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/term') return json(200, TERM);
    if (path === '/api/timetables') return json(200, [PUBLISHED]);
    if (path === `/api/timetables/${RUN.id}/filters`) return json(200, FILTERS);
    if (path === `/api/timetables/${RUN.id}/sheets`) return json(200, [SHEET]);
    if (path === `/api/timetables/${RUN.id}/calendars`) return json(200, []);
    return json(path === '/auth/refresh' ? 401 : 404, { title: 'not in the answers of this test' });
  });
  await page.goto(`/?${search}#search`);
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
  // In the grid the text must not run out of its cell either.
  const wide = await page.locator('td .earlier').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).length);
  expect(wide, 'texts wider than their cell').toBe(0);
}

const LINE = 'Публикуван на 12.10.2026 г. 2 преместени занятия спрямо предишния публикуван разпис.';
const shots = process.env.WEEK_SCREENSHOTS;

for (const width of [360, 390, 1366]) {
  test(`a moved class says where it was at ${width} px`, async ({ page }) => {
    await open(page, width);
    await expect(page.getByText('Седмица 2 (')).toBeVisible();
    for (const [name, moved] of [['week', 2], ['next', 1], ['term', 2]] as const) {
      if (name === 'next') await page.getByRole('button', { name: 'Следваща седмица' }).click();
      if (name === 'term') await page.getByRole('switch', { name: 'Цял семестър' }).click();
      await expect(page.getByText(LINE, { exact: true })).toBeVisible();
      for (const place of places(page)) {
        await expect(place.getByText(/^променено: /)).toHaveCount(moved);
        await expect(place.getByText('променено: беше четвъртък, 17:15, зала ЛАБОРАТОРИЯ-1202-ТВ')).toBeVisible();
      }
      await expectFits(page);
      await expectNoSeriousViolations(page);
      if (shots) await page.screenshot({ path: `${shots}/moved-${name}-${width}.png`, fullPage: true });
    }
  });

  test(`the line stands below the count of the sheets at ${width} px`, async ({ page }) => {
    await open(page, width, 'course=1');
    const [count, line] = [page.getByRole('status'), page.getByText(LINE, { exact: true })];
    await expect(line).toBeVisible();
    const [above, below] = [await count.boundingBox(), await line.boundingBox()];
    expect(below!.y).toBeGreaterThanOrEqual(above!.y + above!.height - 1);
    expect(below!.y).toBeLessThan(above!.y + above!.height + 16);
    await expectFits(page);
    await expectNoSeriousViolations(page);
  });
}
