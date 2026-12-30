import { expect, test, type APIRequestContext, type Locator, type Page, type Response } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Schemas } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { PLAN_LIMIT_MS, untilSolved, watchApi } from './server';
import { loginAsStaff, staffToken } from './staff';

/**
 * The path of an exam session (F8, F9, #270): staff import the synthetic session, plan and publish it at desktop
 * width, and a visitor reads it on a phone. Client and server are real; only the login is answered by staff.ts.
 */
const SESSION_FILE = fileURLToPath(new URL('../../data/synthetic/exam-session-regular.json', import.meta.url));
const SESSION = JSON.parse(readFileSync(SESSION_FILE, 'utf8')) as Schemas['ExamSessionInput'];
const PLAN_SECONDS = 10;
/** The sample perfokartas; the workspace setup imports them under this name, the main path of the CI stack under another. */
const DATASET = 'ai-sit.json';
const DATASET_FILE = fileURLToPath(new URL(`../../data/${DATASET}`, import.meta.url));
/** Course 2, group 1 of the specialty „Софтуерни и интернет технологии“, as the server names it. */
const GROUP = 'Софтуерни и интернет технологии 2к. 1';
const GROUP_EXAMS = SESSION.exams.filter((e) =>
  e.groups?.some((g) => g.specialty === 'Софтуерни и интернет технологии' && g.course === 2 && g.group === '1'),
);

/** The run this test started, for the visitor and the clean-up. */
let scheduleId: string | undefined;
/** The name under which this test imported the session. */
let sessionName = '';

const auth = () => ({ authorization: `Bearer ${staffToken()}` });

const posted = (path: string) => (r: Response) => r.request().method() === 'POST' && new URL(r.url()).pathname === path;

async function schedule(request: APIRequestContext, id: string): Promise<Schemas['ExamScheduleStatus']> {
  const response = await request.get(`/api/exam-schedules/${id}`, { headers: auth() });
  expect(response.status(), `GET /api/exam-schedules/${id}`).toBe(200);
  return (await response.json()) as Schemas['ExamScheduleStatus'];
}

async function examsOf(request: APIRequestContext, id: string): Promise<Schemas['ScheduledExam'][]> {
  const response = await request.get(`/api/exam-schedules/${id}/exams`, { headers: auth() });
  expect(response.status(), `GET /api/exam-schedules/${id}/exams`).toBe(200);
  return (await response.json()) as Schemas['ScheduledExam'][];
}

/** „25.01.2027 г.“, how the page begins a date. */
const bulgarianDay = (iso: string) => `${iso.split('-').reverse().join('.')} г.`;

/**
 * Staff move one exam with the keyboard alone (#870). `sit2-math` has no agreed slot and no shared sitting, so it
 * alone may change. The result of the solver differs, so the place comes from the server.
 */
async function moveOneExam(page: Page, request: APIRequestContext, id: string): Promise<void> {
  const before = await examsOf(request, id);
  const exam = before.find((e) => e.id === 'sit2-math')!;
  const button = page.getByRole('button', { name: `Премести „${exam.discipline}“, ${exam.groups.join(', ')}`, exact: true });
  await expect(button).toBeVisible();
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/exam-schedules/${id}/places`);
  await button.focus();
  await page.keyboard.press('Enter');
  const places = (await (await answer).json()) as Schemas['ExamPlaces'];
  expect(places.movedTogether).toEqual([]);
  const day = places.times.find((t) => t.date !== exam.date)!;
  const start = day.starts.at(-1)!;
  const room = places.rooms.find((r) => r.id !== exam.room)!;

  const dialog = page.getByRole('dialog', { name: 'Преместване на изпит' });
  const choose = async (select: string, option: string) => {
    const box = dialog.getByRole('combobox', { name: select });
    for (let i = 0; i < 10 && !(await box.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(box, `${select} is reached with Tab`).toBeFocused();
    await page.keyboard.press('Enter');
    const wanted = page.getByRole('option', { name: option });
    await expect(wanted).toBeVisible();
    await page.keyboard.press('Home');
    for (let i = 0; i < 60 && !(await wanted.evaluate((e) => e === document.activeElement)); i++) {
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toHaveCount(0);
  };
  await choose('Нова дата', bulgarianDay(day.date));
  await choose('Нов начален час', start);
  await choose('Нова зала', `${room.id} — ${room.capacity} места`);
  await expect(dialog.getByText(/^Оценка: .+ → /)).toBeVisible();
  await expectNoSeriousViolations(page);

  // On a phone nothing is cut off (design D10.1).
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 780 });
  const cut = await dialog.evaluate((d) =>
    [d, ...d.querySelectorAll('*')]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' && e.clientWidth > 1)
      .map((e) => `${e.tagName} ${e.className}`),
  );
  expect(cut, 'parts of the dialog that are cut off at 360 px').toEqual([]);
  const box = (await dialog.boundingBox())!;
  expect(box.x, 'the dialog begins on the screen').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'the dialog ends on the screen').toBeLessThanOrEqual(360);
  await page.setViewportSize(desktop);

  const confirm = dialog.getByRole('checkbox');
  if (await confirm.isVisible()) {
    await confirm.focus();
    await page.keyboard.press('Space');
  }
  const save = dialog.getByRole('button', { name: 'Запази преместването' });
  await expect(save).toBeEnabled();
  await save.focus();
  const saved = page.waitForResponse(
    (r) => posted(`/api/exam-schedules/${id}/moves`)(r) && (r.request().postDataJSON() as { preview: boolean }).preview === false,
  );
  await page.keyboard.press('Enter');
  expect((await saved).status(), 'POST /api/exam-schedules/{id}/moves').toBe(200);
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Изпитът „${exam.discipline}“ е преместен.`)).toBeVisible();
  // The row stands under its new date, and the focus went with it.
  const section = page.getByRole('region', { name: bulgarianDay(day.date) });
  await expect(section.getByRole('button', { name: `Премести „${exam.discipline}“, ${exam.groups.join(', ')}`, exact: true })).toBeFocused();

  const byId = (all: Schemas['ScheduledExam'][]) => Object.fromEntries(all.map((e) => [e.id, e]));
  expect(byId(await examsOf(request, id)), 'only the moved exam differs').toEqual({
    ...byId(before),
    [exam.id]: { ...exam, date: day.date, start, room: room.id },
  });
}

/** Reaches „HTML експорт“ with Tab from the filter before it, presses Enter and returns the new tab with the file (#954). */
async function openExport(page: Page): Promise<Page> {
  const button = page.getByRole('button', { name: 'HTML експорт' });
  await page.getByRole('combobox', { name: 'Преподавател' }).focus();
  for (let i = 0; i < 3 && !(await button.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(button, 'reached with Tab').toBeFocused();
  const opened = page.waitForEvent('popup');
  await page.keyboard.press('Enter');
  const exported = await opened;
  await expect(exported).toHaveURL(/^blob:/);
  return exported;
}

/** Imports the sample under its own name, unless the server has it already. */
async function ensureDataset(request: APIRequestContext): Promise<void> {
  const listed = await request.get('/api/datasets', { headers: auth() });
  expect(listed.status(), 'GET /api/datasets').toBe(200);
  if (((await listed.json()) as Schemas['DatasetSummary'][]).some((d) => d.name === DATASET)) return;
  const imported = await request.post('/api/datasets', {
    params: { name: DATASET },
    headers: { ...auth(), 'content-type': 'application/json' },
    data: readFileSync(DATASET_FILE),
  });
  expect(imported.status(), `POST /api/datasets?name=${DATASET}`).toBe(201);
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
    sessionName = name;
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
    const answered = (await started.json()) as Schemas['ExamScheduleStatus'];
    const { id } = answered;
    scheduleId = id;
    const run = await untilSolved('exam schedule', answered, () => schedule(request, id));
    expect(run.publishedAt ?? null, 'a draft is not published').toBeNull();

    // January and February lie after the classes of the term, so there is nothing to compare with (#904).
    const weekly = page.getByRole('region', { name: 'Седмичен разпис' });
    await expect(weekly).toContainText(/В дните на сесията няма занятия от разписа „.+“, публикуван на |Няма публикуван седмичен разпис\./);

    await moveOneExam(page, request, id);

    // The draft is only for staff, so the file shows that the login token went along (#954).
    const math = (await examsOf(request, id)).find((e) => e.id === 'sit2-math')!;
    const exported = await openExport(page);
    await expect(
      exported.getByRole('row').filter({ hasText: math.discipline }).filter({ hasText: bulgarianDay(math.date!).slice(0, 10) }).first(),
    ).toBeVisible();
    await exported.close();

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
      await expect(page.getByText('Седмичен разпис', { exact: true })).toHaveCount(0);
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

      // The button stands whole on the phone, and its file has the one table of the chosen group (#954).
      const button = page.getByRole('button', { name: 'HTML експорт' });
      const box = (await button.boundingBox())!;
      expect(box.x, 'the button begins on the screen').toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, 'the button ends on the screen').toBeLessThanOrEqual(390);
      expect(await button.evaluate((e) => e.scrollWidth - e.clientWidth), 'the text of the button is cut off').toBeLessThanOrEqual(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        'the page scrolls sideways',
      ).toBe(0);
      const exported = await openExport(page);
      await expect(exported.getByRole('table')).toHaveCount(1);
      for (const { discipline } of GROUP_EXAMS) {
        await expect(exported.getByRole('row').filter({ hasText: discipline })).toHaveCount(1);
      }
      await expect(exported.getByRole('row').filter({ hasText: 'Синтетичен Преподавател' })).toHaveCount(GROUP_EXAMS.length);
      await exported.close();
      await expectNoSeriousViolations(page);
      await onlyServer();
    });
  });

  test('staff start a new run from the published schedule and read how many exams were moved', async ({ page, request }) => {
    test.setTimeout(PLAN_LIMIT_MS + 60_000);
    const onlyServer = watchApi(page);
    await loginAsStaff(page);
    await page.getByRole('tab', { name: 'Изпити' }).click();
    await page.getByRole('combobox', { name: 'Сесия' }).click();
    await page.getByRole('option', { name: new RegExp(`^${sessionName} `) }).click();
    const from = page.getByRole('combobox', { name: 'Започни от' });
    await expect(from).toHaveText('Празен график');
    await from.click();
    await expect(page.getByRole('option')).toHaveCount(2);
    await page.getByRole('option', { name: /\(Публикуван\)$/ }).click();
    await page.getByLabel('Време (секунди)').fill(String(PLAN_SECONDS));
    const answer = page.waitForResponse(posted('/api/exam-schedules'));
    await page.getByRole('button', { name: 'Генерирай' }).click();
    const response = await answer;
    expect(response.status(), 'POST /api/exam-schedules').toBe(202);
    const started = (await response.json()) as Schemas['ExamScheduleStatus'];
    expect(started.sourceExamScheduleId).toBe(scheduleId);
    await expect(page.getByText('Графикът се генерира; показан е най-добрият досега.')).toBeVisible();
    await expect(page.getByText(/^Преместени изпити/)).toHaveCount(0);
    const run = await untilSolved('exam schedule', started, () => schedule(request, started.id));
    expect(run.exams).toBe(SESSION.exams.length);
    expect(typeof run.moved, `moved: ${run.moved}`).toBe('number');
    await expect(page.getByText(`Преместени изпити: ${run.moved} от ${run.exams}`, { exact: true })).toBeVisible();
    await onlyServer();
  });
});

/** The second way to a session (#884): from the imported perfokartas. The draft stays unpublished, so visitors never see it. */
test('staff make a session from the imported data and generate its schedule', async ({ page, request }) => {
  test.setTimeout(PLAN_LIMIT_MS + 60_000);
  const onlyServer = watchApi(page);
  const name = `e2e от данни ${Date.now()}`;
  // The list and the form are used with the keyboard alone: no click until the session is created.
  const tabTo = async (control: Locator) => {
    for (let i = 0; i < 20; i++) {
      if (await control.evaluate((e) => e === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    await expect(control, 'reached with Tab').toBeFocused();
  };
  const choose = async (select: string, option: string | RegExp) => {
    await tabTo(page.getByRole('combobox', { name: select, exact: true }));
    await page.keyboard.press('Enter');
    const wanted = page.getByRole('option', { name: option }).first();
    await expect(wanted).toBeVisible();
    await page.keyboard.press('Home');
    for (let i = 0; i < 60 && !(await wanted.evaluate((e) => e === document.activeElement)); i++) {
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toHaveCount(0);
  };
  await ensureDataset(request);
  await loginAsStaff(page);
  await page.getByRole('tab', { name: 'Изпити' }).click();

  // The fields keep their place when the exams arrive (design D9.2).
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/exam-proposal*', async (route) => {
    await held;
    await route.continue();
  });
  await tabTo(page.getByRole('button', { name: 'Състави от импортирани данни' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('progressbar', { name: 'Зареждане на предложените изпити' })).toBeVisible();
  const place = async () => (await page.getByRole('combobox', { name: 'Импорт' }).boundingBox())!.y;
  const whileLoading = await place();
  release();
  await expect(page.getByText(/^Избрани: 0 от \d+$/)).toBeVisible();
  expect(await place(), 'the select „Импорт“ moves when the exams arrive').toBe(whileLoading);
  await page.unroute('**/exam-proposal*');
  await expect(page.getByLabel(/^Студенти: /).first()).toHaveCSS('text-align', 'right');
  await choose('Импорт', /^ai-sit\.json/);
  await expect(page.getByText(/^Избрани: 0 от \d+$/)).toBeVisible();
  await choose('Специалност', /^Софтуерни и интернет технологии$/);
  await choose('Курс', /^2$/);
  await tabTo(page.getByRole('checkbox', { name: 'Избери всички показани' }));
  await page.keyboard.press('Space');
  await expect(page.getByText(/^Избрани: 19 от \d+$/)).toBeVisible();
  await expectNoSeriousViolations(page);

  // On a phone the table scrolls inside its card and not the page (design D5.4).
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 780 });
  const table = page.getByRole('table').filter({ hasText: 'Дисциплина' });
  const widths = await table.evaluate((t) => ({
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    table: t.parentElement!.scrollWidth - t.parentElement!.clientWidth,
  }));
  expect(widths.page, 'the page scrolls sideways').toBe(0);
  expect(widths.table, 'the table scrolls in its card').toBeGreaterThan(0);
  await page.setViewportSize(desktop);

  // Past the 19 rows of three fields each.
  for (let row = 0; row < 19; row++) for (let field = 0; field < 3; field++) await page.keyboard.press('Tab');
  await tabTo(page.getByLabel('Първи ден'));
  await page.keyboard.type('11.01.2027');
  await tabTo(page.getByLabel('Последен ден'));
  await page.keyboard.type('30.01.2027');
  await tabTo(page.getByLabel('Име (по желание)'));
  await page.keyboard.type(name);
  const created = page.waitForResponse(posted('/api/exam-sessions'));
  await tabTo(page.getByRole('button', { name: 'Създай сесията' }));
  await page.keyboard.press('Enter');
  expect((await created).status(), 'POST /api/exam-sessions').toBe(201);
  await expect(page.getByRole('combobox', { name: 'Импорт' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Сесия' })).toContainText(name);

  await page.getByLabel('Време (секунди)').fill(String(PLAN_SECONDS));
  const answer = page.waitForResponse(posted('/api/exam-schedules'));
  await page.getByRole('button', { name: 'Генерирай' }).click();
  const started = await answer;
  expect(started.status(), 'POST /api/exam-schedules').toBe(202);
  const answered = (await started.json()) as Schemas['ExamScheduleStatus'];
  await untilSolved('exam schedule', answered, () => schedule(request, answered.id));
  const exams = await request.get(`/api/exam-schedules/${answered.id}/exams`, { headers: auth() });
  expect((await exams.json()) as Schemas['ScheduledExam'][]).toHaveLength(19);
  await onlyServer();
});
