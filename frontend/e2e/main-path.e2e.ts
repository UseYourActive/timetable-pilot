import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { loginAt } from './session';

/** The sample perfokarta export of the repository (data/ai-sit.json, 251 weekly classes). */
const SAMPLE = fileURLToPath(new URL('../../data/ai-sit.json', import.meta.url));
/** A planning time of a few seconds; the sample may keep some hard rules broken after it. */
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
    // The client stays here and shows what was read, with the notes of the new data open, before it goes on (#569).
    await expect(
      page.getByRole('alert').filter({ hasText: `Данните „${name}“ са импортирани: 27 преподаватели, 251 седмични занятия.` }),
    ).toBeVisible({ timeout: 60_000 });
    expect(new URL(page.url()).hash).toBe('#import');
    const notes = page.getByRole('button', { name: /^Бележки по данните/ });
    await expect(notes.first()).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await page.getByRole('button', { name: 'Към генериране' }).click();
    await expect(page.getByRole('heading', { name: /Генериране на разпис/ })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Данни' })).toContainText(name);
  });

  let hard = 0;
  await test.step('plan a timetable from it', async () => {
    await page.getByRole('combobox', { name: 'Данни' }).click();
    await page.getByRole('option', { name: new RegExp(`^${escape(name)} \\(251 седмични занятия`) }).click();
    await page.getByLabel('Време (секунди)').fill(SECONDS);
    const runs = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Оценка (твърди/меки)' }) });
    const before = await runs.getByRole('row').count();
    await page.getByRole('button', { name: 'Генерирай' }).click();
    // The new run is the selected one; MUI marks a selected row by its class only, not by aria-selected.
    const started = runs.locator('tr.Mui-selected');
    await expect(started).toBeVisible();
    await expect(runs.getByRole('row')).toHaveCount(Math.max(before, 1) + 1);
    // A few seconds can leave hard rules broken; the run is done when its state names the result.
    await expect(started.getByRole('cell', { name: /^Готов, / })).toBeVisible({ timeout: 90_000 });
    const score = (await started.getByRole('cell', { name: /hard\/.*soft$/ }).textContent()) ?? '';
    hard = Number(/^(-?\d+)hard/.exec(score)?.[1]);
    expect(Number.isNaN(hard)).toBe(false);
  });

  await test.step('see the broken rules', async () => {
    const explanation = page.getByRole('heading', { name: 'Обяснение на оценката' }).locator('..');
    const rules = explanation.getByRole('button', { name: / пъти, -?\d+(hard|soft)$/ });
    await expect(rules.first()).toBeVisible();
    // Every broken rule has an entry with its count and part of the score; the hard parts add up to the score.
    // The rules of the score before stay on the page until those of the final score have come (#560), so wait for them.
    await expect
      .poll(async () =>
        (await rules.allTextContents()).reduce((sum, n) => sum + Number(/(-?\d+)hard$/.exec(n)?.[1] ?? 0), 0),
      )
      .toBe(hard);
    await expect(
      explanation.getByText(hard === 0 ? 'Всички задължителни правила са спазени.' : /^Нарушени твърди правила: R/),
    ).toBeVisible();
  });

  let teacher = '';
  await test.step('read the sheets', async () => {
    await page.getByRole('tab', { name: 'Разписи' }).click();
    const sheets = page.getByRole('region', { name: /^Разпис .+ курс група / });
    await expect(sheets.first()).toBeVisible();
    await expect(sheets.first().getByRole('table')).toBeVisible();
    // A class shows "subject – teacher" as its title; the export has to name the same teacher.
    const lesson = sheets.first().getByTitle(/ – /).first();
    await expect(lesson).toBeVisible();
    teacher = (await lesson.getAttribute('title'))?.split(' – ')[1] ?? '';
    expect(teacher).not.toBe('');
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
    // The button opens a tab at once and loads the export into it as a blob: URL with the login token (#373).
    await page.getByRole('button', { name: 'HTML експорт' }).click();
    const exported = await opened;
    await expect(exported).toHaveURL(/^blob:/);
    await expect(exported).toHaveTitle('Разпис на учебните занятия');
    await expect(exported.locator('section.sheet table').first()).toBeVisible();
    await expect(exported.locator('body')).toContainText(teacher);
  });
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
