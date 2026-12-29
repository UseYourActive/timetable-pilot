import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { settled } from './settled';

/**
 * The public search (F10-F12, #252) with the timetable of the server, at the widths of the projects `phone` and
 * `desktop` of playwright.search.config.ts: by day on a phone, as a grid on a wide screen, and accessible in both.
 */
test('the second course is shown in the layout of this width, without serious accessibility problems', async ({ page }, testInfo) => {
  await page.goto('/?course=2#search');

  const sheets = page.getByRole('region', { name: /^Разпис .+ \d+ курс група / });
  const dayLists = page.getByRole('region', { name: /^Разпис .+ \d+ курс група .+ по дни$/ });
  const grids = sheets.getByRole('table');
  await expect(sheets.first()).toBeVisible();
  // The page opens on the teaching week of today, which can be a holiday; the whole term always has classes.
  await page.getByRole('switch', { name: 'Цял семестър' }).click();
  await expect(page.getByText('Всички седмици на семестъра')).toBeVisible();

  // The address asked for the second course only, so every sheet belongs to it.
  const names = await sheets.evaluateAll((all) => all.map((sheet) => sheet.getAttribute('aria-label') ?? ''));
  expect(names.filter((name) => !name.includes(' 2 курс '))).toEqual([]);

  if (testInfo.project.name === 'phone') {
    await expect(dayLists).toHaveCount(names.length);
    await expect(grids).toHaveCount(0);
    // A class starts with its hours, a course project does not.
    await expect(dayLists.getByRole('listitem').filter({ hasText: /^\d{1,2}[:.]\d{2} – / }).first()).toBeVisible();
  } else {
    await expect(grids).toHaveCount(names.length);
    await expect(dayLists).toHaveCount(0);
    // A class of the grid has "subject – teacher" as its title.
    await expect(grids.getByTitle(/ – /).first()).toBeVisible();
  }
  expect(new URL(page.url()).searchParams.get('course')).toBe('2');

  await settled(page);
  const { violations, passes, incomplete } = await new AxeBuilder({ page }).analyze();
  expect([...violations, ...passes, ...incomplete].map((rule) => rule.id), 'rules that axe checked').toContain('color-contrast');
  const found = violations.map((v) => ({
    serious: v.impact === 'serious' || v.impact === 'critical',
    text: `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  }));
  for (const { serious, text } of found) if (!serious) console.log(`axe, does not fail the test: ${text}`);
  expect(found.filter((f) => f.serious).map((f) => f.text), 'serious or critical axe violations').toEqual([]);
});
