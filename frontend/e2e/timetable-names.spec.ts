import { expect, test, type Page } from '@playwright/test';
import type { FilterOptions } from '../src/api/client';
import { RUN, SHEETS } from './fixtures/sheets';

/** The names in the select „Разпис“ fit on a phone, also with a long name of the data (F11, F14, #556). */

const FILTERS: FilterOptions = {
  teachers: [], specialties: [], courses: [], groups: [], studyForms: [], academicYears: [], departments: [], faculties: [], rooms: [],
};
const TOKEN = `x.${btoa(JSON.stringify({ preferred_username: 'planner' }))}.y`;
const LONG_NAMES = {
  'with spaces': 'Зимен семестър 2026/2027 на всички факултети и катедри '.padEnd(80, 'данни '),
  'without spaces': 'perfokarti_'.padEnd(75, 'x') + '.json',
};

/** `held`: the datasets are answered only when it is done. */
async function answerAsServer(page: Page, datasetName?: string, held?: Promise<void>) {
  await page.route(/\/(api|auth)\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/auth/refresh') {
      return datasetName
        ? json(200, { accessToken: TOKEN, expiresIn: 300, roles: ['staff'] })
        : json(401, { title: 'no session' });
    }
    if (path === '/api/timetables') return json(200, [RUN]);
    if (path === '/api/datasets') await held;
    if (path === '/api/datasets') return json(200, [{ id: RUN.datasetId, name: datasetName, warnings: [] }]);
    if (path === `/api/timetables/${RUN.id}/filters`) return json(200, FILTERS);
    if (path === `/api/timetables/${RUN.id}/sheets`) return json(200, [SHEETS[0]]);
    return json(404, { title: 'not in the answers of this test' });
  });
}

/** The page is not wider than the screen, and the text of the field and of the open list is not cut off. */
async function expectNameFits(page: Page, name: RegExp) {
  const width = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const cut = (element: HTMLElement | SVGElement) => element.scrollWidth - element.clientWidth;
  const field = page.getByRole('combobox', { name: 'Разпис', exact: true });
  await expect(field).toHaveText(name);
  await expect(page.locator('[aria-label^="Разпис "]').first()).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(0);
  expect(await field.evaluate(cut)).toBeLessThanOrEqual(0);
  await field.click();
  const option = page.getByRole('option', { name });
  await expect(option).toBeVisible();
  expect(await option.evaluate(cut)).toBeLessThanOrEqual(0);
  expect(await page.getByRole('listbox').evaluate(cut)).toBeLessThanOrEqual(0);
  expect(await width()).toBeLessThanOrEqual(0);
}

test.describe('390 × 850', () => {
  test.use({ viewport: { width: 390, height: 850 } });

  test('a visitor reads the time of publishing', async ({ page }) => {
    await answerAsServer(page);
    await page.goto('/#timetables');
    await expectNameFits(page, /^Публикуван на \d+\.12\.2026 г\., [\d:]+ ч\.$/);
  });

  for (const [kind, name] of Object.entries(LONG_NAMES)) {
    test(`staff read a name of 80 characters ${kind}`, async ({ page }, testInfo) => {
      expect(name).toHaveLength(80);
      await answerAsServer(page, name);
      await page.goto('/#timetables');
      await expectNameFits(page, /^(Зимен|perfokarti_).+ — .+ — 0hard\/-17439soft \(Публикуван\)$/);
      await testInfo.attach('names', { body: await page.screenshot({ path: testInfo.outputPath('names.png') }), contentType: 'image/png' });
    });
  }
});

test.describe('1440 × 900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const [kind, name] of [['short', 'ai-sit.json'], ...Object.entries(LONG_NAMES)] as [string, string][]) {
    test(`the select keeps its width when a name (${kind}) arrives after the timetables (D9.2)`, async ({ page }) => {
      let release: () => void = () => undefined;
      await answerAsServer(page, name, new Promise<void>((resolve) => (release = resolve)));
      const asked = page.waitForRequest('**/api/datasets');
      await page.goto('/#timetables');
      await asked;
      const field = page.getByRole('combobox', { name: 'Разпис', exact: true });
      await expect(page.getByRole('progressbar', { name: 'Разписите се зареждат' })).toBeVisible();
      await expect(field).not.toHaveText(/hard/);
      const before = await field.boundingBox();
      release();
      await expect(field).toHaveText(/hard/);
      const after = await field.boundingBox();
      expect(after?.x).toBe(before?.x);
      expect(after?.width).toBe(before?.width);
      await expectNameFits(page, /hard/);
    });
  }
});
