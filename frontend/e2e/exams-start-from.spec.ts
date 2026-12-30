import { expect, test, type Page } from '@playwright/test';
import type { Schemas } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';

/**
 * „Започни от“ and „Преместени изпити“ on „Изпити“ (F2, F8, #952) on a phone and on a wide screen. The server is
 * replaced by fixed answers; exams.spec.ts starts a run against the real one.
 */

type Run = Schemas['ExamScheduleStatus'];
const SESSION_NAME = 'Зимна изпитна сесия на всички факултети и катедри за учебната 2026/2027 година';
const SOURCE = '50505050-5050-4050-8050-000000000952';
const RUN: Run = {
  id: 'r1', sessionId: 's1', sessionName: SESSION_NAME, kind: 'REGULAR', studyForm: 'FULL_TIME', firstDay: '2027-01-25',
  lastDay: '2027-02-12', status: 'SOLVED', exams: 438, unassigned: 0, createdAt: '2026-12-30T09:20:05Z',
  score: '0hard/-182soft', hardScore: 0, feasible: true, publication: 'DRAFT', version: 1,
};
const CONTINUED: Run = { ...RUN, id: 'r2', createdAt: '2026-12-30T10:20:05Z', sourceExamScheduleId: SOURCE, moved: 22 };
const PUBLISHED: Run = { ...RUN, id: SOURCE, publication: 'PUBLISHED', publishedAt: '2026-12-30T09:30:00Z' };
const SESSION: Schemas['ExamSessionSummary'] = {
  id: 's1', name: SESSION_NAME, importedAt: '2026-12-01T10:00:00Z', kind: 'REGULAR', studyForm: 'FULL_TIME',
  firstDay: '2027-01-25', lastDay: '2027-02-12', exams: 438,
};

/** Answers like the server and refuses every start; the bodies of the starts are collected. */
async function answerAsServer(page: Page, runs: Run[], staff = true) {
  const started: unknown[] = [];
  await page.route(/\/(api|auth)\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/refresh') {
      return staff
        ? route.fulfill({ json: { accessToken: 'made-up', expiresIn: 3600, roles: ['staff'] } })
        : route.fulfill({ status: 401, json: { title: 'no session' } });
    }
    if (path === '/api/exam-schedules' && route.request().method() === 'POST') {
      started.push(route.request().postDataJSON());
      return route.fulfill({
        status: 400,
        json: { status: 400, detail: `Изпитният график ${SOURCE} е от друга сесия: изберете график от същата сесия` },
      });
    }
    if (path === '/api/exam-schedules') return route.fulfill({ json: runs });
    if (path === '/api/exam-sessions') return route.fulfill({ json: [SESSION] });
    if (path.endsWith('/weekly-check')) return route.fulfill({ json: { state: 'NO_TIMETABLE', classes: 0, uncheckedExaminers: [] } });
    if (path.startsWith('/api/exam-schedules/') || /^\/api\/(datasets|timetables)$/.test(path)) return route.fulfill({ json: [] });
    return route.fulfill({ status: 404, json: { title: 'not in the answers of this test' } });
  });
  return started;
}

const field = (page: Page, label: string) => page.getByRole('combobox', { name: label, exact: true });

/** The page does not scroll sideways, and no part of the form and of the chosen run is cut off. */
async function expectNothingCutOff(page: Page) {
  const cut = await page.evaluate(() => {
    const form = [...document.querySelectorAll('form')].find((f) => f.textContent?.includes('Започни от'))!;
    const line = [...document.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Преместени изпити'))!;
    return [document.documentElement, form, ...form.querySelectorAll('*'), line, line.parentElement!]
      // The hidden native input and the legend of the outline are not read by anybody.
      .filter((e) => !e.closest('[aria-hidden="true"]') && e.clientWidth > 1 && e.scrollWidth > e.clientWidth + 1)
      .map((e) => `${e.tagName} ${e.className}`);
  });
  expect(cut, 'parts that are cut off or make the page scroll sideways').toEqual([]);
}

for (const width of [360, 900, 1280]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 850 } });

    test('staff start from the published schedule with the keyboard only', async ({ page }, testInfo) => {
      const started = await answerAsServer(page, [CONTINUED, RUN, PUBLISHED]);
      await page.goto('/#exams');
      await expect(page.getByText('Преместени изпити: 22 от 438', { exact: true })).toBeVisible();
      await expectNothingCutOff(page);
      await field(page, 'Сесия').focus();
      await page.keyboard.press('Tab');
      await expect(field(page, 'Започни от')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('option')).toHaveCount(4);
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('option', { name: /0hard\/-182soft \(Публикуван\)$/ })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Време (секунди)')).toBeFocused();
      await page.keyboard.press('Tab');
      const generate = page.getByRole('button', { name: 'Генерирай' });
      await expect(generate).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(
        page.getByText('Изпитният график не беше стартиран. Изпитният график е от друга сесия: изберете график от същата сесия', { exact: true }),
      ).toBeVisible();
      expect(started).toEqual([{ sessionId: 's1', timeLimitSeconds: 60, fromExamScheduleId: SOURCE }]);
      await expect(field(page, 'Започни от')).toHaveText(/\(Публикуван\)$/);
      await expectNothingCutOff(page);
      const box = (await generate.boundingBox())!;
      expect(box.x + box.width, 'the button ends inside the card').toBeLessThanOrEqual(width - 16);
      await expectNoSeriousViolations(page);
      await page.screenshot({ path: testInfo.outputPath('exams-start-from.png') });
    });
  });
}

test('without a solved schedule the field is disabled and stays readable', async ({ page }) => {
  await answerAsServer(page, [{ ...RUN, status: 'FAILED', publication: undefined }]);
  await page.goto('/#exams');
  await expect(page.getByRole('button', { name: 'Генерирай' })).toBeEnabled();
  const select = field(page, 'Започни от');
  await expect(select).toHaveAttribute('aria-disabled', 'true');
  await expect(select).toHaveText('Празен график');
  // axe leaves disabled controls out: text.secondary of the theme is 7.6:1 on the white card.
  for (const text of [select, page.locator('.MuiInputLabel-root', { hasText: 'Започни от' })]) {
    await expect(text).toHaveCSS('color', 'rgb(75, 85, 99)');
    await expect(text).toHaveCSS('-webkit-text-fill-color', 'rgb(75, 85, 99)');
    await expect(text).toHaveCSS('opacity', '1');
  }
});

test('a visitor sees neither the field nor the line', async ({ page }) => {
  await answerAsServer(page, [{ ...CONTINUED, publication: 'PUBLISHED', publishedAt: '2026-12-30T11:00:00Z' }], false);
  await page.goto('/#exams');
  await expect(page.getByRole('heading', { name: /^Редовна сесия, редовно обучение/ })).toBeVisible();
  await expect(field(page, 'Започни от')).toHaveCount(0);
  await expect(page.getByText(/Преместени изпити|Преместен е изпит/)).toHaveCount(0);
});
