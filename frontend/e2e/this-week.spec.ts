import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { FilterOptions, Sheet, Term } from '../src/api/client';
import { RUN, SHEETS } from './fixtures/sheets';

/**
 * The public search opens on the teaching week of today (F4, F6, F11, #483) on a phone. The server is replaced by
 * fixed answers and the clock by a fixed day.
 */

const TERM: Term = {
  termStartDate: '2026-09-14',
  teachingWeeks: 15,
  nonTeachingDays: [{ name: 'Студентски празник', firstDay: '2026-12-08' }],
};
const FILTERS: FilterOptions = {
  teachers: [],
  specialties: [SHEETS[0].specialty],
  courses: [1],
  groups: ['1'],
  studyForms: ['FULL_TIME'],
  academicYears: ['2026/2027'],
  departments: [],
  faculties: [], rooms: [],
};
const weeks = (last: number) => Array.from({ length: last }, (_, i) => i + 1);
const lesson = { ...SHEETS[0].entries[0], day: 'TUESDAY', subgroup: '*' };
const cell = (startHour: number, entry: number) => ({ startHour, colSpan: 2, rowSpan: 1, entries: [entry], shaded: false });
const SHEET: Sheet = {
  ...SHEETS[0],
  entries: [
    { ...lesson, lessonId: 'all', startHour: 1, subject: 'Бази от данни', weekNumbers: weeks(15) },
    { ...lesson, lessonId: 'half', startHour: 3, subject: 'Логика', weeks: 'седм. 1-7', weekNumbers: weeks(7) },
  ],
  days: [
    { day: 'MONDAY', label: 'понеделник', rows: [{ subgroup: 'а', cells: [] }] },
    { day: 'TUESDAY', label: 'вторник', rows: [{ subgroup: 'а', cells: [cell(1, 0), cell(3, 1)] }] },
  ],
};

async function open(page: Page, width: number, termStatus = 200, { termDelay = 0, search = 'course=1' } = {}) {
  await page.setViewportSize({ width, height: 850 });
  await page.clock.setFixedTime(new Date('2026-10-14T10:00:00'));
  await page.route(/\/(api|auth)\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/term' && termDelay) await new Promise((resolve) => setTimeout(resolve, termDelay));
    if (path === '/api/term') return json(termStatus, termStatus === 200 ? TERM : { title: 'broken' });
    if (path === '/api/timetables') return json(200, [RUN]);
    if (path === `/api/timetables/${RUN.id}/filters`) return json(200, FILTERS);
    if (path === `/api/timetables/${RUN.id}/sheets`) return json(200, [SHEET]);
    if (path === `/api/timetables/${RUN.id}/calendars`) return json(200, []);
    return json(path === '/auth/refresh' ? 401 : 404, { title: 'not in the answers of this test' });
  });
  await page.goto(`/?${search}#search`);
}

const sheet = (page: Page) => page.locator('[aria-label^="Разпис "]');
const next = (page: Page) => page.getByRole('button', { name: 'Следваща седмица' });

async function goTo(page: Page, week: number) {
  const label = page.getByText(/^Седмица \d+ \(/);
  const from = Number(/\d+/.exec((await label.textContent()) ?? '')?.[0]);
  for (let shown = from + 1; shown <= week; shown++) {
    await next(page).click();
    // Wait for each step: a click too many would go past the week or wait for a disabled button.
    await expect(label).toContainText(`Седмица ${shown} (`);
  }
}

test('a phone opens on this week, and week 9 and a holiday leave out their classes', async ({ page }) => {
  await open(page, 390);
  await expect(page.getByText('Седмица 5 (нечетна) · 12.10–18.10.2026')).toBeVisible();
  await expect(sheet(page)).toContainText('Вторник, 13.10');
  await expect(sheet(page)).toContainText('Логика');

  await goTo(page, 9);
  await expect(sheet(page)).toContainText('Бази от данни');
  await expect(sheet(page)).not.toContainText('Логика');

  await goTo(page, 13);
  await expect(sheet(page)).toContainText('Неучебен ден: Студентски празник');
  await expect(sheet(page).getByRole('listitem')).toHaveCount(0);

  await page.getByRole('switch', { name: 'Цял семестър' }).click();
  await expect(sheet(page).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('switch', { name: 'Цял семестър' }).click();
  await expect(page.getByText('Седмица 13 (')).toBeVisible();
});

test('without the term the page shows the whole term and no switcher', async ({ page }) => {
  await open(page, 390, 500);
  await expect(sheet(page).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('switch')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const width of [390, 1440]) {
  test(`nothing moves when the term answers after the sheets at ${width} px (design D9.2)`, async ({ page }) => {
    const answered = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/timetables/${RUN.id}/sheets`);
    await open(page, width, 200, { termDelay: 1500 });
    await answered;
    const switcher = page.getByRole('region', { name: 'Учебна седмица' });
    await expect(page.getByRole('switch')).toBeDisabled();
    await expect(sheet(page)).toHaveCount(0);
    const before = await switcher.boundingBox();
    await expect(page.getByText('Седмица 5 (')).toBeVisible();
    await expect(sheet(page)).toBeVisible();
    expect(await switcher.boundingBox()).toEqual(before);
  });

  test(`no control of the switcher moves with the text of the label at ${width} px`, async ({ page }) => {
    await open(page, width);
    await expect(sheet(page)).toBeVisible();
    const toggle = page.getByRole('switch', { name: 'Цял семестър' });
    // The words beside the switch, because its own box slides with the thumb.
    // Measured from the corner of the card, because a click can scroll the page.
    const place = () =>
      page.getByRole('region', { name: 'Учебна седмица' }).evaluate((card) => {
        const words = [...card.querySelectorAll('label > span')].find((e) => e.textContent === 'Цял семестър');
        const [outer, inner] = [card.getBoundingClientRect(), words!.getBoundingClientRect()];
        return { x: inner.x - outer.x, y: inner.y - outer.y, height: outer.height };
      });
    const before = await place();
    await goTo(page, 15);
    expect(await place()).toEqual(before);
    await toggle.click();
    await expect(page.getByText('Всички седмици на семестъра')).toBeVisible();
    expect(await place()).toEqual(before);
  });
}

test('the keyboard focus on the switch is seen, off and on', async ({ page }) => {
  await open(page, 390);
  await expect(page.getByText('Седмица 5 (')).toBeVisible();
  await next(page).focus();
  await page.keyboard.press('Tab');
  const toggle = page.getByRole('switch', { name: 'Цял семестър' });
  await expect(toggle).toBeFocused();
  const ring = page.locator('.MuiSwitch-switchBase');
  for (const on of [false, true]) {
    await expect(toggle).toBeChecked({ checked: on });
    await expect(ring).toHaveCSS('outline', '2px solid rgb(31, 58, 104)');
    if (process.env.WEEK_SCREENSHOTS)
      await page.screenshot({ path: `${process.env.WEEK_SCREENSHOTS}/focus-${on ? 'on' : 'off'}.png` });
    await page.keyboard.press('Space');
  }
});

for (const width of [360, 390, 1366]) {
  test(`the switcher fits a screen of ${width} px and has no serious accessibility problem`, async ({ page }) => {
    await open(page, width);
    await expect(page.getByText('Седмица 5 (')).toBeVisible();
    await expect(sheet(page)).toBeVisible();
    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(scroll).toBeLessThanOrEqual(client);
    if (process.env.WEEK_SCREENSHOTS)
      await page.screenshot({ path: `${process.env.WEEK_SCREENSHOTS}/week-${width}.png`, fullPage: true });

    const { violations } = await new AxeBuilder({ page }).include('[aria-label="Учебна седмица"]').analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
}
