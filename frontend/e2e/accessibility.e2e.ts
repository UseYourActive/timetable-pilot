import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { loginAt } from './session';

/** The rules of WCAG 2.0, 2.1 and 2.2 up to level AA (axe-core tags). */
const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** The tabs of App.tsx with a text each page shows once it has loaded. */
const VISITOR_PAGES = [
  { hash: 'search', tab: 'Моят разпис' },
  { hash: 'timetables', tab: 'Разписи' },
  { hash: 'exams', tab: 'Изпити' },
];
const STAFF_PAGES = [
  ...VISITOR_PAGES,
  { hash: 'generate', tab: 'Генериране' },
  { hash: 'import', tab: 'Импорт' },
  { hash: 'teachers', tab: 'Преподаватели' },
  { hash: 'settings', tab: 'Настройки' },
];

async function expectNoViolations(page: Page, name: string): Promise<void> {
  // Wait until the page has its data: no loading bar of the app or of a page is left.
  await expect(page.getByRole('progressbar', { name: /^Зареждане|се зареждат/ })).toHaveCount(0);
  const result = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  const found = result.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect.soft(found, `WCAG 2.2 AA problems on ${name}`).toEqual([]);
}

test('the login page has no WCAG 2.2 AA problem', async ({ page }) => {
  await page.goto('/#import');
  await expect(page.getByLabel('Потребителско име')).toBeVisible();
  await expectNoViolations(page, 'the login page');
});

for (const { hash, tab } of VISITOR_PAGES) {
  test(`the page "${tab}" of a visitor has no WCAG 2.2 AA problem`, async ({ page }) => {
    await page.goto(`/#${hash}`);
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    await expectNoViolations(page, `${tab} (visitor)`);
  });
}

test('every page of a planner has no WCAG 2.2 AA problem', async ({ page }) => {
  await loginAt(page, 'generate');
  for (const { hash, tab } of STAFF_PAGES) {
    await test.step(tab, async () => {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page).toHaveURL(new RegExp(`#${hash}$`));
      await expectNoViolations(page, `${tab} (planner)`);
    });
  }
});
