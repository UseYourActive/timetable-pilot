import { expect, test } from '@playwright/test';
import type { ExamWeeklyCheck, Schemas } from '../src/api/client';

/**
 * „Седмичен разпис“ on „Изпити“ (F15, #904) on a phone and on a wide screen, with a long name of the import and more
 * names than one step shows. The server is replaced by fixed answers; exams.spec.ts reads the real one.
 */

const RUN: Schemas['ExamScheduleStatus'] = {
  id: 'r1', sessionId: 's1', sessionName: 'Измислена сесия', kind: 'REGULAR', studyForm: 'PART_TIME', firstDay: '2026-10-25',
  lastDay: '2026-11-12', status: 'SOLVED', exams: 0, unassigned: 0, createdAt: '2026-10-01T10:00:00Z', score: '0hard/0soft',
  hardScore: 0, feasible: true, publication: 'DRAFT', version: 1,
};
const CHECK: ExamWeeklyCheck = {
  state: 'CHECKED',
  timetableId: 't1',
  timetableName: `${'perfokarti_'.repeat(8)}.json`,
  publishedAt: '2026-09-20T10:00:00Z',
  classes: 251,
  uncheckedExaminers: Array.from({ length: 60 }, (_, i) => ({
    name: `гл.ас. д-р Измислен Преподавател-Примерен ${i + 1}`,
    reason: i < 12 ? 'AMBIGUOUS' : 'NOT_FOUND',
  })),
};

for (const width of [360, 1280]) {
  test(`the examiners not checked are listed with the keyboard and fit at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.route(/\/(api|auth)\//, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/auth/refresh') return route.fulfill({ json: { accessToken: 'made-up', expiresIn: 3600, roles: ['staff'] } });
      if (path === '/api/exam-schedules') return route.fulfill({ json: [RUN] });
      if (path === '/api/exam-schedules/r1/weekly-check') return route.fulfill({ json: CHECK });
      if (path.startsWith('/api/exam-schedules/r1/') || /^\/api\/(exam-sessions|datasets|timetables)$/.test(path)) return route.fulfill({ json: [] });
      return route.fulfill({ status: 404, json: { title: 'not in the answers of this test' } });
    });
    await page.goto('/#exams');
    const section = page.getByRole('region', { name: 'Седмичен разпис' });
    const button = section.getByRole('button', { name: /^(Покажи|Скрий) имената$/ });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(section.getByRole('listitem')).toHaveCount(50);

    const cut = await section.evaluate((s) =>
      [document.documentElement, s, ...s.querySelectorAll('*')]
        .filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 1)
        .map((e) => `${e.tagName} ${e.className}`),
    );
    expect(cut, 'parts that are cut off or make the page scroll sideways').toEqual([]);

    await page.keyboard.press('Space');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(section.getByRole('listitem')).toHaveCount(0);
  });
}
