import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Schemas } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { loginAsStaff, staffToken } from './staff';

/**
 * The path of an exam session (F8, F9, #270): staff import the synthetic session, plan and publish it at desktop
 * width, and a visitor reads it on a phone. Client and server are real; only the login is answered by staff.ts.
 */
const SESSION_FILE = fileURLToPath(new URL('../../data/synthetic/exam-session-regular.json', import.meta.url));
const SESSION = JSON.parse(readFileSync(SESSION_FILE, 'utf8')) as Schemas['ExamSessionInput'];
const PLAN_SECONDS = 10;
const PLAN_LIMIT_MS = 120_000;
/** Course 2, group 1 of the specialty „Софтуерни и интернет технологии“, as the server names it. */
const GROUP = 'Софтуерни и интернет технологии 2к. 1';
const GROUP_EXAMS = SESSION.exams.filter((e) =>
  e.groups?.some((g) => g.specialty === 'Софтуерни и интернет технологии' && g.course === 2 && g.group === '1'),
);

/** The run this test started, for the visitor and the clean-up. */
let scheduleId: string | undefined;

const auth = () => ({ authorization: `Bearer ${staffToken()}` });

const posted = (path: string) => (r: Response) => r.request().method() === 'POST' && new URL(r.url()).pathname === path;

async function schedule(request: APIRequestContext, id: string): Promise<Schemas['ExamScheduleStatus']> {
  const response = await request.get(`/api/exam-schedules/${id}`, { headers: auth() });
  expect(response.status(), `GET /api/exam-schedules/${id}`).toBe(200);
  return (await response.json()) as Schemas['ExamScheduleStatus'];
}

/**
 * Watches the calls of the page. The returned check fails when a route answered one under /api/: such an answer
 * came over no connection, so it has no server address.
 */
function watchApi(page: Page): () => Promise<void> {
  const answers: Promise<{ call: string; real: boolean }>[] = [];
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (!pathname.startsWith('/api/')) return;
    const call = `${response.request().method()} ${pathname}`;
    answers.push(response.serverAddr().then((address) => ({ call, real: address !== null })));
  });
  return async () => {
    const all = await Promise.all(answers);
    expect(all.length, 'calls of the page under /api/').toBeGreaterThan(0);
    expect(all.filter((a) => !a.real).map((a) => a.call), 'calls under /api/ that a route answered').toEqual([]);
  };
}

test.describe.serial('an exam session from the file to the visitor', () => {
  test.afterAll(async ({ request }) => {
    if (!scheduleId) return;
    if ((await schedule(request, scheduleId)).publication === 'PUBLISHED') {
      const cancelled = await request.post(`/api/exam-schedules/${scheduleId}/cancel`, { headers: auth() });
      expect(cancelled.status(), `cancel the exam schedule ${scheduleId}`).toBe(200);
    }
    const visible = (await (await request.get('/api/exam-schedules')).json()) as Schemas['ExamScheduleStatus'][];
    expect(visible.map((s) => s.id), 'exam schedules that a visitor still sees').not.toContain(scheduleId);
  });

  test('staff import, plan and publish the session', async ({ page, request }) => {
    test.setTimeout(PLAN_LIMIT_MS + 60_000);
    const onlyServer = watchApi(page);
    const name = `e2e ${Date.now()}`;
    await loginAsStaff(page);
    await page.getByRole('tab', { name: 'Изпити' }).click();

    await page.getByLabel('Файл на сесия').setInputFiles(SESSION_FILE);
    await page.getByLabel('Име (по желание)').fill(name);
    const imported = page.waitForResponse(posted('/api/exam-sessions'));
    await page.getByRole('button', { name: 'Импортирай сесията' }).click();
    expect((await imported).status(), 'POST /api/exam-sessions').toBe(201);
    const sessions = page.getByRole('combobox', { name: 'Сесия' });
    await expect(sessions).toContainText(name);
    await sessions.click();
    await page.getByRole('option', { name: new RegExp(`^${name} \\(.*${SESSION.exams.length} изпита\\)$`) }).click();

    await page.getByLabel('Време (секунди)').fill(String(PLAN_SECONDS));
    const answer = page.waitForResponse(posted('/api/exam-schedules'));
    await page.getByRole('button', { name: 'Генерирай' }).click();
    const started = await answer;
    expect(started.status(), 'POST /api/exam-schedules').toBe(202);
    const id = ((await started.json()) as Schemas['ExamScheduleStatus']).id;
    scheduleId = id;

    const deadline = Date.now() + PLAN_LIMIT_MS;
    let run = await schedule(request, id);
    while (run.status === 'SOLVING' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      run = await schedule(request, id);
    }
    expect(
      run.status,
      `The exam schedule ${id} is ${run.status} after at most ${PLAN_LIMIT_MS / 1000} s: ${run.error ?? 'no error given'}`,
    ).toBe('SOLVED');
    expect(run.publishedAt ?? null, 'a draft is not published').toBeNull();

    await page.getByRole('button', { name: 'Публикувай' }).click();
    const dialog = page.getByRole('dialog', { name: 'Публикуване на изпитния график' });
    await dialog.getByRole('button', { name: 'Публикувай' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/^Публикуван \d/)).toBeVisible();
    const { publishedAt } = await schedule(request, id);
    expect(Date.parse(publishedAt ?? ''), `publishedAt: ${publishedAt}`).not.toBeNaN();
    await onlyServer();
  });

  test.describe('on a phone', () => {
    // Every test has a new browser context: no login and no routes.
    test.use({ viewport: { width: 390, height: 844 } });

    test('a visitor reads the published session by date and by group', async ({ page }) => {
      const onlyServer = watchApi(page);
      // The page shows the newest schedule first: the one that has just been published.
      const answer = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/exam-schedules/${scheduleId}/exams`);
      await page.goto('/#exams');
      const exams = (await (await answer).json()) as Schemas['ScheduledExam'][];

      const days = page.getByRole('region', { name: /^\d{2}\.\d{2}\.\d{4} г\., / });
      await expect(days.first()).toBeVisible();
      const labels = await days.evaluateAll((all) => all.map((day) => day.getAttribute('aria-label') ?? ''));
      const dates = labels.map((label) => label.slice(0, 10).split('.').reverse().join('-'));
      const planned = new Set(exams.flatMap((e) => (e.date ? [e.date] : [])));
      expect(dates).toEqual([...planned].sort((a, b) => a.localeCompare(b)));
      expect(dates.filter((d) => d < '2027-01-25' || d > '2027-02-12'), 'days outside the session').toEqual([]);
      expect(dates, 'the day without exams').not.toContain('2027-02-01');
      await expect(days.getByText('Математика 2', { exact: true })).toBeVisible();

      // Staff controls: the page is loaded, so they would be there.
      await expect(page.getByRole('button', { name: 'Публикувай' })).toHaveCount(0);
      await expect(page.getByText('Генериране на изпитен график')).toHaveCount(0);
      await expectNoSeriousViolations(page);

      // Each exam has one line "groups · examiners".
      const lines = page.getByText(/ · Синтетичен Преподавател/);
      await expect(lines).toHaveCount(SESSION.exams.length);
      await page.getByRole('combobox', { name: 'Група' }).click();
      await page.getByRole('option', { name: GROUP, exact: true }).click();
      await expect(lines).toHaveCount(GROUP_EXAMS.length);
      const groups = (await lines.allTextContents()).map((line) => line.split(' · ')[0].split(', '));
      expect(groups.filter((g) => !g.includes(GROUP)), 'exams of other groups').toEqual([]);
      for (const { discipline } of GROUP_EXAMS) {
        await expect(page.getByText(discipline, { exact: true })).toBeVisible();
      }
      await onlyServer();
    });
  });
});
