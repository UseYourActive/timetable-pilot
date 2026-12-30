import { expect, test, type Page } from '@playwright/test';
import type { TeacherWeeklyCommitments, WeeklyCommitment } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';

/**
 * „От перфокартата“ on „Преподаватели“ (F6, #900) on a phone and on a wide screen, with the longest texts: a note of
 * 250 characters without a space, one with markup and one with two lines. The server is replaced by fixed answers.
 */

const TEACHER = 'ДОЦ ИЗМИСЛЕН ПРЕПОДАВАТЕЛ';
const LONG = 'абвгд'.repeat(50);
const OTHER = 'ДРУГА ЗАЕТОСТ (КОМИСИИ, ДЗ, ДИ, ХОНОРУВАНИ)';
const COMMITMENTS: WeeklyCommitment[] = [
  { day: 'MONDAY', from: '17:15', to: '18:45', kind: OTHER, notes: [LONG, '<b>x</b>'], liftable: true, lifted: false },
  { day: 'TUESDAY', from: '13:00', to: '15:00', kind: 'КАТЕДРЕН СЪВЕТ', notes: [], liftable: false, lifted: false },
  { day: 'WEDNESDAY', from: '08:00', to: '12:00', kind: OTHER, notes: ['Първи ред\nвтори ред'], liftable: true, lifted: true },
];
const LIST: TeacherWeeklyCommitments[] = [{ teacher: TEACHER, commitments: COMMITMENTS }];

async function open(page: Page, width: number, refuse = false) {
  await page.setViewportSize({ width, height: 850 });
  await page.route(/\/(api|auth)\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/auth/refresh') return json(200, { accessToken: 'made-up', expiresIn: 3600, roles: ['staff'] });
    if (path === '/api/teacher-availability') return json(200, [{ teacher: TEACHER, slots: [] }]);
    if (path === '/api/teacher-commitments') {
      if (request.method() === 'GET') return json(200, LIST);
      // Long enough that the switch is really disabled and loses the focus, as with a server.
      await new Promise((done) => setTimeout(done, 200));
      if (refuse) return json(400, { title: 'Bad Request', detail: 'Последният импорт няма такава седмична заетост.' });
      return json(200, { ...COMMITMENTS[0], lifted: (request.postDataJSON() as { lifted: boolean }).lifted });
    }
    if (path === '/api/datasets' || path === '/api/timetables') return json(200, []);
    return json(404, { title: 'not in the answers of this test' });
  });
  await page.goto('/#teachers');
  await page.getByRole('combobox', { name: 'Преподавател' }).click();
  await page.getByRole('option', { name: TEACHER }).click();
}

async function expectFits(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, 'width of the page').toBeLessThanOrEqual(client);
}

for (const width of [360, 1366]) {
  test(`the commitments of a teacher fit and work with the keyboard at ${width} px`, async ({ page }) => {
    await open(page, width);
    const list = page.getByRole('region', { name: 'От перфокартата' });
    await expect(list.getByRole('row')).toHaveCount(1 + COMMITMENTS.length);
    await expect(list.getByText(LONG)).toBeVisible();
    await expect(list.getByText('<b>x</b>')).toBeVisible();
    await expect(list.getByRole('switch')).toHaveCount(2);
    await expectFits(page);
    // The list itself has nothing to scroll either: every switch is in sight.
    const box = await list.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
    expect(box.scroll, 'width of the list').toBeLessThanOrEqual(box.client);

    const first = list.getByRole('switch', { name: 'Не е заетост: понеделник, 17:15–18:45' });
    await page.getByRole('combobox', { name: 'Преподавател' }).focus();
    for (let i = 0; i < 5 && !(await first.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
    await page.keyboard.press('Space');
    await expect(first).toBeChecked();
    // The switch was disabled while it was saved; the keyboard goes on from the same place. It shows the new state
    // before that, and Chromium names a control just disabled as focused for a moment, so wait for the end first.
    await expect(first).toBeEnabled();
    await expect(first).toBeFocused();
    await page.keyboard.press('Space');
    await expect(first).not.toBeChecked();
    await expect(page.getByText('Има незаписани промени')).toHaveCount(0);

    await expectNoSeriousViolations(page);
    if (process.env.WEEK_SCREENSHOTS)
      await page.screenshot({ path: `${process.env.WEEK_SCREENSHOTS}/teacher-commitments-${width}.png`, fullPage: true });
  });
}

test('a refused switch goes back and names the reason on a phone', async ({ page }) => {
  await open(page, 360, true);
  const first = page.getByRole('switch', { name: 'Не е заетост: понеделник, 17:15–18:45' });
  await first.click();
  await expect(page.getByText('Не е записано. Последният импорт няма такава седмична заетост.')).toBeVisible();
  await expect(first).not.toBeChecked();
  await expectFits(page);
  await expectNoSeriousViolations(page);
});
