import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { FilterOptions, LessonCancellation, Sheet, SheetEntry, Term, TimeGrid, TimetableStatus } from '../src/api/client';
import { formatDate } from '../src/lib/format';
import { holidayOn, weekDates, weekLabel } from '../src/lib/teachingWeek';
import { expectNoSeriousViolations } from './axe';
import { watchApi } from './server';
import { loginAsStaff, staffToken } from './staff';

/**
 * A class that is not held on one date (F2, #889): staff mark it with the keyboard on „Разписи“, a visitor without a
 * login reads „Отпада на …“ on a phone in that week only, and staff take it back. Client, server and database are
 * real; only the login is answered by staff.ts. The other tests share the published timetable, so the record is
 * withdrawn also when a step fails.
 */
const PHONE = { width: 390, height: 844 };

/** A weekly class, a date on which it is held, and the week of the next time that it runs. */
interface Held {
  entry: SheetEntry;
  /** The full name, as the fields offer it; a class has only the short one. */
  teacher: string;
  /** Of the sheet that has the class. */
  specialty: string;
  date: string;
  week: number;
  nextWeek: number;
}

const headers = () => ({ authorization: `Bearer ${staffToken()}` });

async function read<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path, { headers: headers() });
  expect(response.status(), `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

/** The last dates of the term come first, so a visitor who opens the last week needs few steps. */
function heldClass(sheets: Sheet[], term: Term, teachers: FilterOptions['teachers']): Held | undefined {
  /** Only a name that one teacher has, so the test cannot choose somebody else. */
  const nameOf = (id?: string) => {
    const name = teachers.find((t) => t.id === id)?.name;
    return teachers.filter((t) => t.name === name).length === 1 ? name : undefined;
  };
  const entries = sheets
    .flatMap(({ specialty, entries: all }) => all.map((entry) => ({ specialty, entry })))
    .filter(({ entry }) => !entry.date && !entry.cancelledDates?.length);
  for (let week = term.teachingWeeks - 1; week >= 1; week--) {
    for (const { specialty, entry } of entries) {
      const teacher = nameOf(entry.teacherId);
      if (!teacher) continue;
      const dateIn = (n: number) => (weekDates(term.termStartDate, n) as Record<string, string>)[entry.day];
      const heldIn = (n: number) =>
        !!entry.weekNumbers?.includes(n) && dateIn(n) >= term.termStartDate && !holidayOn(term.nonTeachingDays, dateIn(n));
      if (!heldIn(week)) continue;
      for (let nextWeek = week + 1; nextWeek <= term.teachingWeeks; nextWeek++) {
        if (heldIn(nextWeek)) return { entry, teacher, specialty, date: dateIn(week), week, nextWeek };
      }
    }
  }
  return undefined;
}

const recordsPath = (id: string) => `/api/timetables/${id}/lesson-cancellations`;

async function expectFits(page: Page): Promise<void> {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, 'width of the page').toBeLessThanOrEqual(client);
}

/** Presses Tab until the control has the focus. */
async function tabTo(page: Page, control: ReturnType<Page['getByRole']>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (await control.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(control, 'reached with Tab').toBeFocused();
}

/** Steps the visitor to a teaching week. */
async function goToWeek(page: Page, term: Term, week: number): Promise<void> {
  const label = page.getByText(/^Седмица \d+ \(/);
  await expect(label).toBeVisible();
  for (let i = 0; i < term.teachingWeeks; i++) {
    const shown = Number(/\d+/.exec((await label.textContent()) ?? '')?.[0]);
    if (shown === week) break;
    await page.getByRole('button', { name: shown < week ? 'Следваща седмица' : 'Предишна седмица' }).click();
    await expect(label).not.toHaveText(weekLabel(term.termStartDate, shown));
  }
  await expect(label).toHaveText(weekLabel(term.termStartDate, week));
}

test.describe('a class that is not held on one date', () => {
  let timetable: TimetableStatus;
  let held: Held;
  let term: Term;
  let grid: TimeGrid;

  test.beforeEach(async ({ request }) => {
    const published = (await read<TimetableStatus[]>(request, '/api/timetables')).filter((t) => t.publication === 'PUBLISHED');
    // The public search shows the newest one.
    timetable = published.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))[0];
    term = await read<Term>(request, '/api/term');
    grid = await read<TimeGrid>(request, '/api/time-grid');
    const { teachers } = await read<FilterOptions>(request, `/api/timetables/${timetable.id}/filters`);
    const found = heldClass(await read<Sheet[]>(request, `/api/timetables/${timetable.id}/sheets`), term, teachers);
    if (!found) throw new Error(`No weekly class of ${timetable.id} runs on two teaching days`);
    held = found;
  });

  test.afterEach(async ({ request }) => {
    if (!held) return;
    for (const { id, lessonId, date } of await read<LessonCancellation[]>(request, recordsPath(timetable.id))) {
      if (lessonId !== held.entry.lessonId || date !== held.date) continue;
      const response = await request.delete(`${recordsPath(timetable.id)}/${id}`, { headers: headers() });
      expect(response.status(), 'record withdrawn after the test').toBe(204);
    }
  });

  test('staff mark it, a visitor reads it in that week only, and staff take it back', async ({ page, browser }) => {
    const { entry, teacher, specialty, date, week, nextWeek } = held;
    const short = `${date.slice(8)}.${date.slice(5, 7)}`;
    const text = `Отпада на ${short}`;
    console.log(`Class ${entry.lessonId} (${entry.subject}) of ${teacher} on ${date}, week ${week}, next in week ${nextWeek}`);

    const onlyServer = watchApi(page);
    await loginAsStaff(page);
    await page.goto('/#timetables');
    await page.getByRole('combobox', { name: 'Разпис' }).click();
    await page.locator(`[role="option"][data-value="${timetable.id}"]`).click();
    // The sheets below show the teacher too, so the text of the class can be read there.
    const teacherField = page.getByRole('combobox', { name: 'Преподавател' });
    await teacherField.fill(teacher);
    await page.getByRole('option', { name: teacher, exact: true }).first().click();
    // The page shows 10 sheets at first and a teacher may have more, so the specialty brings the sheet of the class (#885).
    const filtered = page.waitForResponse(
      (r) => r.url().includes('/sheets?') && [...new URL(r.url()).searchParams.values()].includes(specialty),
    );
    await page.getByRole('combobox', { name: 'Специалност' }).click();
    await page.getByRole('option', { name: specialty, exact: true }).click();
    await filtered;
    const card = page.getByRole('region', { name: 'Отпаднали занятия' });
    const opener = card.getByRole('button', { name: 'Отбележи отпаднало занятие' });
    await expect(opener).toBeEnabled();
    const sheets = page.locator('[aria-label^="Разпис "]');
    await expect(sheets.first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Покажи още/ }), 'every sheet is shown').toHaveCount(0);
    await expect(sheets.getByText(text)).toHaveCount(0);

    // From here with the keyboard alone, on a phone.
    await page.setViewportSize(PHONE);
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Отбележи отпаднало занятие' });
    await tabTo(page, dialog.getByLabel('Дата'));
    await page.keyboard.type(formatDate(date).replace(' г.', ''));
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('combobox', { name: 'Преподавател' })).toBeFocused();
    await page.keyboard.type(teacher);
    await expect(page.getByRole('option', { name: teacher, exact: true }).first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    // A teacher can have the same subject in the same room twice on one day, for other groups: the start tells them apart (#963).
    const start = grid.hours.find((h) => h.index === entry.startHour)?.start;
    expect(start, `start of hour ${entry.startHour}`).toBeTruthy();
    const row = dialog.getByRole('listitem').filter({ hasText: `${start} – ` }).filter({ hasText: entry.subject }).filter({ hasText: `зала ${entry.room}` });
    const mark = row.getByRole('button', { name: /^Отпада: / });
    await expect(mark).toBeVisible();
    await expectFits(page);
    await expectNoSeriousViolations(page);
    if (process.env.CANCEL_SCREENSHOTS) await page.screenshot({ path: `${process.env.CANCEL_SCREENSHOTS}/dialog-390.png` });
    await tabTo(page, mark);
    await page.keyboard.press('Enter');
    await expect(row.getByText(text)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();

    const restore = card.getByRole('button', { name: new RegExp(`^Възстанови: .*${formatDate(date)}`) });
    await expect(restore).toHaveCount(1);
    await expectFits(page);
    // The grids of the sheets below the card scroll here, so each takes the focus (#935).
    await expect(sheets.first()).toHaveAttribute('tabindex', '0');
    await expectNoSeriousViolations(page);
    if (process.env.CANCEL_SCREENSHOTS) await page.screenshot({ path: `${process.env.CANCEL_SCREENSHOTS}/card-390.png`, fullPage: true });
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(sheets.getByText(text).first()).toBeVisible();
    await expectNoSeriousViolations(page);
    if (process.env.CANCEL_SCREENSHOTS) await page.screenshot({ path: `${process.env.CANCEL_SCREENSHOTS}/card-1400.png` });

    const context = await browser.newContext({ viewport: PHONE });
    try {
      const visitor = await context.newPage();
      const asked: string[] = [];
      visitor.on('request', (r) => asked.push(r.url()));
      await visitor.goto('/#search');
      await visitor.getByRole('combobox', { name: 'Преподавател' }).fill(teacher);
      await visitor.getByRole('option', { name: teacher, exact: true }).first().click();
      const teacherWeek = visitor.getByRole('region', { name: 'Седмицата на преподавателя' });
      await expect(teacherWeek).toBeVisible();
      await goToWeek(visitor, term, week);
      await expect(teacherWeek.getByText(text)).toHaveCount(1);
      await expectFits(visitor);
      await goToWeek(visitor, term, nextWeek);
      await expect(teacherWeek.getByRole('listitem').filter({ hasText: entry.subject }).first()).toBeVisible();
      await expect(teacherWeek.getByText(/Отпада/)).toHaveCount(0);
      expect(asked.filter((url) => url.includes('lesson-cancellations')), 'calls of a visitor for the records').toEqual([]);
    } finally {
      await context.close();
    }

    await restore.focus();
    await page.keyboard.press('Enter');
    const question = page.getByRole('dialog', { name: 'Възстановяване на занятие' });
    await expect(question).toContainText(entry.subject);
    await expect(question).toContainText(formatDate(date));
    await expectNoSeriousViolations(page);
    await tabTo(page, question.getByRole('button', { name: 'Възстанови' }));
    await page.keyboard.press('Enter');
    await expect(question).toBeHidden();
    await expect(restore).toHaveCount(0);
    await expect(sheets.first()).toBeVisible();
    await expect(sheets.getByText(text)).toHaveCount(0);
    await onlyServer();
  });

  test('a refusal comes into view on a phone, each time (D8.1)', async ({ page }) => {
    const { entry, teacher, date } = held;
    // Only the refusals are answered here: the real server has no reason to refuse this class.
    let refused = 0;
    await page.route(`**${recordsPath(timetable.id)}`, (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      refused++;
      return route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ detail: 'Разписът не е публикуван' }) });
    });
    await loginAsStaff(page);
    await page.goto('/#timetables');
    await page.getByRole('combobox', { name: 'Разпис' }).click();
    await page.locator(`[role="option"][data-value="${timetable.id}"]`).click();
    // So low that the message lies below the visible part of the dialog also after a single class.
    await page.setViewportSize({ width: 390, height: 420 });
    await page.getByRole('button', { name: 'Отбележи отпаднало занятие' }).click();
    const dialog = page.getByRole('dialog', { name: 'Отбележи отпаднало занятие' });
    await dialog.getByLabel('Дата').fill(formatDate(date).replace(' г.', ''));
    await dialog.getByRole('combobox', { name: 'Преподавател' }).fill(teacher);
    await page.getByRole('option', { name: teacher, exact: true }).first().click();
    const mark = dialog.getByRole('button', { name: /^Отпада: / }).first();
    await expect(dialog.getByText(entry.subject).first()).toBeVisible();
    const message = dialog.getByRole('alert').filter({ hasText: 'Занятието не е отбелязано. Разписът не е публикуван' });
    for (let attempt = 1; attempt <= 2; attempt++) {
      await mark.click();
      await expect.poll(() => refused).toBe(attempt);
      await expect(mark).toBeEnabled();
      await expect(message).toBeInViewport({ ratio: 0.9 });
      if (process.env.CANCEL_SCREENSHOTS) await page.screenshot({ path: `${process.env.CANCEL_SCREENSHOTS}/refused-${attempt}-390.png` });
      // Back to the first class, as a reader who tries again.
      await mark.scrollIntoViewIfNeeded();
    }
  });
});
