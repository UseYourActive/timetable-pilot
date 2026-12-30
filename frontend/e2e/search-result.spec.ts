import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FilterOptions } from '../src/api/client';
import { RUN, SHEETS } from './fixtures/sheets';

/**
 * The public search shows the timetable found by faculty number at once, on every screen size (F10,
 * #552): below `md` the cards above it are taller than the screen. The server is replaced by fixed answers.
 */

const FILTERS: FilterOptions = {
  teachers: [],
  specialties: [SHEETS[0].specialty],
  courses: [1, 2],
  groups: ['1'],
  studyForms: ['FULL_TIME'],
  academicYears: ['2026/2027'],
  departments: [],
  faculties: [], rooms: [],
};
/** Two numbers with a timetable each; 429 is refused and every other number is unknown. */
const STUDENTS: Record<string, number> = { '99210001': 0, '99210002': 1 };

async function answerAsServer(page: Page) {
  await page.route(/\/(api|auth)\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/auth/refresh') return json(401, { title: 'no session' });
    if (path === '/api/timetables') return json(200, [RUN]);
    if (path === `/api/timetables/${RUN.id}/filters`) return json(200, FILTERS);
    if (path === `/api/timetables/${RUN.id}/sheets`) {
      // The second course has nothing, so the page stays short after the answer; the wait shows the page without a result.
      const none = new URL(route.request().url()).searchParams.get('course') === '2';
      return new Promise((done) => setTimeout(done, 300)).then(() => json(200, none ? [] : [SHEETS[0]]));
    }
    if (path === `/api/timetables/${RUN.id}/calendars`) return json(200, []);
    const number = /^\/api\/students\/(.+)\/timetable$/.exec(path)?.[1];
    if (number) {
      // The wait shows the page without the message of the lookup before.
      return new Promise((done) => setTimeout(done, 300)).then(() => {
        if (number === '429') return json(429, { title: 'too many' });
        if (number in STUDENTS)
          return json(200, { timetableId: RUN.id, subgroup: 'а', sheets: [SHEETS[STUDENTS[number]]] });
        return json(404, { title: 'unknown number' });
      });
    }
    return json(404, { title: 'not in the answers of this test' });
  });
}

/** The lookups that fail, with the message each leaves in the card of the number. */
const FAILURES = [
  ['404', /Няма публикуван разпис за този факултетен номер/],
  ['429', /Твърде много опити/],
] as const;

const count = (page: Page) => page.getByRole('status');
const courseFilter = (page: Page) => page.getByRole('combobox', { name: 'Курс' });
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

async function lookUp(page: Page, number: string) {
  await page.getByLabel('Факултетен номер').fill(number);
  await page.getByRole('button', { name: 'Покажи разписа' }).click();
}

/** Scrolls as a reader does who goes back up to the field, and says where the page stands. */
async function scrollTo(page: Page, field: Locator) {
  await field.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  const position = await scrollY(page);
  expect(position).toBeGreaterThan(0);
  return position;
}

/** The count and the first line of the sheet of this student are on the screen, and the count has the focus. */
async function expectResultInView(page: Page, number: string) {
  const { specialty, course, group } = SHEETS[STUDENTS[number]];
  const sheet = page.locator(`[aria-label^="Разпис ${specialty} ${course} курс група ${group}"]`);
  await expect(count(page)).toBeFocused();
  await expect(count(page)).toBeInViewport({ ratio: 1 });
  // The heading of the list by day (phone) or the first row of the grid.
  await expect(sheet.getByRole('heading').or(sheet.getByRole('row')).first()).toBeInViewport({ ratio: 1 });
}

for (const [width, height] of [
  [360, 740],
  [390, 850],
  [1366, 850],
]) {
  test.describe(`${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test.beforeEach(async ({ page }) => {
      await answerAsServer(page);
      await page.goto('/#search');
      await expect(courseFilter(page)).toBeVisible();
    });

    test('each of two lookups brings its result into view', async ({ page }) => {
      await lookUp(page, '99210001');
      await expectResultInView(page, '99210001');
      await lookUp(page, '99210002');
      await expectResultInView(page, '99210002');
    });

    for (const [number, message] of FAILURES) {
      test(`an answer ${number} keeps the scroll position`, async ({ page }) => {
        await page.getByLabel('Факултетен номер').fill(number);
        // Not at the top, so a jump in either direction shows.
        await page.evaluate(() => window.scrollTo(0, 40));
        const before = await scrollY(page);
        await page.getByRole('button', { name: 'Покажи разписа' }).click();
        await expect(page.getByText(message)).toBeInViewport({ ratio: 1 });
        expect(await scrollY(page)).toBe(before);
      });

      test(`an answer ${number} after a found timetable keeps the scroll position`, async ({ page }) => {
        await lookUp(page, '99210001');
        await expectResultInView(page, '99210001');
        const field = page.getByLabel('Факултетен номер');
        await field.fill(number);
        const before = await scrollTo(page, field);
        await field.press('Enter');
        await expect(page.getByText(message)).toBeInViewport({ ratio: 1 });
        await expect(count(page)).toHaveCount(0);
        expect(await scrollY(page)).toBe(before);
      });
    }

    test('choosing a filter moves neither the page nor the focus', async ({ page }) => {
      await courseFilter(page).click();
      const before = await scrollY(page);
      await page.getByRole('option', { name: '1', exact: true }).click();
      await expect(count(page)).toHaveText('Намерен е 1 разпис.');
      await expect(courseFilter(page)).toBeFocused();
      expect(await scrollY(page)).toBe(before);
    });

    for (const [course, answer] of [
      ['1', 'Намерен е 1 разпис.'],
      ['2', /Няма/],
    ] as const) {
      test(`choosing course ${course} after a found timetable moves neither the page nor the focus`, async ({ page }) => {
        await lookUp(page, '99210001');
        await expectResultInView(page, '99210001');
        const before = await scrollTo(page, courseFilter(page));
        await courseFilter(page).click();
        await page.getByRole('option', { name: course, exact: true }).click();
        // While the answer is on its way the old result is gone and the page is at its shortest.
        await expect(count(page)).toHaveCount(0);
        expect(await scrollY(page)).toBe(before);
        await expect(page.getByText(answer)).toBeVisible();
        await expect(courseFilter(page)).toBeFocused();
        expect(await scrollY(page)).toBe(before);
      });
    }
  });
}

// The message of a failed lookup makes the page longer, so it also counts as content that goes away.
// On the wide screen the page scrolls without a timetable only when the window is low.
for (const [width, height] of [
  [360, 740],
  [390, 850],
  [1366, 500],
]) {
  test.describe(`${width} × ${height}, one failed lookup after another`, () => {
    test.use({ viewport: { width, height } });

    for (const afterFound of [false, true]) {
      for (const [number, message] of FAILURES) {
        test(`404, then ${number}${afterFound ? ', after a found timetable' : ''} keeps the scroll position`, async ({ page }) => {
          await answerAsServer(page);
          await page.goto('/#search');
          await expect(courseFilter(page)).toBeVisible();
          if (afterFound) {
            await lookUp(page, '99210001');
            await expectResultInView(page, '99210001');
            // At the top nothing has to be held, so the first failure leaves the page at its own height.
            await page.evaluate(() => window.scrollTo(0, 0));
          }
          await lookUp(page, '404');
          await expect(page.getByText(FAILURES[0][1])).toBeVisible();

          const field = page.getByLabel('Факултетен номер');
          await field.fill(number);
          const before = await scrollTo(page, field);
          await field.press('Enter');
          // While the answer is on its way the old message is gone and the page is at its shortest.
          await expect(page.getByText(FAILURES[0][1])).toHaveCount(0);
          expect(await scrollY(page)).toBe(before);
          await expect(page.getByText(message)).toBeInViewport({ ratio: 1 });
          expect(await scrollY(page)).toBe(before);
        });
      }
    }
  });
}
