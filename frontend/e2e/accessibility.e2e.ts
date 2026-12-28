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
  // A control that changes state once the data came (Запази on Настройки turns enabled) fades its colours for
  // 250 ms; axe measured the contrast in the middle of it (#cbcfd6 on #536788, 3.66:1, CI run 52233237497).
  // Wait until every finite transition and animation has ended; endless ones (a running plan's bar) never do.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.effect?.getComputedTiming().iterations === Infinity),
  );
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

/** What axe cannot see: the keyboard (WCAG 2.1.1) and reflow at 320 CSS px of width (1.4.10). */
test('a planner chooses a run on Generate by keyboard, and the page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAt(page, 'generate');
  const runs = page.getByRole('radio', { name: /^Разпис от / });
  // The main path ran before, so there is at least one run; a fresh browser has none chosen.
  await expect(runs.first()).toBeVisible();
  await expect(runs.first()).not.toBeChecked();

  await page.getByRole('button', { name: 'Генерирай' }).focus();
  await page.keyboard.press('Tab');
  await expect(runs.first()).toBeFocused();
  await page.keyboard.press('Space');
  await expect(runs.first()).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Обяснение на оценката' })).toBeVisible();

  // Wide tables scroll inside their card; the page itself is never wider than the window.
  await expect(page.getByRole('progressbar', { name: /^Зареждане|се зареждат/ })).toHaveCount(0);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, 'width of the Generate page at 390 px').toBeLessThanOrEqual(390);
});

test('the Generate page does not jump when the datasets arrive after the runs', async ({ page }) => {
  // Hold the datasets back until the runs are on the screen (D9.2: fields keep their place).
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/datasets', async (route) => {
    await held;
    await route.continue();
  });
  await loginAt(page, 'generate');
  const heading = page.getByRole('heading', { name: 'Генерирани разписи' });
  await expect(heading).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Зареждане на данните' })).toBeVisible();
  const generate = page.getByRole('button', { name: 'Генерирай' });
  await expect(generate).toBeDisabled();
  const before = (await heading.boundingBox())?.y;
  const buttonBefore = await generate.boundingBox();

  release();
  await expect(generate).toBeEnabled();
  await expect(page.getByRole('progressbar', { name: 'Зареждане на данните' })).toHaveCount(0);
  expect((await heading.boundingBox())?.y, 'top of „Генерирани разписи“ after the datasets came').toBe(before);
  // The long dataset name must not widen the select and push the fields beside it (D9.2 at desktop width).
  const buttonAfter = await generate.boundingBox();
  expect(buttonAfter?.x, '„Генерирай“ x after the datasets came').toBe(buttonBefore?.x);
  expect(buttonAfter?.y, '„Генерирай“ y after the datasets came').toBe(buttonBefore?.y);
});
