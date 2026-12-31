import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { Schemas, Sheet, SheetEntry, TimeGrid, TimetableStatus } from '../src/api/client';
import { expectNoSeriousViolations } from './axe';
import { PLAN_LIMIT_MS, untilSolved, watchApi } from './server';
import { staffToken } from './staff';

/**
 * A visitor reads on a phone which class moved with a corrected timetable, and where it was (F2, F10, F11, #895).
 * Client, server and database are real. All classes of a first draft are pinned before it is published, so the draft
 * planned from it differs only by the one class that the test moves. The test leaves the second one published.
 */
const PLAN_SECONDS = 5;
const COMPARED = 'спрямо предишния публикуван разпис.';

const auth = () => ({ authorization: `Bearer ${staffToken()}` });

async function read<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path, { headers: auth() });
  expect(response.status(), `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

async function send<T>(request: APIRequestContext, path: string, data?: unknown, status = 200): Promise<T> {
  const response = await request.post(path, { headers: auth(), data });
  expect(response.status(), `POST ${path}: ${await response.text()}`).toBe(status);
  return (await response.json()) as T;
}

/** Plans the data for a few seconds, from nothing or from another timetable. */
async function plan(request: APIRequestContext, datasetId: string, fromTimetableId?: string): Promise<TimetableStatus> {
  const started = await send<TimetableStatus>(request, '/api/timetables', { datasetId, timeLimitSeconds: PLAN_SECONDS, fromTimetableId }, 202);
  return untilSolved('timetable', started, (id) => read<TimetableStatus>(request, `/api/timetables/${id}`));
}

/** The filters that find the sheets of one group, in every language and study form. */
const groupOf = ({ specialty, course, group }: Sheet) =>
  new URLSearchParams({ specialty, course: String(course), group }).toString();

/** Moves the first weekly class that the server lets start at another time; hard rules may break, a visitor still reads it. */
async function moveOne(request: APIRequestContext, draft: TimetableStatus, sheets: Sheet[], grid: TimeGrid): Promise<SheetEntry> {
  const { version = 0 } = await read<TimetableStatus>(request, `/api/timetables/${draft.id}`);
  const weekly = sheets.filter((s) => !s.days.some((d) => d.date)).flatMap((s) => s.entries);
  for (const entry of weekly) {
    for (const { day } of grid.days) {
      if (day === entry.day) continue;
      const move: Schemas['MoveRequest'] = { lessonId: entry.lessonId, day, startHour: entry.startHour, version, preview: false };
      const response = await request.post(`/api/timetables/${draft.id}/moves`, { headers: auth(), data: move });
      // 400: the server does not allow the place at all (R1, R9, R12).
      if (response.status() === 400) continue;
      expect(response.status(), 'move of a class').toBe(200);
      return entry;
    }
  }
  throw new Error(`The server allows none of the ${weekly.length} weekly classes of ${draft.id} on another day`);
}

/**
 * Opens the group as a visitor and shows the whole term, since the class need not run in the week of today. The hints of
 * the filters and the line with the changes come with answers of their own and push the switch down, so a click before
 * them can press at one place and release at another, and is lost (#996).
 */
async function openGroup(page: Page, filters: string, changes: string) {
  await page.goto(`/?${filters}#search`);
  await expect(page.getByRole('combobox', { name: 'Преподавател' })).toHaveAccessibleDescription(/^Показани са /);
  await expect(page.getByRole('note', { name: 'Обхват на данните' })).toBeVisible();
  await expect(page.getByText(changes, { exact: true })).toBeVisible();
  await page.getByRole('switch', { name: 'Цял семестър' }).click();
  await expect(page.getByText('Всички седмици на семестъра')).toBeVisible();
}

test('a visitor reads which class moved with a corrected timetable, and where it was', async ({ page, request }) => {
  test.setTimeout(2 * PLAN_LIMIT_MS + 60_000);
  const before = (await read<TimetableStatus[]>(request, '/api/timetables')).find((t) => t.publication === 'PUBLISHED');
  if (!before) throw new Error('The global setup has published no timetable');
  const grid = await read<TimeGrid>(request, '/api/time-grid');
  const sheetsOf = (id: string, query = '') => read<Sheet[]>(request, `/api/timetables/${id}/sheets?${query}`);

  const first = await plan(request, before.datasetId);
  const firstSheets = await sheetsOf(first.id);
  const lessonIds = [...new Set(firstSheets.flatMap((s) => s.entries).map((e) => e.lessonId))];
  await send(request, `/api/timetables/${first.id}/pins`, { lessonIds, pinned: true, version: first.version });
  await send(request, `/api/timetables/${first.id}/publish`);

  const second = await plan(request, before.datasetId, first.id);
  const was = await moveOne(request, second, firstSheets, grid);
  const { publishedAt = '' } = await send<TimetableStatus>(request, `/api/timetables/${second.id}/publish`);

  // What the server says about each group decides who must read what.
  const changes = await read<Schemas['TimetableChanges']>(request, `/api/timetables/${second.id}/changes?against=${first.id}`);
  expect(changes.lines.filter((l) => l.kind === 'MOVED').map((l) => l.lessonId), 'moved classes').toEqual([was.lessonId]);
  const groups = new Map<string, boolean>();
  for (const sheet of firstSheets) {
    const key = groupOf(sheet);
    groups.set(key, groups.get(key) || sheet.entries.some((e) => e.lessonId === was.lessonId));
  }
  const affected = [...groups].find(([, moved]) => moved)?.[0];
  const unaffected = [...groups].find(([, moved]) => !moved)?.[0];
  if (!affected || !unaffected) throw new Error(`The ${groups.size} groups are not both with and without the class ${was.lessonId}`);

  const onlyServer = watchApi(page);
  // In the time zone of the browser, as the visitor reads it.
  const published = await page.evaluate((iso) => {
    const at = new Date(iso);
    const two = (n: number) => String(n).padStart(2, '0');
    return `Публикуван на ${two(at.getDate())}.${two(at.getMonth() + 1)}.${at.getFullYear()} г.`;
  }, publishedAt);
  await openGroup(page, affected, `${published} 1 преместено занятие ${COMPARED}`);
  const [hour, minutes] = grid.hours.find((h) => h.index === was.startHour)!.start.split(':');
  const day = grid.days.find((d) => d.day === was.day)!.label;
  const text = `променено: беше ${day}, ${Number(hour)}:${minutes}, зала ${was.room}`;
  const moved = page.getByRole('listitem').filter({ hasText: text });
  await expect(moved.first()).toBeVisible();
  await expect(moved.first()).toContainText(was.subject);
  await expect(page.getByText(/^променено: /)).toHaveCount(await moved.count());
  await expectNoSeriousViolations(page);

  await openGroup(page, unaffected, `${published} Няма преместени занятия ${COMPARED}`);
  await expect(page.getByRole('listitem').first()).toBeVisible();
  await expect(page.getByText(/^променено: /)).toHaveCount(0);
  await onlyServer();
});
