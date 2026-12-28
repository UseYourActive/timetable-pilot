import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type Sheet, type TimetableStatus } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { EDIT_CONFLICT, MovePanel, useLessonEditor, type MoveResult } from './LessonEditor';
import { SheetView } from './SheetView';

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

function Harness({
  onSaved = () => undefined,
  onSolving = () => undefined,
  others = false,
}: { onSaved?: () => void; onSolving?: (r: TimetableStatus) => void; others?: boolean }) {
  const editor = useLessonEditor({ run, grid: DEFAULT_GRID, enabled: true, onSaved, onSolving });
  return (
    <>
      <MovePanel editor={editor} grid={DEFAULT_GRID} />
      <SheetView sheet={sheet} grid={DEFAULT_GRID} editing={editor.editing} />
      {others && <SheetView sheet={otherSheet} grid={DEFAULT_GRID} editing={editor.editing} />}
    </>
  );
}

const lesson = () => screen.getByRole('button', { name: /Програмни среди/ });
const moves = (calls: { path: string; body: Body }[], preview: boolean) =>
  calls.filter((c) => c.path.endsWith('/moves') && Boolean(c.body.preview) === preview).map((c) => c.body);

afterEach(() => vi.restoreAllMocks());

describe('LessonEditor', () => {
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

  it.each(['Закрепи', 'Генерирай отново'])('explains a conflict after „%s“ without a code (design D8.2)', async (button) => {
    vi.spyOn(api, 'POST').mockImplementation((() =>
      Promise.resolve({
        data: undefined,
        error: { detail: 'Разписът е променен от друг потребител (версия 0, текуща 1); заредете го отново' },
        response: new Response(null, { status: 409 }),
      })) as never);
    render(<Harness />);
    fireEvent.click(lesson());
    fireEvent.click(screen.getByRole('button', { name: button }));
    const alert = await screen.findByText(/^Промяната не е възможна\./);
    expect(alert).toHaveTextContent(
      button === 'Закрепи' ? EDIT_CONFLICT : 'Разписът още не е завършен успешно. Изчакайте края на генерирането и опитайте отново.',
    );
    expect(alert).not.toHaveTextContent(/409|версия/);
    // Under the button that caused it (design D8.1).
    expect(screen.getByRole('button', { name: button }).compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const classButton = screen.getByRole('button', { name: 'Закрепи' });
    expect(classButton.compareDocumentPosition(alert)).toBe(
      button === 'Закрепи' ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING,
    );
  });

  it('says that somebody else changed the timetable when the preview of a move meets a conflict', async () => {
    vi.spyOn(api, 'POST').mockImplementation((() =>
      Promise.resolve({ data: undefined, error: { detail: 'Някой друг промени разписа.' }, response: new Response(null, { status: 409 }) })) as never);
    render(<Harness />);
    fireEvent.keyDown(lesson(), { key: 'Enter' });
    fireEvent.keyDown(lesson(), { key: 'ArrowRight' });
    expect(await screen.findByText(`Промяната не е възможна. ${EDIT_CONFLICT}`)).toBeInTheDocument();
    expect(screen.queryByText(/код|409/)).toBeNull();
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
    expect(within(screen.getByRole('button', { name: 'Освободи' })).queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('button', { name: 'Освободи' })).toBeDisabled();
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

  it('keeps ten editable sheets of a full week within the speed target (Q005)', () => {
    mockPost();
    const days = DEFAULT_GRID.days.map((d) => d.day);
    // Every hour of every day holds a class: the densest sheet the grid can show.
    const full = (n: number): Sheet => ({
      ...sheet,
      key: `k${n}`,
      group: String(n),
      entries: days.flatMap((day) =>
        Array.from({ length: 13 }, (_, h) => ({ ...sheet.entries[0], lessonId: `${n}-${day}-${h}`, day, startHour: h + 1, hours: 1 })),
      ),
      days: days.map((day, d) => ({
        day,
        label: day,
        rows: [{ subgroup: 'а', cells: Array.from({ length: 13 }, (_, h) => ({ startHour: h + 1, colSpan: 1, rowSpan: 1, entries: [d * 13 + h], shaded: false })) }],
      })),
    });
    const sheets = Array.from({ length: 10 }, (_, n) => full(n));
    function Many() {
      const editor = useLessonEditor({ run, grid: DEFAULT_GRID, enabled: true, onSaved: () => undefined, onSolving: () => undefined });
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
