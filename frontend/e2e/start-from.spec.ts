import { expect, test, type Page } from '@playwright/test';
import type { DatasetSummary, TimetableStatus } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { RUN } from './fixtures/sheets';

/** „Започни от“ on „Генериране“: continue from the timetable of an older import (F2, #897). */

const TOKEN = `x.${btoa(JSON.stringify({ preferred_username: 'planner' }))}.y`;
const LONG_NAMES = {
  'with spaces': 'Зимен семестър 2026/2027 на всички факултети и катедри '.padEnd(80, 'данни '),
  'without spaces': 'perfokarti_'.padEnd(75, 'x') + '.json',
};
const NEW_DATA = '50505050-5050-4050-8050-000000000897';
const SENTENCE = '249 занятия са разпознати, 1 е ново, 2 отпадат. Задочните занятия се планират отначало.';

function dataset(id: string, name: string, importedAt: string): DatasetSummary {
  return {
    id, name, importedAt, teachers: 29, perfokartas: 60, rows: 645, fullTimeRows: 400, partTimeRows: 245, lessons: 250,
    courseProjects: 0, memberships: 0, warnings: [],
  };
}

/** Answers like the server; the bodies of the started runs are collected in `started`. */
async function answerAsServer(page: Page, name: string, held?: Promise<void>) {
  const started: unknown[] = [];
  await page.route(/\/(api|auth)\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/auth/refresh') return json(200, { accessToken: TOKEN, expiresIn: 300, roles: ['staff'] });
    if (url.pathname === '/api/timetables' && request.method() === 'POST') {
      started.push(request.postDataJSON());
      return json(409, { title: 'Conflict', status: 409, detail: 'Повторно планиране е възможно само от успешно завършен разпис' });
    }
    if (url.pathname === '/api/timetables') return json(200, [RUN] satisfies TimetableStatus[]);
    if (url.pathname === '/api/datasets') {
      await held;
      return json(200, [
        dataset(NEW_DATA, name, '2026-12-20T10:00:00Z'),
        dataset(RUN.datasetId, name, '2026-12-10T10:00:00Z'),
      ]);
    }
    if (url.pathname === `/api/timetables/${RUN.id}/class-matches` && url.searchParams.get('datasetId') === NEW_DATA) {
      return json(200, { timetableId: RUN.id, datasetId: NEW_DATA, recognised: 249, added: 1, removed: 2 });
    }
    return json(404, { title: 'not in the answers of this test' });
  });
  return started;
}

const field = (page: Page, label: string) => page.getByRole('combobox', { name: label, exact: true });
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Fills and sends the form with the keyboard only, from „Данни“ to Enter on „Генерирай“. */
async function startByKeyboard(page: Page, started: unknown[]) {
  await expect(field(page, 'Започни от')).toHaveText('Празен разпис');
  await field(page, 'Данни').focus();
  await page.keyboard.press('Tab');
  await expect(field(page, 'Започни от')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { name: /\(Публикуван\)$/ })).toBeFocused();
  expect(await overflow(page), 'page wider than the screen with the open list').toBeLessThanOrEqual(0);
  await page.keyboard.press('Enter');
  await expect(page.getByText(SENTENCE)).toBeVisible();
  await expect(field(page, 'Започни от')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Време (секунди)')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Генерирай' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Разписът не беше стартиран. Повторно планиране е възможно само от успешно завършен разпис')).toBeVisible();
  expect(started).toEqual([{ datasetId: NEW_DATA, timeLimitSeconds: 60, fromTimetableId: RUN.id }]);
  // A refused start keeps the choice.
  await expect(field(page, 'Започни от')).toHaveText(/\(Публикуван\)$/);
  await expect(page.getByText(SENTENCE)).toBeVisible();
}

test.describe('360 × 800', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  for (const [kind, name] of Object.entries(LONG_NAMES)) {
    test(`a planner continues from an older import by keyboard, with a name of 80 characters ${kind}`, async ({ page }, testInfo) => {
      expect(name).toHaveLength(80);
      const started = await answerAsServer(page, name);
      await page.goto('/#generate');
      await startByKeyboard(page, started);
      expect(await overflow(page), 'page wider than the screen').toBeLessThanOrEqual(0);
      const boxes = await Promise.all(
        [
          field(page, 'Данни'),
          field(page, 'Започни от'),
          page.getByLabel('Време (секунди)'),
          page.getByRole('button', { name: 'Генерирай' }),
        ].map((l) => l.boundingBox()),
      );
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i]!.y, 'each field below the one before').toBeGreaterThanOrEqual(boxes[i - 1]!.y + boxes[i - 1]!.height);
      }
      await expectNoSeriousViolations(page);
      await page.screenshot({ path: testInfo.outputPath('start-from.png'), fullPage: true });
    });
  }
});

for (const width of [900, 1440]) {
  test.describe(`${width} × 900`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('the fields keep their place when the data arrives, and the older timetable is sent', async ({ page }, testInfo) => {
      let release: () => void = () => undefined;
      const started = await answerAsServer(page, LONG_NAMES['with spaces'], new Promise<void>((r) => (release = r)));
      await page.goto('/#generate');
      await expect(page.getByRole('heading', { name: 'Генерирани разписи' })).toBeVisible();
      const select = field(page, 'Започни от');
      const generate = page.getByRole('button', { name: 'Генерирай' });
      await expect(select).toHaveAttribute('aria-disabled', 'true');
      await expect(select).toHaveText('Празен разпис');
      // Readable while disabled, for the design scan: with one import the field stays so (text.secondary of the theme).
      for (const text of [select, page.locator('.MuiInputLabel-root', { hasText: 'Започни от' })]) {
        await expect(text).toHaveCSS('color', 'rgb(75, 85, 99)');
        await expect(text).toHaveCSS('-webkit-text-fill-color', 'rgb(75, 85, 99)');
      }
      const before = [await select.boundingBox(), await generate.boundingBox()];
      release();
      await expect(generate).toBeEnabled();
      expect([await select.boundingBox(), await generate.boundingBox()]).toEqual(before);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect((await page.getByLabel('Време (секунди)').locator('..').boundingBox())!.width, 'the time field keeps its width').toBe(160);
      // One row: the main action stays last (D6.2) and inside the card.
      expect(before[1]!.x).toBeGreaterThan(before[0]!.x + before[0]!.width);
      expect(before[1]!.x + before[1]!.width).toBeLessThanOrEqual(width - 24);
      await startByKeyboard(page, started);
      await expectNoSeriousViolations(page);
      await page.screenshot({ path: testInfo.outputPath('start-from.png') });
    });
  });
}
