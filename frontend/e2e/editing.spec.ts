import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import type { MoveResult } from '../src/components/LessonEditor';
import type { DatasetSummary, LessonRoom, Schemas, Sheet, SheetEntry, TimeGrid, TimetableStatus } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { PLAN_LIMIT_MS, untilSolved, watchApi } from './server';
import { loginAsStaff, staffToken } from './staff';

/**
 * Editing a timetable by hand (F2, F15, #295): staff move a class of a draft with the keyboard, undo it, pin it and
 * plan again, and give a class another room (#867). Client, server and database are real; only the login is answered by
 * staff.ts. Every run plans a draft of its own, since the published timetable of the global setup cannot be edited.
 */
const PLAN_SECONDS = 5;
/** The page draws the first ten sheets, and ten more with each „Покажи още“. */
const SHOWN_SHEETS = 10;

interface Place {
  day: string;
  startHour: number;
}

/** A class of a weekly sheet, and the position of that sheet on the page. */
interface Shown {
  entry: SheetEntry;
  sheet: number;
}

/** A class, another place, and the arrow keys that lead there. */
interface Move extends Shown {
  keys: string[];
  to: Place;
}

const auth = () => ({ authorization: `Bearer ${staffToken()}` });

async function read<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path, { headers: auth() });
  expect(response.status(), `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

/** Plans the data for a few seconds, from nothing or from another timetable. */
async function plan(request: APIRequestContext, datasetId: string, fromTimetableId?: string): Promise<TimetableStatus> {
  const response = await request.post('/api/timetables', {
    headers: auth(),
    data: { datasetId, timeLimitSeconds: PLAN_SECONDS, fromTimetableId },
  });
  expect(response.status(), 'POST /api/timetables').toBe(202);
  const started = (await response.json()) as TimetableStatus;
  return untilSolved('timetable', started, (id) => read<TimetableStatus>(request, `/api/timetables/${id}`));
}

const sheetsOf = (request: APIRequestContext, id: string) => read<Sheet[]>(request, `/api/timetables/${id}/sheets`);

/** The places of a class on all sheets of the server; a class of several groups is on several sheets, at one place. */
async function placesOf(request: APIRequestContext, id: string, lessonId: string): Promise<string[]> {
  const entries = (await sheetsOf(request, id)).flatMap((s) => s.entries).filter((e) => e.lessonId === lessonId);
  return [...new Set(entries.map((e) => name(e)))];
}

/** The rooms of a class on all sheets of the server. */
async function roomsOf(request: APIRequestContext, id: string, lessonId: string): Promise<string[]> {
  const entries = (await sheetsOf(request, id)).flatMap((s) => s.entries).filter((e) => e.lessonId === lessonId);
  return [...new Set(entries.map((e) => e.room))];
}

const name = ({ day, startHour }: Place) => `${day} ${startHour}`;

const publishedVersions = async (request: APIRequestContext) =>
  (await read<TimetableStatus[]>(request, '/api/timetables'))
    .filter((t) => t.publication === 'PUBLISHED')
    .map((t) => `${t.id} version ${t.version}`)
    .sort((a, b) => a.localeCompare(b));

const breaksHardRule = (result: MoveResult) => result.changes.some((c) => c.hard && c.worse);

/** One key as often as it takes to go from one position of a list to another. */
const steps = (from: number, to: number, forward: string, back: string): string[] =>
  Array.from({ length: Math.abs(to - from) }, () => (to > from ? forward : back));

/**
 * The classes of all weekly sheets, in the order of the page; a sheet with dates is not edited by hand. The sheets
 * drawn at first have only four of them in the sample, too few for every plan to offer what a test needs (#852).
 */
const weeklyClasses = (sheets: Sheet[]): Shown[] =>
  sheets.flatMap(({ days, entries }, sheet) => (days.some((d) => d.date) ? [] : entries.map((entry) => ({ entry, sheet }))));

/** How often „Покажи още“ is pressed until a sheet is drawn. */
const pagesBefore = (sheet: number) => Math.floor(sheet / SHOWN_SHEETS);

/** Every move of the weekly classes, on the sheets drawn first and with the fewest keys first; hours step as in the editor (R1). */
function movesOf(sheets: Sheet[], grid: TimeGrid): Move[] {
  const days = grid.days.map((d) => d.day);
  const movesOfClass = ({ entry, sheet }: Shown): Move[] => {
    const starts = ((entry.hours >= 3 ? grid.longClassStartHours : grid.classStartHours) ?? []).filter(
      (s) => s + entry.hours - 1 <= grid.hours.length,
    );
    const now = starts.indexOf(entry.startHour);
    if (now < 0) return [];
    return days.flatMap((day, d) =>
      starts.map((startHour, s) => ({
        entry,
        sheet,
        to: { day, startHour },
        keys: [...steps(days.indexOf(entry.day), d, 'ArrowDown', 'ArrowUp'), ...steps(now, s, 'ArrowRight', 'ArrowLeft')],
      })),
    );
  };
  return weeklyClasses(sheets)
    .flatMap(movesOfClass)
    .filter((move) => move.keys.length > 0)
    .sort((a, b) => pagesBefore(a.sheet) - pagesBefore(b.sheet) || a.keys.length - b.keys.length);
}

/** Whether no other class shares the hours of this one at a place, on every sheet that has it: its cell is its own there. */
function isAlone({ lessonId, hours }: SheetEntry, at: Place, sheets: Sheet[]): boolean {
  return sheets
    .filter((s) => s.entries.some((e) => e.lessonId === lessonId))
    .flatMap((s) => s.entries)
    .every(
      (e) =>
        e.lessonId === lessonId || e.day !== at.day || e.startHour >= at.startHour + hours || at.startHour >= e.startHour + e.hours,
    );
}

/** The first of the moves that the server allows and whose preview fits, if there is one; nothing is saved. */
async function firstMove(request: APIRequestContext, id: string, moves: Move[], fits: (r: MoveResult) => boolean): Promise<Move | undefined> {
  const { version } = await read<TimetableStatus>(request, `/api/timetables/${id}`);
  for (const move of moves) {
    const response = await request.post(`/api/timetables/${id}/moves`, {
      headers: auth(),
      data: { lessonId: move.entry.lessonId, ...move.to, version, preview: true },
    });
    // 400: the server does not allow the place at all (R1, R9, R12).
    if (response.status() === 400) continue;
    expect(response.status(), 'preview of a move').toBe(200);
    if (fits((await response.json()) as MoveResult)) return move;
  }
  return undefined;
}

/** The first weekly class with a second room that is free at its own hour, and that room. */
async function classWithFreeRoom(
  request: APIRequestContext,
  id: string,
  sheets: Sheet[],
): Promise<(Shown & { room: LessonRoom }) | undefined> {
  for (const { entry, sheet } of weeklyClasses(sheets)) {
    const query = new URLSearchParams({ lessonId: entry.lessonId, day: entry.day, startHour: String(entry.startHour) });
    const rooms = await read<LessonRoom[]>(request, `/api/timetables/${id}/lesson-rooms?${query}`);
    const room = rooms.find((r) => r.free && r.id !== entry.room);
    if (room) return { entry, room, sheet };
  }
  return undefined;
}

const lesson = (page: Page, { lessonId }: SheetEntry) => page.locator(`[data-lesson="${lessonId}"]`).first();

const editorOf = (page: Page) => page.getByRole('region', { name: 'Редактиране на разписа' });

/** Opens a draft and draws its sheets up to the one at a position. */
async function openDraft(page: Page, id: string, sheet: number): Promise<Locator> {
  await loginAsStaff(page);
  await page.goto('/#timetables');
  await page.getByRole('combobox', { name: 'Разпис' }).click();
  await page.locator(`[role="option"][data-value="${id}"]`).click();
  await expect(editorOf(page)).toBeVisible();
  for (let i = 0; i < pagesBefore(sheet); i++) await page.getByRole('button', { name: /^Покажи още/ }).click();
  return editorOf(page);
}

/** Chooses a class with the keyboard. */
async function select(page: Page, entry: SheetEntry): Promise<void> {
  await lesson(page, entry).focus();
  await page.keyboard.press('Enter');
  await expect(lesson(page, entry)).toHaveAttribute('aria-pressed', 'true');
}

/** Moves the chosen class with the arrow keys, and returns the preview of its last place once the panel shows it. */
async function moveWithKeys(page: Page, { keys, to }: Move): Promise<MoveResult> {
  const answer = page.waitForResponse((r) => {
    if (r.request().method() !== 'POST' || !r.url().endsWith('/moves')) return false;
    // A place on the way may be asked for too, when the keys come slowly.
    const asked = r.request().postDataJSON() as Schemas['MoveRequest'];
    return asked.preview === true && asked.day === to.day && asked.startHour === to.startHour;
  });
  for (const key of keys) await page.keyboard.press(key);
  const response = await answer;
  expect(response.status(), 'preview of the page').toBe(200);
  const preview = (await response.json()) as MoveResult;
  await expect(editorOf(page).getByLabel('Правила при преместването')).toContainText(
    `Оценка: ${preview.scoreBefore} → ${preview.score}`,
  );
  return preview;
}

/** Saves the previewed move; one that breaks a hard rule only after `beforeTick` and the tick in the dialog. */
async function save(page: Page, entry: SheetEntry, preview: MoveResult, beforeTick?: () => Promise<void>): Promise<void> {
  await editorOf(page).getByRole('button', { name: 'Запази преместването' }).click();
  const hard = breaksHardRule(preview);
  console.log(`Move of ${entry.lessonId}: ${hard ? 'breaks a hard rule, confirmed in the dialog' : 'breaks no hard rule'}`);
  if (hard) {
    const dialog = page.getByRole('dialog', { name: 'Преместването нарушава твърди правила' });
    const confirm = dialog.getByRole('button', { name: 'Запази въпреки това' });
    await expect(confirm).toBeDisabled();
    await beforeTick?.();
    await dialog.getByRole('checkbox', { name: 'Разбирам, че разписът няма да е допустим, и искам да запазя' }).check();
    await confirm.click();
  }
  await expect(editorOf(page).getByText(`Преместването на „${entry.subject}“ е запазено. Оценка: ${preview.score}.`)).toBeVisible();
}

/** Pins the chosen class; the sheets that are read again show it. */
async function pin(page: Page, entry: SheetEntry): Promise<void> {
  await editorOf(page).getByRole('button', { name: 'Закрепи', exact: true }).click();
  await expect(
    editorOf(page).getByText(`„${entry.subject}“ е закрепено и няма да се мести при ново генериране.`),
  ).toBeVisible();
  await expect(lesson(page, entry)).toHaveAttribute('aria-label', /, закрепено$/);
}

/** The class is in the cell of a place, and in no other cell. */
async function expectInCell(page: Page, { lessonId }: SheetEntry, { day, startHour }: Place): Promise<void> {
  const cells = page.locator('td[data-day]').filter({ has: page.locator(`[data-lesson="${lessonId}"]`) });
  await expect
    .poll(async () => {
      const found = await cells.evaluateAll((all) => all.map((td) => `${td.dataset.day} ${td.dataset.hour}`));
      return [...new Set(found)];
    }, `cells of ${lessonId}`)
    .toEqual([name({ day, startHour })]);
}

test.describe.serial('editing a draft by hand', () => {
  let draft: TimetableStatus;
  let grid: TimeGrid;
  let publishedBefore: string[];
  /** The pinned classes with the places they must keep. */
  const pinned: { lessonId: string; at: Place }[] = [];

  test.beforeAll(async ({ request }) => {
    test.setTimeout(PLAN_LIMIT_MS + 30_000);
    publishedBefore = await publishedVersions(request);
    expect(publishedBefore.length, 'published timetables of the global setup').toBeGreaterThan(0);
    const published = (await read<TimetableStatus[]>(request, '/api/timetables')).find((t) => t.publication === 'PUBLISHED');
    const dataset = (await read<DatasetSummary[]>(request, '/api/datasets')).find((d) => d.id === published?.datasetId);
    if (!dataset) throw new Error(`The data of the published timetable ${published?.id} is not on the server`);
    grid = await read<TimeGrid>(request, '/api/time-grid');
    draft = await plan(request, dataset.id);
    expect(draft.publication, `publication of the timetable ${draft.id}`).toBe('DRAFT');
  });

  test('a class is moved with the keyboard, put back and pinned', async ({ page, request }) => {
    const onlyServer = watchApi(page);
    const sheets = await sheetsOf(request, draft.id);
    const free = movesOf(sheets, grid).filter(({ entry, to }) => isAlone(entry, entry, sheets) && isAlone(entry, to, sheets));
    // Rather one that is saved without the dialog; the next test takes the other way.
    const move =
      (await firstMove(request, draft.id, free, (r) => !breaksHardRule(r))) ?? (await firstMove(request, draft.id, free, () => true));
    if (!move) throw new Error(`The server allows none of ${free.length} moves to a free place in the draft ${draft.id}`);
    const { entry, sheet, to } = move;
    const from = { day: entry.day, startHour: entry.startHour };

    const editor = await openDraft(page, draft.id, sheet);
    await expectInCell(page, entry, from);
    await select(page, entry);
    const preview = await moveWithKeys(page, move);
    await expectNoSeriousViolations(page);

    await save(page, entry, preview);
    await expectInCell(page, entry, to);
    expect(await placesOf(request, draft.id, entry.lessonId), 'place after the save').toEqual([name(to)]);

    await editor.getByRole('button', { name: `Отмени последното (${entry.subject})`, exact: true }).click();
    await expect(editor.getByText(`Преместването на „${entry.subject}“ е отменено.`)).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Отмени последното', exact: true })).toBeDisabled();
    await expectInCell(page, entry, from);
    expect(await placesOf(request, draft.id, entry.lessonId), 'place after the undo').toEqual([name(from)]);

    await select(page, entry);
    await pin(page, entry);
    await expectInCell(page, entry, from);
    pinned.push({ lessonId: entry.lessonId, at: from });
    await onlyServer();
  });

  test('only the room of a class is changed, and the undo brings the old room back', async ({ page, request }) => {
    const onlyServer = watchApi(page);
    const found = await classWithFreeRoom(request, draft.id, await sheetsOf(request, draft.id));
    if (!found) throw new Error(`No weekly class of the draft ${draft.id} has a second free room at its hour`);
    const { entry, room, sheet } = found;

    const editor = await openDraft(page, draft.id, sheet);
    await select(page, entry);
    const rooms = editor.getByRole('combobox', { name: 'Нова зала' });
    await expect(rooms).toBeEnabled();
    await expect(rooms).toContainText(entry.room);
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/moves'));
    await rooms.click();
    await page.getByRole('option', { name: `${room.id} — ${room.capacity} места`, exact: true }).click();
    const response = await answer;
    expect(response.status(), 'preview of the page').toBe(200);
    expect(response.request().postDataJSON(), 'question of the preview').toMatchObject({
      lessonId: entry.lessonId, day: entry.day, startHour: entry.startHour, roomId: room.id, preview: true,
    });
    const preview = (await response.json()) as MoveResult;
    await expect(editor.getByLabel('Правила при преместването')).toBeVisible();
    await expectNoSeriousViolations(page);

    await save(page, entry, preview);
    expect(await roomsOf(request, draft.id, entry.lessonId), 'room after the save').toEqual([room.id]);
    expect(await placesOf(request, draft.id, entry.lessonId), 'place after the save').toEqual([name(entry)]);

    await editor.getByRole('button', { name: `Отмени последното (${entry.subject})`, exact: true }).click();
    await expect(editor.getByText(`Преместването на „${entry.subject}“ е отменено.`)).toBeVisible();
    expect(await roomsOf(request, draft.id, entry.lessonId), 'room after the undo').toEqual([entry.room]);
    expect(await placesOf(request, draft.id, entry.lessonId), 'place after the undo').toEqual([name(entry)]);
    await onlyServer();
  });

  test('a move that breaks a hard rule is saved only after the confirmation', async ({ page, request }) => {
    const onlyServer = watchApi(page);
    const sheets = await sheetsOf(request, draft.id);
    // Onto hours that another class of the group has: it breaks a hard rule, so a new plan would repair it but for the pin.
    const taken = movesOf(sheets, grid).filter(({ entry, to }) => !entry.pinned && !isAlone(entry, to, sheets));
    const move = await firstMove(request, draft.id, taken, breaksHardRule);
    if (!move) throw new Error(`None of ${taken.length} moves onto another class breaks a hard rule in the draft ${draft.id}`);
    const { entry, sheet, to } = move;

    await openDraft(page, draft.id, sheet);
    await select(page, entry);
    const preview = await moveWithKeys(page, move);
    expect(breaksHardRule(preview), 'the page sees the broken hard rule').toBe(true);
    await expectNoSeriousViolations(page);
    await save(page, entry, preview, async () =>
      expect(await placesOf(request, draft.id, entry.lessonId), 'place before the tick').toEqual([name(entry)]),
    );
    expect(await placesOf(request, draft.id, entry.lessonId), 'place after the confirmation').toEqual([name(to)]);

    await select(page, entry);
    await pin(page, entry);
    pinned.push({ lessonId: entry.lessonId, at: to });
    await onlyServer();
  });

  test('planning again keeps the pinned classes, and the published timetable is as before', async ({ request }) => {
    test.setTimeout(PLAN_LIMIT_MS + 30_000);
    expect(pinned).toHaveLength(2);
    const again = await plan(request, draft.datasetId, draft.id);
    expect(again.id).not.toBe(draft.id);
    console.log(`Planned again: ${again.moved} classes moved`);
    for (const { lessonId, at } of pinned) {
      expect(await placesOf(request, again.id, lessonId), `place of the pinned class ${lessonId}`).toEqual([name(at)]);
    }
    expect(await publishedVersions(request), 'published timetables').toEqual(publishedBefore);
  });
});
