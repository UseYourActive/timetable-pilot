import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { settled } from './settled';

/** Checks the finished page with every rule that axe has on by default; a lesser violation is only printed. */
export async function expectNoSeriousViolations(page: Page): Promise<void> {
  await settled(page);
  const { violations, passes, incomplete } = await new AxeBuilder({ page }).analyze();
  expect([...violations, ...passes, ...incomplete].map((rule) => rule.id), 'rules that axe checked').toContain('color-contrast');
  const found = violations.map((v) => ({
    serious: v.impact === 'serious' || v.impact === 'critical',
    text: `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  }));
  for (const { serious, text } of found) if (!serious) console.log(`axe, does not fail the test: ${text}`);
  expect(found.filter((f) => f.serious).map((f) => f.text), 'serious or critical axe violations').toEqual([]);
}
