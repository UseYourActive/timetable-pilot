import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { useLayoutEffect, useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, type LessonRoom, type Sheet, type TimetableStatus } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { EDIT_CONFLICT, MovePanel, useLessonEditor, type MoveResult } from './LessonEditor';
import { SheetView } from './SheetView';

// Nearly every test here waits for a preview, so a real quarter of a second each was most of the time of this file
// (#1012). The shorter delay still gathers the keys of one turn into one question; the tests of the delay itself are below.
const SHORT_DELAY = 20;
vi.mock('../lib/previewDelay', () => ({ PREVIEW_DELAY: 20 }));

const run = {
  id: '11111111-1111-1111-1111-111111111111',
  datasetId: '22222222-2222-2222-2222-222222222222',
  status: 'SOLVED',
  publication: 'DRAFT',
  score: '0hard/-10soft',
  lessons: 1,
  version: 3,
  createdAt: '2026-12-01T10:00:00Z',
} as TimetableStatus;

const empty = (from: number) =>
  Array.from({ length: 14 - from }, (_, i) => ({ startHour: from + i, colSpan: 1, rowSpan: 1, entries: [], shaded: false }));

const sheet = {
  key: 'k',
  academicYear: '2026/2027',
  semester: 'ЗИМЕН',
  course: 3,
  stream: '',
  specialty: 'Софтуерни и интернет технологии',
  specialtyShort: 'СИТ',
  group: '1',
  language: 'BULGARIAN',
  subgroups: ['а'],
  entries: [
    {
      lessonId: 'lab', day: 'MONDAY', startHour: 3, hours: 2, subgroup: '*', type: 'LAB', typeLabel: 'л.у.',
      subject: 'Програмни среди', subjectShort: 'ПС', teacher: 'Р. Радков', teacherId: 't', room: '404 ТВ',
      weeks: '', parity: 'EVERY',
    },
  ],
  days: [
    { day: 'MONDAY', label: 'понеделник', rows: [{ subgroup: 'а', cells: [...empty(1).slice(0, 2), { startHour: 3, colSpan: 2, rowSpan: 1, entries: [0], shaded: false }, ...empty(5)] }] },
    { day: 'TUESDAY', label: 'вторник', rows: [{ subgroup: 'а', cells: empty(1) }] },
  ],
  electives: [],
  notes: [],
} as unknown as Sheet;

const result = (over: Partial<MoveResult> = {}): MoveResult => ({
  scoreBefore: '0hard/-10soft',
  score: '0hard/-8soft',
  hardScore: 0,
  softScore: -8,
  feasible: true,
  saved: false,
  version: 3,
  changes: [],
  violations: [],
  ...over,
});

const conflict = result({
  score: '-1hard/-10soft',
  hardScore: -1,
  feasible: false,
  changes: [
    {
      constraint: 'Преподавател в две занятия едновременно', rule: 'R3', hard: true, matchesBefore: 0, matches: 1,
      scoreBefore: '0hard', score: '-1hard', worse: true, examples: ['Р. Радков: вторник 07:15'],
    },
  ],
});

type Body = Record<string, unknown>;

function mockPost(preview: MoveResult = result()) {
  const calls: { path: string; body: Body }[] = [];
  let version = 3;
  vi.spyOn(api, 'POST').mockImplementation(((path: string, init: { body: Body }) => {
    calls.push({ path, body: init.body });
    const ok = (data: unknown) => Promise.resolve({ data, error: undefined, response: new Response() });
    if (path.endsWith('/moves')) {
      if (init.body.preview) return ok(preview);
      version += 1;
      return ok({ ...preview, saved: true, version });
    }
    if (path.endsWith('/pins')) return ok({ ...run, version: ++version });
    return ok({ ...run, id: '33333333-3333-3333-3333-333333333333', status: 'SOLVING' });
  }) as never);
  return calls;
}

/** The sheet of another group: the same grid, without the class of `sheet`. */
const otherSheet = {
  ...sheet,
  key: 'other',
  specialty: 'Компютърни системи и технологии',
  specialtyShort: 'КСТ',
  entries: [],
  days: sheet.days.map((d) => ({ ...d, rows: d.rows.map((r) => ({ ...r, cells: empty(1) })) })),
} as unknown as Sheet;

/** One array for every render, as the page keeps the answer until it reads the sheets again. */
const SHEETS = [sheet];

/** `sheet` as the server sends it once its class is pinned. */
const pinnedSheet = { ...sheet, entries: sheet.entries.map((e) => ({ ...e, pinned: true })) };

function Harness({
  onSaved = () => undefined,
  onReload = () => Promise.resolve(),
  onSolving = () => undefined,
  others = false,
  current = run,
  sheets = SHEETS,
}: { onSaved?: () => void; onReload?: () => Promise<void>; onSolving?: (r: TimetableStatus) => void; others?: boolean; current?: TimetableStatus; sheets?: Sheet[] }) {
  const editor = useLessonEditor({ run: current, grid: DEFAULT_GRID, sheets, enabled: true, onSaved, onReload, onSolving });
  return (
    <>
      <MovePanel editor={editor} grid={DEFAULT_GRID} />
      {sheets.map((s) => (
        <SheetView key={s.key} sheet={s} grid={DEFAULT_GRID} editing={editor.editing} />
      ))}
      {others && <SheetView sheet={otherSheet} grid={DEFAULT_GRID} editing={editor.editing} />}
    </>
  );
}

const lesson = () => screen.getByRole('button', { name: /^л\.у\. ПС - 404 ТВ, Програмни среди/ });
const moves = (calls: { path: string; body: Body }[], preview: boolean) =>
  calls.filter((c) => c.path.endsWith('/moves') && Boolean(c.body.preview) === preview).map((c) => c.body);

/** The rooms of the held class as the server sorts them: the free ones first. */
const ROOMS: LessonRoom[] = [
  { id: '404 ТВ', type: 'COMPUTER_LAB', capacity: 24, free: true },
  { id: '410 ТВ', type: 'COMPUTER_LAB', capacity: 30, free: true },
  { id: '303 ТВ', type: 'COMPUTER_LAB', capacity: 26, free: false },
];

type RoomsInit = { params: { path: { timetableId: string }; query: { lessonId: string; day: string; startHour: number } } };

/** Answers every question for the rooms at once; returns what was asked. */
function mockRooms(answer: (init: RoomsInit) => unknown = () => ({ data: ROOMS, response: new Response() })) {
  const asked: { id: string; day: string; startHour: number; lessonId: string }[] = [];
  vi.spyOn(api, 'GET').mockImplementation(((path: string, init: RoomsInit) => {
    expect(path).toBe('/api/timetables/{timetableId}/lesson-rooms');
    asked.push({ id: init.params.path.timetableId, ...init.params.query });
    return Promise.resolve(answer(init));
  }) as never);
  return asked;
}

beforeEach(() => void mockRooms());
afterEach(() => vi.restoreAllMocks());

describe('LessonEditor', () => {
  it('asks the server only once the class has rested over a place, a quarter of a second in the real client', async () => {
    const real = await vi.importActual<typeof import('../lib/previewDelay')>('../lib/previewDelay');
    expect(real.PREVIEW_DELAY).toBe(250);
    vi.useFakeTimers();
    try {
      const calls = mockPost();
      render(<Harness />);
      fireEvent.click(lesson());
      fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
      await act(() => vi.advanceTimersByTimeAsync(SHORT_DELAY - 1));
      fireEvent.keyDown(lesson(), { key: 'ArrowDown' });
      await act(() => vi.advanceTimersByTimeAsync(SHORT_DELAY - 1));
      expect(calls).toEqual([]);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(moves(calls, true)).toEqual([{ lessonId: 'lab', day: 'TUESDAY', startHour: 5, version: 3, preview: true }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves a class by keyboard and sends the right change', async () => {
    const calls = mockPost();
    const onSaved = vi.fn();
    render(<Harness onSaved={onSaved} />);
    lesson().focus();
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    expect(lesson()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
    fireEvent.keyDown(lesson(), { key: 'ArrowDown' });

    await waitFor(() => expect(screen.getByText(/0hard\/-10soft → 0hard\/-8soft/)).toBeInTheDocument());
    // → steps to the next start a 2-hour class may use (R1: 09:15 → 11:15), ↓ to the next day.
    expect(moves(calls, true).at(-1)).toEqual({ lessonId: 'lab', day: 'TUESDAY', startHour: 5, version: 3, preview: true });
    // The place it would go to is marked as good, in colour and in words.
    expect(document.querySelector('td.target-good')).toHaveTextContent('✓ Допустимо');

    fireEvent.click(screen.getByRole('button', { name: 'Запази преместването' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(moves(calls, false)).toEqual([{ lessonId: 'lab', day: 'TUESDAY', startHour: 5, version: 3, preview: false }]);
    expect(screen.getByText(/Преместването на „Програмни среди“ е запазено/)).toBeInTheDocument();
  });

  it('moves a class by drag and drop', async () => {
    const calls = mockPost();
    render(<Harness />);
    const data = { setData: vi.fn(), getData: () => 'lab' };
    fireEvent.dragStart(lesson(), { dataTransfer: data });
    const tuesday = document.querySelector('td[data-day="TUESDAY"][data-hour="7"]') as HTMLElement;
    fireEvent.dragOver(tuesday, { dataTransfer: data });
    fireEvent.drop(tuesday, { dataTransfer: data });

    await waitFor(() => expect(moves(calls, true)).toHaveLength(1));
    expect(moves(calls, true)[0]).toEqual({ lessonId: 'lab', day: 'TUESDAY', startHour: 7, version: 3, preview: true });
    expect(data.setData).toHaveBeenCalledWith('text/plain', 'lab');
  });

  it('shows a broken rule before saving and saves only after a confirmation', async () => {
    const calls = mockPost(conflict);
    render(<Harness />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowDown' });

    const rules = await screen.findByLabelText('Правила при преместването');
    expect(within(rules).getByText(/R3 Преподавател в две занятия едновременно \(твърдо\) се нарушава повече: 0 → 1 пъти/)).toBeInTheDocument();
    expect(document.querySelector('td.target-bad')).toHaveTextContent('✕ Нарушава твърдо правило');

    fireEvent.click(screen.getByRole('button', { name: 'Запази преместването' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Р. Радков: вторник 07:15/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Запази въпреки това' });
    expect(confirm).toBeDisabled();
    expect(moves(calls, false)).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(confirm);
    await waitFor(() => expect(moves(calls, false)).toHaveLength(1));
  });

  it.each([
    [0, false],
    [-1, true],
  ])('says next to the score that hard rules are broken only when they are: hardScore %i', async (hardScore, shown) => {
    mockPost(result({ score: `${hardScore}hard/-8soft`, hardScore, feasible: false }));
    render(<Harness />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowDown' });

    const score = await screen.findByText(/^Оценка: /);
    expect(score.textContent?.includes('(има нарушени твърди правила)')).toBe(shown);
  });

  it('undoes the last change by the opposite move', async () => {
    const calls = mockPost();
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Отмени последното' })).toBeDisabled();
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
    await screen.findByLabelText('Правила при преместването');
    fireEvent.click(screen.getByRole('button', { name: 'Запази преместването' }));

    const undo = await screen.findByRole('button', { name: 'Отмени последното (Програмни среди)' });
    fireEvent.click(undo);
    await screen.findByText(/Преместването на „Програмни среди“ е отменено/);
    // Back to Monday 3 with the version the save returned.
    expect(moves(calls, false).at(-1)).toEqual({ lessonId: 'lab', day: 'MONDAY', startHour: 3, version: 4, preview: false });
    expect(screen.getByRole('button', { name: 'Отмени последното' })).toBeDisabled();
  });

  it('pins the held class and solves again from this timetable', async () => {
    const calls = mockPost();
    const onSolving = vi.fn();
    render(<Harness onSolving={onSolving} />);
    fireEvent.click(lesson());
    fireEvent.click(screen.getByRole('button', { name: 'Закрепи' }));
    await screen.findByText(/е закрепено и няма да се мести/);
    expect(calls.find((c) => c.path.endsWith('/pins'))?.body).toEqual({ lessonIds: ['lab'], pinned: true, version: 3 });

    fireEvent.click(screen.getByRole('button', { name: 'Генерирай отново' }));
    await waitFor(() => expect(onSolving).toHaveBeenCalled());
    expect(calls.find((c) => c.path === '/api/timetables')?.body).toEqual({ datasetId: run.datasetId, fromTimetableId: run.id });
  });

  const pinButtons = () => screen.getAllByRole('button', { name: /^(Закрепи|Освободи)$/ }).map((b) => b.textContent);

  it.each([
    ['Освободи', pinnedSheet, false],
    ['Закрепи', sheet, true],
  ])('shows only „%s“ for the held class (#558)', async (name, shown, pinned) => {
    const calls = mockPost();
    render(<Harness sheets={[shown]} />);
    fireEvent.click(lesson());
    expect(pinButtons()).toEqual([name]);
    click(name);
    await screen.findByText(/закрепено( и няма да се мести.*)?\.$/);
    expect(calls.at(-1)?.body).toMatchObject({ lessonIds: ['lab'], pinned });
    // The other button now, with the class still held.
    expect(pinButtons()).toEqual([pinned ? 'Освободи' : 'Закрепи']);
    expect(lesson()).toHaveAttribute('aria-pressed', 'true');
  });

  it('takes the pin of the held class from newly read sheets, without a new preview (#558)', async () => {
    const calls = mockPost();
    const view = render(<Harness />);
    await hold();
    const asked = moves(calls, true).length;
    view.rerender(<Harness sheets={[pinnedSheet]} />);
    expect(pinButtons()).toEqual(['Освободи']);
    expect(screen.getByLabelText('Правила при преместването')).toBeInTheDocument();
    // A filter that leaves the class out says nothing about its pin.
    view.rerender(<Harness sheets={[otherSheet]} />);
    expect(pinButtons()).toEqual(['Освободи']);
    view.rerender(<Harness />);
    expect(pinButtons()).toEqual(['Закрепи']);
    expect(moves(calls, true)).toHaveLength(asked);
  });

  it('keeps the button when the server refuses the pin (#558)', async () => {
    refuse(500, {});
    render(<Harness />);
    pinClass();
    await screen.findByText(/^Промяната не е възможна\./);
    expect(pinButtons()).toEqual(['Закрепи']);
  });

  /** Works like `mockPost` until `on`; from then on the calls that `on` names are refused. */
  function refuse(status: number, body: unknown, on: (path: string, body: Body) => boolean = () => true) {
    const calls = mockPost();
    const answer = vi.mocked(api.POST).getMockImplementation() as unknown as (path: string, init: { body: Body }) => unknown;
    const state = { active: true };
    vi.mocked(api.POST).mockImplementation(((path: string, init: { body: Body }) => {
      if (!state.active || !on(path, init.body)) return answer(path, init);
      calls.push({ path, body: init.body });
      return Promise.resolve({ data: undefined, error: body, response: new Response(null, { status }) });
    }) as never);
    return { calls, state };
  }

  const STALE = 'Разписът е променен от друг потребител (версия 3, текуща 7); заредете го отново';
  const isMove = (preview: boolean) => (path: string, body: Body) => path.endsWith('/moves') && Boolean(body.preview) === preview;
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const hold = async () => {
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
    await screen.findByLabelText('Правила при преместването');
  };
  const saveMove = async () => {
    await hold();
    click('Запази преместването');
  };
  const undoMove = async () => {
    await saveMove();
    fireEvent.click(await screen.findByRole('button', { name: /^Отмени последното \(/ }));
  };
  const pinClass = () => {
    fireEvent.click(lesson());
    click('Закрепи');
  };
  const unpinClass = () => {
    fireEvent.click(lesson());
    click('Освободи');
  };

  it.each<[string, (path: string, body: Body) => boolean, () => unknown, Sheet[]?]>([
    ['save', isMove(false), saveMove],
    // Only the undo goes back to the former hour.
    ['undo', (path, body) => isMove(false)(path, body) && body.startHour === 3, undoMove],
    ['pin', (path) => path.endsWith('/pins'), pinClass],
    ['unpin', (path) => path.endsWith('/pins'), unpinClass, [pinnedSheet]],
    ['preview', isMove(true), () => {
      fireEvent.keyDown(lesson(), { key: 'Enter' });
      fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
    }],
    ['solve again', (path) => path === '/api/timetables', () => click('Генерирай отново')],
  ])('shows the reason of the server and the reload for a 409 on %s (#557)', async (_, on, act, sheets) => {
    refuse(409, { detail: STALE }, on);
    render(<Harness sheets={sheets} />);
    await act();
    const alert = (await screen.findByText(`Промяната не е възможна. ${STALE}`)).closest('[role="alert"]') as HTMLElement;
    expect(within(alert).getByRole('button', { name: 'Зареди отново' })).toBeEnabled();
    expect(screen.queryByText(/код|409/)).toBeNull();
  });

  it('shows its own sentence for a 409 without a reason', async () => {
    refuse(409, {});
    render(<Harness />);
    pinClass();
    expect(await screen.findByText(`Промяната не е възможна. ${EDIT_CONFLICT}`)).toBeInTheDocument();
    expect(screen.queryByText(/HTTP|409/)).toBeNull();
  });

  it.each(['Закрепи', 'Генерирай отново'])('shows a conflict after „%s“ under that button (design D8.1)', async (button) => {
    refuse(409, { detail: STALE });
    render(<Harness />);
    fireEvent.click(lesson());
    click(button);
    const alert = await screen.findByText(/^Промяната не е възможна\./);
    expect(screen.getByRole('button', { name: button }).compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole('button', { name: 'Закрепи' }).compareDocumentPosition(alert)).toBe(
      button === 'Закрепи' ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING,
    );
  });

  it.each([400, 403, 404, 500])('offers no reload for a %s', async (status) => {
    refuse(status, { detail: 'boom' });
    render(<Harness />);
    pinClass();
    await screen.findByText(/^Промяната не е възможна\./);
    expect(screen.queryByRole('button', { name: 'Зареди отново' })).toBeNull();
  });

  it('offers no reload when the server cannot be reached', async () => {
    vi.spyOn(api, 'POST').mockRejectedValue(new TypeError('Failed to fetch'));
    render(<Harness />);
    pinClass();
    await screen.findByText(/Няма връзка със сървъра/);
    expect(screen.queryByRole('button', { name: 'Зареди отново' })).toBeNull();
  });

  it('reloads after a conflict: nothing held, nothing to undo, the next change sends the new version', async () => {
    const { calls, state } = refuse(409, { detail: STALE }, (path) => path.endsWith('/pins'));
    // The page reads the run again; a colleague has saved version 7 meanwhile.
    const onReload = vi.fn(() => Promise.resolve());
    const view = render(<Harness onReload={onReload} />);
    await saveMove();
    await screen.findByRole('button', { name: 'Отмени последното (Програмни среди)' });
    await hold();
    click('Закрепи');
    const reload = await screen.findByRole('button', { name: 'Зареди отново' });
    fireEvent.click(reload);

    expect(onReload).toHaveBeenCalledTimes(1);
    expect(lesson()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Закрепи' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Отмени последното' })).toBeDisabled();
    await waitFor(() => expect(screen.queryByText(/Промяната не е възможна/)).toBeNull());

    state.active = false;
    view.rerender(<Harness onReload={onReload} current={{ ...run, version: 7 }} />);
    pinClass();
    await screen.findByText(/е закрепено/);
    expect(calls.filter((c) => c.path.endsWith('/pins')).at(-1)?.body.version).toBe(7);
  });

  it('keeps the reload until the timetable could be read, and says when it could not', async () => {
    refuse(409, { detail: STALE });
    const onReload = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new ApiError('boom', 500)).mockResolvedValue();
    render(<Harness onReload={onReload} />);
    pinClass();
    fireEvent.click(await screen.findByRole('button', { name: 'Зареди отново' }));

    expect(await screen.findByText(/^Разписът не може да бъде зареден отново\. Сървърът не успя/)).toBeInTheDocument();
    expect(screen.queryByText(/Промяната не е възможна/)).toBeNull();
    expect(lesson()).toHaveAttribute('aria-pressed', 'false');

    click('Зареди отново');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(onReload).toHaveBeenCalledTimes(2);
  });

  it('offers only the start hours the class may use (R1)', async () => {
    const calls = mockPost();
    render(<Harness />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    // ← from 09:15 goes to 07:15, a second ← stays there: no start before the first one.
    fireEvent.keyDown(lesson(), { key: 'ArrowLeft' });
    fireEvent.keyDown(lesson(), { key: 'ArrowLeft' });
    await waitFor(() => expect(moves(calls, true)).toHaveLength(1));
    expect(moves(calls, true)[0]).toMatchObject({ day: 'MONDAY', startHour: 1 });

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Нов начален час' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['07:15', '09:15', '11:15', '13:30', '15:15', '17:15']);
  });

  it('drops a class on the start of the period that holds the hour', async () => {
    const calls = mockPost();
    render(<Harness />);
    const data = { setData: vi.fn(), getData: () => 'lab' };
    fireEvent.dragStart(lesson(), { dataTransfer: data });
    // 14:15 is the second hour of a period: a 2-hour class starts at 13:30 there.
    fireEvent.drop(document.querySelector('td[data-day="TUESDAY"][data-hour="8"]') as HTMLElement, { dataTransfer: data });
    await waitFor(() => expect(moves(calls, true)).toHaveLength(1));
    expect(moves(calls, true)[0]).toMatchObject({ day: 'TUESDAY', startHour: 7 });
  });

  it('shows the reason of the server when it refuses a place, and marks the cell', async () => {
    const reason = 'Занятието не може да започне в четвъртък 14:15: не е допустим начален час за занятие от 2 учебни часа (R1)';
    vi.spyOn(api, 'POST').mockImplementation((() =>
      Promise.resolve({ data: undefined, error: { detail: reason }, response: new Response(null, { status: 400 }) })) as never);
    render(<Harness />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowDown' });
    expect(await screen.findByText(`Това място не е допустимо: ${reason}`)).toBeInTheDocument();
    expect(screen.queryByText(/код 400/)).toBeNull();
    expect(document.querySelector('td.target-refused')).toHaveTextContent('✕ Недопустимо място');
    expect(screen.getByRole('button', { name: 'Запази преместването' })).toBeDisabled();
  });

  it('marks the place only on the sheet that holds the class, not on sheets of other groups', async () => {
    mockPost();
    render(<Harness others />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowDown' });
    await waitFor(() => expect(document.querySelector('td.target-good')).not.toBeNull());
    const own = screen.getByRole('region', { name: /Разпис Софтуерни и интернет технологии/ });
    const other = screen.getByRole('region', { name: /Разпис Компютърни системи и технологии/ });
    expect(within(own).getByText('✓ Допустимо')).toBeInTheDocument();
    expect(other.querySelector('td[class*="target-"]')).toBeNull();
    expect(within(other).queryByText('✓ Допустимо')).toBeNull();
  });

  it('does not keep the cell checking when the preview fails', async () => {
    vi.spyOn(api, 'POST').mockImplementation((() =>
      Promise.resolve({ data: undefined, error: {}, response: new Response(null, { status: 500 }) })) as never);
    render(<Harness />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowDown' });
    await waitFor(() => expect(document.querySelector('td.target-failed')).toHaveTextContent('? Проверката не успя'));
    expect(document.querySelector('td.target-checking')).toBeNull();
    expect(screen.getByText(/Промяната не е възможна/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Запази преместването' })).toBeDisabled();
  });

  it('shows a spinner on the button whose action runs, and puts the save last', async () => {
    let answer: (v: unknown) => void = () => undefined;
    vi.spyOn(api, 'POST').mockImplementation((() => new Promise((resolve) => (answer = resolve))) as never);
    render(<Harness />);
    fireEvent.click(lesson());
    const row = screen.getByRole('button', { name: 'Запази преместването' }).parentElement as HTMLElement;
    const names = within(row).getAllByRole('button').map((b) => b.textContent);
    expect(names.at(-1)).toBe('Запази преместването');

    fireEvent.click(screen.getByRole('button', { name: 'Закрепи' }));
    const pin = screen.getByRole('button', { name: /Закрепи/ });
    expect(within(pin).getByRole('progressbar', { name: 'Изпълнява се' })).toBeInTheDocument();
    expect(pin).toBeDisabled();
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    answer({ data: { ...run, version: 4 }, error: undefined, response: new Response() });
    await screen.findByText(/е закрепено/);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('clears the message of a done action once the class moves again', async () => {
    mockPost();
    render(<Harness />);
    fireEvent.click(lesson());
    fireEvent.click(screen.getByRole('button', { name: 'Закрепи' }));
    await screen.findByText(/е закрепено/);
    fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
    await screen.findByLabelText('Правила при преместването');
    expect(screen.queryByText(/е закрепено/)).toBeNull();
  });

  it('shows the result of a pin while a place is held, though the pin starts a new preview (D8.1)', async () => {
    const calls = mockPost();
    render(<Harness />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
    await screen.findByLabelText('Правила при преместването');
    fireEvent.click(screen.getByRole('button', { name: 'Закрепи' }));
    await screen.findByText(/е закрепено/);
    // The new version asks the preview again; its answer keeps the message.
    await waitFor(() => expect(moves(calls, true).at(-1)?.version).toBe(4));
    await screen.findByLabelText('Правила при преместването');
    expect(screen.getByText(/е закрепено/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Освободи' }));
    await screen.findByText(/вече не е закрепено/);
    await waitFor(() => expect(moves(calls, true).at(-1)?.version).toBe(5));
    await screen.findByLabelText('Правила при преместването');
    expect(screen.getByText(/вече не е закрепено/)).toBeInTheDocument();
  });

  describe('when another timetable is chosen before the answer (#691)', () => {
    const other = { ...run, id: '44444444-4444-4444-4444-444444444444', version: 20 } as TimetableStatus;
    type Held = { action: string; id?: string; body: Body; succeed: (version: number) => Promise<void>; refuse: (status: number) => Promise<void> };

    /** Answers previews at once and holds every other call until the test releases it. */
    function holdAnswers() {
      const held: Held[] = [];
      const previews: { id?: string; body: Body }[] = [];
      vi.spyOn(api, 'POST').mockImplementation(((path: string, init: { params?: { path: { timetableId: string } }; body: Body }) => {
        const id = init.params?.path.timetableId;
        if (init.body.preview) {
          previews.push({ id, body: init.body });
          return Promise.resolve({ data: result(), error: undefined, response: new Response() });
        }
        return new Promise((resolve) => {
          // Everything that follows from the answer has happened when act() ends.
          const release = (answer: unknown) => act(async () => {
            resolve(answer);
            await Promise.resolve();
          });
          held.push({
            action: path.split('/').at(-1) ?? '',
            id,
            body: init.body,
            succeed: (version) =>
              release({ data: path.endsWith('/moves') ? result({ saved: true, version }) : { ...run, id, version }, error: undefined, response: new Response() }),
            refuse: (status) => release({ data: undefined, error: { detail: STALE }, response: new Response(null, { status }) }),
          });
        });
      }) as never);
      return { held, previews };
    }

    /** Renders A; `show` chooses another timetable, whose class is not pinned. */
    function open(sheets?: Sheet[]) {
      const answers = holdAnswers();
      const onSaved = vi.fn();
      const view = render(<Harness onSaved={onSaved} sheets={sheets} />);
      return { ...answers, onSaved, show: (current: TimetableStatus) => view.rerender(<Harness onSaved={onSaved} current={current} />) };
    }

    /** Only a pinned class can be unpinned. */
    const sheetsFor = (name: string) => (name === 'unpin' ? [pinnedSheet] : SHEETS);

    const last = (held: Held[]) => held.at(-1) as Held;
    const pressed = () => lesson().getAttribute('aria-pressed');
    const nothingToUndo = () => expect(screen.getByRole('button', { name: 'Отмени последното' })).toBeDisabled();
    const spinners = () => screen.queryAllByRole('progressbar', { name: 'Изпълнява се' });

    /** Starts the action in A and leaves its answer open; returns the version A has by then. */
    const actions: Record<string, (held: Held[]) => Promise<number>> = {
      save: async () => {
        await saveMove();
        return 3;
      },
      undo: async (held) => {
        await saveMove();
        await last(held).succeed(4);
        click('Отмени последното (Програмни среди)');
        return 4;
      },
      pin: () => {
        pinClass();
        return Promise.resolve(3);
      },
      unpin: () => {
        unpinClass();
        return Promise.resolve(3);
      },
    };
    const names = Object.keys(actions);

    it.each(names)('a late successful %s leaves the editor of the new one alone and reads the list again', async (name) => {
      const { held, onSaved, show } = open(sheetsFor(name));
      const version = await actions[name](held);
      const late = last(held);
      expect(late).toMatchObject({ id: run.id, body: { version } });
      onSaved.mockClear();
      show(other);
      await late.succeed(version + 1);

      expect(onSaved).toHaveBeenCalledTimes(1);
      nothingToUndo();
      expect(screen.queryByRole('alert')).toBeNull();
      pinClass();
      expect(last(held)).toMatchObject({ action: 'pins', id: other.id, body: { version: 20 } });
    });

    it.each([...names.map((name) => [name, 409] as const), ...names.map((name) => [name, 500] as const)])(
      'a late refused %s (%i) shows no error and no reload',
      async (name, status) => {
        const { held, onSaved, show } = open(sheetsFor(name));
        await actions[name](held);
        const late = last(held);
        onSaved.mockClear();
        show(other);
        // Held, so an error beside the class would be seen too.
        fireEvent.click(lesson());
        await late.refuse(status);

        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Зареди отново' })).toBeNull();
        expect(onSaved).not.toHaveBeenCalled();
        expect(pressed()).toBe('true');
        click('Закрепи');
        expect(last(held)).toMatchObject({ id: other.id, body: { version: 20 } });
      },
    );

    it.each(['save', 'undo'])('a class held in the new one and its place stay after a late %s', async (name) => {
      const { held, previews, show } = open();
      const version = await actions[name](held);
      const late = last(held);
      show(other);
      await hold();
      const asked = previews.length;
      await late.succeed(version + 1);

      expect(pressed()).toBe('true');
      expect(document.querySelector('td.target-good')).toHaveTextContent('✓ Допустимо');
      expect(previews).toHaveLength(asked);
      click('Запази преместването');
      expect(last(held)).toMatchObject({ id: other.id, body: { day: 'MONDAY', startHour: 5, version: 20 } });
    });

    it('a move saved in the new one can still be undone after a late undo', async () => {
      const { held, show } = open();
      await actions.undo(held);
      const late = last(held);
      show(other);
      await saveMove();
      await last(held).succeed(21);
      await late.succeed(5);

      expect(screen.getByText(/Преместването на „Програмни среди“ е запазено/)).toBeInTheDocument();
      click('Отмени последното (Програмни среди)');
      expect(last(held)).toMatchObject({ id: other.id, body: { lessonId: 'lab', day: 'MONDAY', startHour: 3, version: 21 } });
    });

    it('a running action belongs to its timetable, and its end does not end one of the new one', async () => {
      const { held, show } = open();
      await actions.save(held);
      const late = last(held);
      expect(spinners()).toHaveLength(1);
      show(other);
      expect(spinners()).toHaveLength(0);
      expect(screen.getByRole('button', { name: 'Генерирай отново' })).toBeEnabled();

      pinClass();
      const pin = () => screen.getByRole('button', { name: /Закрепи/ });
      const pinRuns = () => {
        expect(within(pin()).getByRole('progressbar', { name: 'Изпълнява се' })).toBeInTheDocument();
        expect(pin()).toBeDisabled();
      };
      pinRuns();
      await late.succeed(4);
      pinRuns();
      await last(held).succeed(21);
      expect(spinners()).toHaveLength(0);
      expect(screen.getByRole('button', { name: 'Освободи' })).toBeEnabled();
      expect(screen.getByText(/е закрепено/)).toBeInTheDocument();
    });

    it('a late refused solve again shows nothing in the new one', async () => {
      const { held, show } = open();
      click('Генерирай отново');
      show(other);
      expect(spinners()).toHaveLength(0);
      await last(held).refuse(409);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('a running reload does not block the new one, and its end does not end an action there', async () => {
      const { held } = holdAnswers();
      let loaded: () => void = () => undefined;
      const onReload = () => new Promise<void>((resolve) => (loaded = resolve));
      const view = render(<Harness onReload={onReload} />);
      pinClass();
      await last(held).refuse(409);
      click('Зареди отново');
      view.rerender(<Harness onReload={onReload} current={other} />);
      expect(screen.getByRole('button', { name: 'Генерирай отново' })).toBeEnabled();
      pinClass();
      await act(async () => {
        loaded();
        await Promise.resolve();
      });
      expect(spinners()).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Генерирай отново' })).toBeDisabled();
    });

    it('back on the first one before the answer, the save counts as usual', async () => {
      const { held, onSaved, show } = open();
      await actions.save(held);
      const late = last(held);
      show(other);
      show(run);
      // Still running, so no second change can be sent with the old version.
      expect(screen.getByRole('button', { name: 'Генерирай отново' })).toBeDisabled();
      await late.succeed(4);

      expect(onSaved).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Преместването на „Програмни среди“ е запазено/)).toBeInTheDocument();
      click('Отмени последното (Програмни среди)');
      expect(last(held)).toMatchObject({ id: run.id, body: { lessonId: 'lab', day: 'MONDAY', startHour: 3, version: 4 } });
    });
  });

  describe('starts afresh for another timetable, version or place (#518)', () => {
    const other = { ...run, id: '55555555-5555-5555-5555-555555555555', version: 20 } as TimetableStatus;
    const saveButton = () => screen.getByRole('button', { name: 'Запази преместването' });
    const nudge = (key: string) => fireEvent.keyDown(lesson(), { key });

    /** Saves are answered at once; each preview waits until the test answers it. */
    function holdPreviews() {
      const calls = mockPost();
      const direct = vi.mocked(api.POST).getMockImplementation() as unknown as (path: string, init: { body: Body }) => unknown;
      const previews: { body: Body; finish: (score: string) => Promise<void> }[] = [];
      vi.mocked(api.POST).mockImplementation(((path: string, init: { body: Body }) => {
        if (!init.body.preview) return direct(path, init);
        return new Promise((resolve) =>
          previews.push({
            body: init.body,
            finish: (score) =>
              act(async () => {
                resolve({ data: result({ score }), error: undefined, response: new Response() });
                await Promise.resolve();
              }),
          }),
        );
      }) as never);
      return { calls, previews };
    }

    function expectChecking() {
      expect(screen.getByText('Проверка на правилата…')).toBeInTheDocument();
      expect(screen.queryByLabelText('Правила при преместването')).toBeNull();
      expect(saveButton()).toBeDisabled();
    }

    it('clears the message and the moves to undo when another timetable is chosen', async () => {
      mockPost();
      const view = render(<Harness />);
      await saveMove();
      await screen.findByText(/е запазено/);
      expect(screen.getByRole('button', { name: 'Отмени последното (Програмни среди)' })).toBeEnabled();

      view.rerender(<Harness current={other} />);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByRole('button', { name: 'Отмени последното' })).toBeDisabled();
    });

    it('ends the holding and forgets the place when another timetable is chosen', async () => {
      const calls = mockPost();
      const view = render(<Harness />);
      await hold();
      const asked = moves(calls, true).length;

      view.rerender(<Harness current={other} />);
      expect(lesson()).toHaveAttribute('aria-pressed', 'false');
      expect(screen.queryByRole('button', { name: 'Запази преместването' })).toBeNull();
      expect(document.querySelector('td[class*="target-"]')).toBeNull();

      // Held again, the class is at its own place: nothing to check and nothing to save.
      fireEvent.click(lesson());
      expect(screen.getByLabelText('Нов начален час')).toHaveTextContent('09:15');
      expect(screen.queryByText('Проверка на правилата…')).toBeNull();
      expect(saveButton()).toBeDisabled();
      expect(moves(calls, true)).toHaveLength(asked);
    });

    it('sends the version of the last answer, and a newer one once the list of timetables brings it', async () => {
      const calls = mockPost();
      const view = render(<Harness />);
      await saveMove();
      await screen.findByText(/е запазено/);
      await saveMove();
      await waitFor(() => expect(moves(calls, false)).toHaveLength(2));
      expect(moves(calls, false).map((m) => m.version)).toEqual([3, 4]);
      await screen.findByText(/е запазено/);

      view.rerender(<Harness current={{ ...run, version: 9 }} />);
      await saveMove();
      await waitFor(() => expect(moves(calls, false)).toHaveLength(3));
      expect(moves(calls, true).at(-1)?.version).toBe(9);
      expect(moves(calls, false).at(-1)?.version).toBe(9);
    });

    it('checks the held place again when the list of timetables brings a newer version', async () => {
      const { previews } = holdPreviews();
      const view = render(<Harness />);
      nudge('Enter');
      nudge('ArrowDown');
      await waitFor(() => expect(previews).toHaveLength(1));
      await previews[0].finish('0hard/-1soft');
      expect(saveButton()).toBeEnabled();

      view.rerender(<Harness current={{ ...run, version: 9 }} />);
      expectChecking();
      await waitFor(() => expect(previews).toHaveLength(2));
      expect(previews[1].body).toMatchObject({ day: 'TUESDAY', version: 9 });
    });

    it('never shows the result of the former place when a second one is chosen before the answer', async () => {
      const { previews } = holdPreviews();
      render(<Harness />);
      nudge('Enter');
      nudge('ArrowDown');
      expectChecking();
      await waitFor(() => expect(previews).toHaveLength(1));
      nudge('ArrowDown');
      await previews[0].finish('0hard/-1soft');
      expectChecking();

      await waitFor(() => expect(previews).toHaveLength(2));
      expect(previews.map((p) => p.body.day)).toEqual(['TUESDAY', 'WEDNESDAY']);
      expectChecking();
      await previews[1].finish('0hard/-2soft');
      expect(screen.getByText(/→ 0hard\/-2soft/)).toBeInTheDocument();
      expect(saveButton()).toBeEnabled();

      // Also after an answer: the next place starts without it.
      nudge('ArrowDown');
      expectChecking();
    });

    it('draws no result of the former place, not even for a moment', async () => {
      const { previews } = holdPreviews();
      const drawn: { startHour?: number; score?: string }[] = [];
      const { result: hook } = renderHook(() => {
        const editor = useLessonEditor({ run, grid: DEFAULT_GRID, sheets: SHEETS, enabled: true, onSaved: () => undefined, onReload: () => Promise.resolve(), onSolving: () => undefined });
        useLayoutEffect(() => {
          drawn.push({ startHour: editor.target?.startHour, score: editor.preview?.score });
        });
        return editor;
      });
      const held = sheet.entries[0];
      act(() => hook.current.editing?.onSelect(held));
      act(() => hook.current.moveTo(held, 'TUESDAY', 5));
      await waitFor(() => expect(previews).toHaveLength(1));
      await previews[0].finish('0hard/-1soft');
      expect(drawn.at(-1)).toEqual({ startHour: 5, score: '0hard/-1soft' });

      act(() => hook.current.moveTo(held, 'TUESDAY', 7));
      expect(drawn.filter((d) => d.startHour === 7)).toEqual([{ startHour: 7, score: undefined }]);
    });

    describe('when a late answer comes after the drawing, but before the effects', () => {
      type Answer = { data?: unknown; error?: unknown; response: Response };
      const held = sheet.entries[0];
      const moved = (over: Partial<MoveResult>): Answer => ({ data: result(over), response: new Response() });

      afterEach(() => vi.unstubAllGlobals());

      /**
       * The editor without act, which would run the effects at once and close the gap these tests are about.
       * `late` runs once, after the drawing that `when` waits for and before its effects.
       */
      function openUnflushed(when: (editor: ReturnType<typeof useLessonEditor>, shown: TimetableStatus) => boolean) {
        const calls: { body: Body; succeed: (answer: Answer) => void; fail: (e: unknown) => void }[] = [];
        vi.spyOn(api, 'POST').mockImplementation(((_path: string, init: { body: Body }) =>
          new Promise((succeed, fail) => calls.push({ body: init.body, succeed, fail }))) as never);
        const gap: { late?: () => void } = {};
        const { result: hook } = renderHook(() => {
          const [shown, show] = useState(run);
          const editor = useLessonEditor({ run: shown, grid: DEFAULT_GRID, sheets: SHEETS, enabled: true, onSaved: () => undefined, onReload: () => Promise.resolve(), onSolving: () => undefined });
          useLayoutEffect(() => {
            if (!when(editor, shown)) return;
            gap.late?.();
            gap.late = undefined;
          });
          return { ...editor, show };
        });
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
        const holdOver = async (day: string, startHour: number) => {
          hook.current.editing?.onSelect(held);
          await waitFor(() => expect(hook.current.selected).toBeDefined());
          const before = calls.length;
          hook.current.moveTo(held, day, startHour);
          await waitFor(() => expect(calls).toHaveLength(before + 1));
          return calls[before];
        };
        return { calls, gap, hook, holdOver };
      }

      it('shows no failed preview of the former place', async () => {
        const { calls, gap, hook, holdOver } = openUnflushed((editor) => editor.target?.startHour === 7);
        const former = await holdOver('TUESDAY', 5);
        gap.late = () => former.fail(new TypeError('Failed to fetch'));
        await holdOver('TUESDAY', 7);
        expect(gap.late).toBeUndefined();
        expect(hook.current).toMatchObject({ checking: true, error: undefined });

        calls[1].succeed(moved({ score: '0hard/-1soft' }));
        await waitFor(() => expect(hook.current.preview?.score).toBe('0hard/-1soft'));
        expect(hook.current.error).toBeUndefined();
      });

      it('takes no version, undo or message from a save of the former timetable', async () => {
        const { gap, hook, holdOver, calls } = openUnflushed((_, shown) => shown.id === other.id);
        (await holdOver('TUESDAY', 5)).succeed(moved({}));
        await waitFor(() => expect(hook.current.preview).toBeDefined());
        void hook.current.save();
        const saving = calls[1];
        gap.late = () => saving.succeed(moved({ saved: true, version: 4 }));
        hook.current.show(other);
        await waitFor(() => expect(gap.late).toBeUndefined());

        const next = await holdOver('TUESDAY', 5);
        expect(next.body).toMatchObject({ version: 20 });
        expect(hook.current).toMatchObject({ history: [], message: undefined });
      });
    });
  });

  describe('changes the room (#867)', () => {
    const other = { ...run, id: '66666666-6666-6666-6666-666666666666', version: 20 } as TimetableStatus;
    const roomSelect = () => screen.getByRole('combobox', { name: 'Нова зала' });
    const saveButton = () => screen.getByRole('button', { name: 'Запази преместването' });
    const enabled = () => waitFor(() => expect(roomSelect()).not.toHaveAttribute('aria-disabled'));
    const openRooms = () => {
      fireEvent.mouseDown(roomSelect());
      return within(screen.getByRole('listbox')).getAllByRole('option');
    };
    const labels = () => openRooms().map((o) => o.textContent);
    const choose = (id: string) => fireEvent.click(openRooms().find((o) => o.textContent?.startsWith(id)) as HTMLElement);
    const take = async () => {
      fireEvent.keyDown(lesson(), { key: 'Enter' });
      await enabled();
    };
    const nudge = (key: string) => fireEvent.keyDown(lesson(), { key });
    const checked = () => screen.findByLabelText('Правила при преместването');

    it('lists the rooms in the order of the server, with their seats and the taken ones marked', async () => {
      mockPost();
      render(<Harness />);
      await take();
      expect(roomSelect()).toHaveTextContent('404 ТВ — 24 места');
      expect(labels()).toEqual(['404 ТВ — 24 места', '410 ТВ — 30 места', '303 ТВ — 26 места, заета']);
    });

    it('keeps the present room in the list when the server does not name it', async () => {
      mockPost();
      mockRooms(() => ({ data: ROOMS.slice(1), response: new Response() }));
      render(<Harness />);
      await take();
      expect(roomSelect()).toHaveTextContent('404 ТВ');
      expect(labels()).toEqual(['404 ТВ', '410 ТВ — 30 места', '303 ТВ — 26 места, заета']);
    });

    it('previews and saves only another room, and undoes it with the old day, hour and room', async () => {
      const calls = mockPost();
      render(<Harness />);
      await take();
      expect(saveButton()).toBeDisabled();
      choose('410 ТВ');
      await checked();
      const place = { lessonId: 'lab', day: 'MONDAY', startHour: 3 };
      expect(moves(calls, true)).toEqual([{ ...place, roomId: '410 ТВ', version: 3, preview: true }]);
      expect(saveButton()).toBeEnabled();

      click('Запази преместването');
      fireEvent.click(await screen.findByRole('button', { name: 'Отмени последното (Програмни среди)' }));
      await screen.findByText(/е отменено/);
      expect(moves(calls, false)).toEqual([
        { ...place, roomId: '410 ТВ', version: 3, preview: false },
        { ...place, roomId: '404 ТВ', version: 4, preview: false },
      ]);
    });

    it('lets a taken room be chosen and shows the rule it breaks', async () => {
      mockPost(conflict);
      render(<Harness />);
      await take();
      choose('303 ТВ');
      expect(within(await checked()).getByText(/се нарушава повече: 0 → 1 пъти/)).toBeInTheDocument();
      expect(roomSelect()).toHaveTextContent('303 ТВ — 26 места, заета');
      expect(saveButton()).toBeEnabled();
    });

    it('has nothing to save when the present room and place are chosen again', async () => {
      const calls = mockPost();
      render(<Harness />);
      await take();
      choose('410 ТВ');
      await checked();
      choose('404 ТВ');
      expect(saveButton()).toBeDisabled();
      expect(screen.queryByLabelText('Правила при преместването')).toBeNull();
      expect(document.querySelector('td[class*="target-"]')).toBeNull();
      expect(moves(calls, true)).toHaveLength(1);
    });

    const steps: [string, () => void, { day: string; startHour: number }][] = [
      ['the arrow keys', () => nudge('ArrowDown'), { day: 'TUESDAY', startHour: 3 }],
      [
        'the select of the hour',
        () => {
          fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Нов начален час' }));
          fireEvent.click(screen.getByRole('option', { name: '11:15' }));
        },
        { day: 'MONDAY', startHour: 5 },
      ],
      [
        'the select of the day',
        () => {
          fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Нов ден' }));
          fireEvent.click(screen.getByRole('option', { name: 'вторник' }));
        },
        { day: 'TUESDAY', startHour: 3 },
      ],
      [
        'dragging',
        () => {
          const dataTransfer = { setData: vi.fn(), getData: () => 'lab' };
          fireEvent.dragStart(lesson(), { dataTransfer });
          fireEvent.drop(document.querySelector('td[data-day="TUESDAY"][data-hour="7"]') as HTMLElement, { dataTransfer });
        },
        { day: 'TUESDAY', startHour: 7 },
      ],
    ];
    it.each(steps)('keeps the chosen room and reads the rooms again after %s', async (_, step, to) => {
      const calls = mockPost();
      const asked = mockRooms(({ params: { query } }) => ({
        data: query.day === 'MONDAY' && query.startHour === 3 ? ROOMS : [ROOMS[0], ROOMS[2], { ...ROOMS[1], free: false }],
        response: new Response(),
      }));
      render(<Harness />);
      await take();
      choose('410 ТВ');
      await checked();
      // Another room is no other place, so the rooms are not read again.
      expect(asked).toEqual([{ id: run.id, lessonId: 'lab', day: 'MONDAY', startHour: 3 }]);

      step();
      expect(roomSelect()).toHaveAttribute('aria-disabled', 'true');
      expect(roomSelect()).toHaveTextContent('410 ТВ');
      await enabled();
      expect(asked.slice(1)).toEqual([{ id: run.id, lessonId: 'lab', ...to }]);
      expect(roomSelect()).toHaveTextContent('410 ТВ — 30 места, заета');
      await checked();
      expect(moves(calls, true).at(-1)).toEqual({ lessonId: 'lab', ...to, roomId: '410 ТВ', version: 3, preview: true });

      click('Запази преместването');
      await screen.findByText(/е запазено/);
      expect(moves(calls, false)).toEqual([{ lessonId: 'lab', ...to, roomId: '410 ТВ', version: 3, preview: false }]);
    });

    it('sends no room when only the hour changes, not even as an empty field', async () => {
      const calls = mockPost();
      render(<Harness />);
      await take();
      nudge('ArrowRight');
      await checked();
      click('Запази преместването');
      await screen.findByText(/е запазено/);
      expect([...moves(calls, true), ...moves(calls, false)].map((m) => 'roomId' in m)).toEqual([false, false]);
    });

    it('says that the rooms cannot be read, and still moves by day and hour', async () => {
      const calls = mockPost();
      mockRooms(() => ({ error: {}, response: new Response(null, { status: 500 }) }));
      render(<Harness />);
      await take();
      expect(screen.getByText(/^Залите за това занятие не могат да бъдат заредени;.*Сървърът не успя/)).toBeInTheDocument();
      expect(labels()).toEqual(['404 ТВ']);
      fireEvent.click(screen.getByRole('option', { name: '404 ТВ' }));

      nudge('ArrowRight');
      await checked();
      expect(moves(calls, true)).toEqual([{ lessonId: 'lab', day: 'MONDAY', startHour: 5, version: 3, preview: true }]);
      expect(saveButton()).toBeEnabled();
    });

    describe('while the rooms are read', () => {
      type Held = { id: string; startHour: number; lessonId: string; finish: (ids: string[]) => Promise<void> };

      /** Holds every question for the rooms until the test answers it. */
      function holdRooms() {
        const held: Held[] = [];
        vi.spyOn(api, 'GET').mockImplementation(((_path: string, init: RoomsInit) =>
          new Promise((resolve) =>
            held.push({
              id: init.params.path.timetableId,
              ...init.params.query,
              finish: (ids) =>
                act(async () => {
                  resolve({ data: ids.map((id) => ({ ...ROOMS[0], id })), response: new Response() });
                  await Promise.resolve();
                }),
            }),
          )) as never);
        return held;
      }

      /** A second class, in the hour after the first. */
      const second = { ...sheet.entries[0], lessonId: 'second', subject: 'Бази от данни', subjectShort: 'БД', startHour: 5 };
      const twoClasses = [
        {
          ...sheet,
          entries: [sheet.entries[0], second],
          days: [
            { ...sheet.days[0], rows: [{ subgroup: 'а', cells: [...empty(1).slice(0, 2), { startHour: 3, colSpan: 2, rowSpan: 1, entries: [0], shaded: false }, { startHour: 5, colSpan: 2, rowSpan: 1, entries: [1], shaded: false }, ...empty(7)] }] },
            sheet.days[1],
          ],
        },
      ];

      it('disables the select and shows the present room', async () => {
        mockPost();
        const held = holdRooms();
        render(<Harness />);
        nudge('Enter');
        expect(roomSelect()).toHaveAttribute('aria-disabled', 'true');
        expect(roomSelect()).toHaveTextContent('404 ТВ');
        await waitFor(() => expect(held).toHaveLength(1));
        expect(roomSelect()).toHaveAttribute('aria-disabled', 'true');
        await held[0].finish(['404 ТВ', '410 ТВ']);
        expect(roomSelect()).not.toHaveAttribute('aria-disabled');
      });

      it.each<[string, (rerender: (ui: ReactElement) => void) => void, Partial<Held>]>([
        ['place', () => nudge('ArrowRight'), { startHour: 5 }],
        ['class', () => fireEvent.click(screen.getByRole('button', { name: /Бази от данни/ })), { lessonId: 'second' }],
        ['version', (rerender) => rerender(<Harness sheets={twoClasses} current={{ ...run, version: 9 }} />), { lessonId: 'lab' }],
        [
          'timetable',
          (rerender) => {
            rerender(<Harness sheets={twoClasses} current={other} />);
            nudge('Enter');
          },
          { id: other.id },
        ],
      ])('never shows a late answer for another %s', async (_, change, next) => {
        mockPost();
        const held = holdRooms();
        const view = render(<Harness sheets={twoClasses} />);
        nudge('Enter');
        await waitFor(() => expect(held).toHaveLength(1));
        change(view.rerender);
        await held[0].finish(['late']);
        expect(roomSelect()).toHaveAttribute('aria-disabled', 'true');

        await waitFor(() => expect(held).toHaveLength(2));
        expect(held[1]).toMatchObject(next);
        await held[1].finish(['404 ТВ', '410 ТВ']);
        expect(labels()).toEqual(['404 ТВ — 24 места', '410 ТВ — 24 места']);
      });

      it('never shows a late answer that comes after the drawing, but before the effects (#518)', async () => {
        const answers: ((v: unknown) => void)[] = [];
        vi.spyOn(api, 'GET').mockImplementation((() => new Promise((resolve) => answers.push(resolve))) as never);
        const gap: { late?: () => void } = {};
        const drawn: { startHour?: number; rooms?: string[] }[] = [];
        const { result: hook } = renderHook(() => {
          const editor = useLessonEditor({ run, grid: DEFAULT_GRID, sheets: SHEETS, enabled: true, onSaved: () => undefined, onReload: () => Promise.resolve(), onSolving: () => undefined });
          useLayoutEffect(() => {
            drawn.push({ startHour: editor.target?.startHour, rooms: editor.rooms?.map((r) => r.id) });
            if (editor.target?.startHour !== 7) return;
            gap.late?.();
            gap.late = undefined;
          });
          return editor;
        });
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
        try {
          mockPost();
          const entry = sheet.entries[0];
          const answer = (id: string) => ({ data: [{ ...ROOMS[0], id }], response: new Response() });
          hook.current.editing?.onSelect(entry);
          await waitFor(() => expect(answers).toHaveLength(1));
          gap.late = () => answers[0](answer('late'));
          hook.current.moveTo(entry, 'TUESDAY', 7);
          await waitFor(() => expect(answers).toHaveLength(2));
          expect(gap.late).toBeUndefined();
          answers[1](answer('410 ТВ'));
          await waitFor(() => expect(hook.current.rooms?.map((r) => r.id)).toEqual(['410 ТВ']));
          expect(drawn.some((d) => d.rooms?.includes('late'))).toBe(false);
        } finally {
          vi.unstubAllGlobals();
        }
      });
    });
  });

  it('keeps ten editable sheets of a full week within the speed target (Q005)', () => {
    mockPost();
    const days = DEFAULT_GRID.days.map((d) => d.day);
    // Every hour of every day holds a class, and each is pinned (#558): the densest sheet the grid can show.
    const full = (n: number): Sheet => ({
      ...sheet,
      key: `k${n}`,
      group: String(n),
      entries: days.flatMap((day) =>
        Array.from({ length: 13 }, (_, h) => ({ ...sheet.entries[0], lessonId: `${n}-${day}-${h}`, day, startHour: h + 1, hours: 1, pinned: true })),
      ),
      days: days.map((day, d) => ({
        day,
        label: day,
        rows: [{ subgroup: 'а', cells: Array.from({ length: 13 }, (_, h) => ({ startHour: h + 1, colSpan: 1, rowSpan: 1, entries: [d * 13 + h], shaded: false })) }],
      })),
    });
    const sheets = Array.from({ length: 10 }, (_, n) => full(n));
    function Many() {
      const editor = useLessonEditor({ run, grid: DEFAULT_GRID, sheets, enabled: true, onSaved: () => undefined, onReload: () => Promise.resolve(), onSolving: () => undefined });
      return (
        <>
          <MovePanel editor={editor} grid={DEFAULT_GRID} />
          {sheets.map((s) => (
            <SheetView key={s.key} sheet={s} grid={DEFAULT_GRID} editing={editor.editing} />
          ))}
        </>
      );
    }
    const start = performance.now();
    render(<Many />);
    const rendered = performance.now() - start;
    const first = screen.getAllByRole('button', { name: /Програмни среди/ })[0];
    const before = performance.now();
    fireEvent.keyDown(first, { key: 'Enter' });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const selected = performance.now() - before;
    expect(screen.getAllByRole('button', { name: /Програмни среди/ })).toHaveLength(650);
    expect(rendered).toBeLessThan(2000);
    expect(selected).toBeLessThan(2000);
  });
});
