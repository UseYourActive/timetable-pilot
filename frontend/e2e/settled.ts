import { expect, type Page } from '@playwright/test';

/** Waits until an axe scan sees the finished page: its data is there and no colour is in the middle of a change. */
export async function settled(page: Page): Promise<void> {
  // Wait until the page has its data: no loading bar of the app or of a page is left.
  await expect(page.getByRole('progressbar', { name: /^Зареждане|се зареждат/ })).toHaveCount(0);
  // A control that changes state once the data came (Запази on Настройки turns enabled) fades its colours for
  // 250 ms; axe measured the contrast in the middle of it (#cbcfd6 on #536788, 3.66:1, CI run 52233237497).
  // Wait until every finite transition and animation has ended; endless ones (a running plan's bar) never do.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.effect?.getComputedTiming().iterations === Infinity),
  );
}
