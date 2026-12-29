import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { settled } from './settled';

/** Only `moderate` for axe, but without them a screen reader cannot jump to the content: they always fail (#813). */
const LANDMARK_RULES = ['landmark-one-main', 'region'];

/**
 * Checks the finished page with every rule that axe has on by default. A serious or critical violation and one of
 * LANDMARK_RULES fail the test; any other is only printed.
 */
export async function expectNoSeriousViolations(page: Page): Promise<void> {
  await settled(page);
  const { violations, passes, incomplete } = await new AxeBuilder({ page }).analyze();
  expect([...violations, ...passes, ...incomplete].map((rule) => rule.id), 'rules that axe checked').toContain('color-contrast');
  const found = violations.map((v) => ({
    fails: v.impact === 'serious' || v.impact === 'critical' || LANDMARK_RULES.includes(v.id),
    text: `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  }));
  for (const { fails, text } of found) if (!fails) console.log(`axe, does not fail the test: ${text}`);
  expect(found.filter((f) => f.fails).map((f) => f.text), 'axe violations that are serious, critical or of a landmark rule').toEqual([]);
}
