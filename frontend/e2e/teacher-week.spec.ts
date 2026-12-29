import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { FilterOptions, Sheet } from '../src/api/client';
import { RUN, SHEETS } from './fixtures/sheets';

/**
 * The week of a teacher on the public search (F11, #553) in a real browser, because jsdom has no layout.
 * The server is replaced by fixed answers: one lecture for four groups, with long names.
 */

const TEACHER = 't1';
const FILTERS: FilterOptions = {
  teachers: [{ id: TEACHER, name: 'доц. д-р Иванов' }],
  specialties: [SHEETS[0].specialty],
  courses: [1],
  groups: ['1', '2', '3', '4'],
  studyForms: ['FULL_TIME'],
  academicYears: ['2026/2027'],
  departments: [],
  faculties: [], rooms: [],
};
const LECTURE = {
  ...SHEETS[0].entries[0],
  lessonId: 'shared',
  subgroup: '*',
  subject: 'Проектиране на човеко-машинен интерфейс и взаимодействие',
  teacherId: TEACHER,
  weeks: 'нечетна седм.',
};
const CELL = { startHour: LECTURE.startHour, colSpan: LECTURE.hours, rowSpan: 1, entries: [0], shaded: false };
const FOUND: Sheet[] = FILTERS.groups.map((group) => ({
  ...SHEETS[0],
  key: `teacher-${group}`,
  group,
  entries: [LECTURE],
  days: [{ day: 'MONDAY', label: 'понеделник', rows: [{ subgroup: 'а', cells: [CELL] }] }],
}));

for (const width of [360, 390, 1366]) {
  test(`the list fits a screen of ${width} px and has no serious accessibility problem`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.route(/\/(api|auth)\//, (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (status: number, body: unknown) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (path === '/api/timetables') return json(200, [RUN]);
      if (path === `/api/timetables/${RUN.id}/filters`) return json(200, FILTERS);
      if (path === `/api/timetables/${RUN.id}/sheets`) return json(200, FOUND);
      if (path === `/api/timetables/${RUN.id}/calendars`) return json(200, []);
      return json(path === '/auth/refresh' ? 401 : 404, { title: 'not in the answers of this test' });
    });
    await page.goto(`/?teacher=${TEACHER}#search`);

    const week = page.getByRole('region', { name: 'Седмицата на преподавателя' });
    await expect(week.getByRole('listitem')).toHaveCount(1);
    await expect(week).toContainText('група 1, група 2, група 3, група 4');
    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(scroll).toBeLessThanOrEqual(client);

    const { violations } = await new AxeBuilder({ page }).include('[aria-label="Седмицата на преподавателя"]').analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
}
