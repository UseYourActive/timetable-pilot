import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { loginAt } from './session';

/** The sample perfokarta export of the repository (data/ai-sit.json, 251 weekly classes). */
const SAMPLE = fileURLToPath(new URL('../../data/ai-sit.json', import.meta.url));
/** A planning time of a few seconds: the sample has no broken hard rule long before that. */
const SECONDS = process.env.E2E_SECONDS ?? '5';

/**
 * The main path of a planner (F1, F12, F15): import the perfokarti, plan a timetable, read the
 * broken rules, read the sheets, publish and export the timetable as HTML.
 */
test('a planner imports, plans, reads, publishes and exports a timetable', async ({ page }) => {
  const name = `E2E ${new Date().toISOString()}`;

  await test.step('import the sample', async () => {
    await loginAt(page, 'import');
    await expect(page.getByRole('heading', { name: 'Импорт на перфокарти' })).toBeVisible();
    await page.getByLabel('Име (по избор)').fill(name);
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('Избери JSON файл').click();
    await (await chooser).setFiles(SAMPLE);
    // After the import the client goes on to the generate page by itself.
    await expect(page.getByRole('heading', { name: /Генериране на разпис/ })).toBeVisible({ timeout: 60_000 });
  });

  await test.step('plan a timetable from it', async () => {
    await page.getByRole('combobox', { name: 'Данни' }).click();
    await page.getByRole('option', { name: new RegExp(`^${escape(name)} \\(251 седмични занятия`) }).click();
    await page.getByLabel('Време (секунди)').fill(SECONDS);
    await page.getByRole('button', { name: 'Генерирай' }).click();
    const runs = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Оценка (твърди/меки)' }) });
    // The started run is selected; it is done when its state names the result.
    await expect(runs.getByRole('row', { selected: true })).toContainText('Готов, без нарушения на твърдите правила', {
      timeout: 90_000,
    });
  });

  await test.step('see the broken rules', async () => {
    const explanation = page.getByRole('heading', { name: 'Обяснение на оценката' }).locator('..');
    await expect(explanation.getByText('Всички задължителни правила са спазени.')).toBeVisible();
    // Each soft rule that is broken has an entry with its count; the sample breaks at least one.
    await expect(explanation.getByRole('button', { name: /меко .* пъти/ }).first()).toBeVisible();
  });

  let specialty = '';
  await test.step('read the sheets', async () => {
    await page.getByRole('tab', { name: 'Разписи' }).click();
    const sheets = page.getByRole('region', { name: /^Разпис .+ курс група / });
    await expect(sheets.first()).toBeVisible();
    await expect(sheets.first().getByRole('table')).toBeVisible();
    const label = (await sheets.first().getAttribute('aria-label')) ?? '';
    specialty = /^Разпис (.+) \d+ курс група/.exec(label)?.[1] ?? '';
    expect(specialty).not.toBe('');
  });

  await test.step('publish it', async () => {
    await page.getByRole('button', { name: 'Публикувай' }).click();
    const dialog = page.getByRole('dialog', { name: 'Публикуване на разписа' });
    await dialog.getByRole('button', { name: 'Публикувай' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/^Публикуван /)).toBeVisible();
  });

  await test.step('export it as HTML', async () => {
    const opened = page.waitForEvent('popup');
    await page.getByRole('link', { name: 'HTML експорт' }).click();
    const exported = await opened;
    await exported.waitForLoadState();
    await expect(exported).toHaveTitle('Разпис на учебните занятия');
    await expect(exported.locator('section.sheet table').first()).toBeVisible();
    await expect(exported.locator('body')).toContainText(specialty);
  });
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
