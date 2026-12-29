import { ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, exportQuery, type FilterOptions, type Sheet, type TimetableStatus } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { theme } from '../theme';
import { TimetablesPage } from './TimetablesPage';

const RUN = '11111111-1111-1111-1111-111111111111';

const run = {
  id: RUN,
  datasetId: '22222222-2222-2222-2222-222222222222',
  status: 'SOLVED',
  score: '0hard/0soft',
  feasible: true,
  lessons: 1,
  createdAt: '2026-12-01T10:00:00Z',
  publication: 'PUBLISHED',
} as TimetableStatus;

const sheet = {
  key: 'sit-2-1',
  academicYear: '2026/2027',
  semester: 'ЗИМЕН',
  course: 2,
  courseRoman: 'II',
  stream: '1',
  specialty: 'Софтуерни и интернет технологии',
  specialtyShort: 'СИТ',
  group: '1',
  language: 'BULGARIAN',
  subgroups: ['а'],
  entries: [],
  days: [],
  electives: [],
  notes: [],
} as unknown as Sheet;

const all: FilterOptions = {
  teachers: [{ id: 't1', name: 'доц. Иванов' }],
  specialties: ['Софтуерни и интернет технологии'],
  courses: [1, 2],
  groups: ['1', '2'],
  studyForms: ['FULL_TIME', 'PART_TIME', 'EVENING'],
  academicYears: ['2026/2027'],
  departments: ['Софтуерни и интернет технологии', 'Математика'],
  faculties: ['Факултет по изчислителна техника и автоматизация', 'Корабостроителен факултет'],
  rooms: [
    { id: '408 ТВ', type: 'COMPUTER_LAB', capacity: 30 },
    { id: '608 Е', type: 'LECTURE_HALL', capacity: 150 },
  ],
};

type Query = Record<string, unknown>;
interface Calls {
  sheets: Query[];
  filters: Query[];
  exports: Query[];
}

/** The classes not held on a date (#889): the card of staff asks for them, the tests of the sheets have none. */
const RECORDS = '/lesson-cancellations';

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}
function failure(status: number) {
  return Promise.resolve({ data: undefined, error: { detail: 'boom' }, response: new Response(null, { status }) }) as never;
}

/** Mocks `api.GET` per path; `filters` and `sheets` decide the answers for a query. */
function mockGet(
  filters: (query: Query) => FilterOptions | 'fail' = () => all,
  sheets: (query: Query) => 'ok' | 'fail' | 'offline' = () => 'ok',
  exported: () => Promise<never> = () => answer('<html>разпис</html>'),
): Calls {
  const calls: Calls = { sheets: [], filters: [], exports: [] };
  vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { query?: Query; path?: Query }; parseAs?: string }) => {
    if (path.endsWith(RECORDS)) return answer([]);
    const query = { ...(init.params.query ?? {}) };
    if (path.endsWith('/export')) {
      calls.exports.push({ path, ...init.params.path, query, parseAs: init.parseAs });
      return exported();
    }
    if (path.endsWith('/filters')) {
      calls.filters.push(query);
      const options = filters(query);
      return options === 'fail' ? failure(500) : answer(options);
    }
    calls.sheets.push(query);
    const outcome = sheets(query);
    if (outcome === 'fail') return failure(500);
    if (outcome === 'offline') return Promise.reject(new TypeError('Failed to fetch')) as never;
    return answer([sheet]);
  }) as never);
  return calls;
}

/** Only the filters that are set, as the client sends them (undefined values are left out). */
const sent = (q: Query) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== ''));
const last = (list: Query[]) => sent(list[list.length - 1] ?? {});

function show() {
  return render(
    <ThemeProvider theme={theme}>
      <TimetablesPage runs={[run]} selectedRun={RUN} onSelectRun={() => undefined} grid={DEFAULT_GRID} />
    </ThemeProvider>,
  );
}

async function open(label: string) {
  fireEvent.mouseDown(await screen.findByLabelText(label));
  return screen.findByRole('listbox');
}

const texts = (list: HTMLElement) => within(list).getAllByRole('option').map((o) => o.textContent);

async function options(label: string) {
  return texts(await open(label));
}

/** Opens a select, waits until it offers `expected` (a later /filters answer may still arrive) and closes it. */
async function expectOptions(label: string, expected: string[]) {
  const list = await open(label);
  await waitFor(() => expect(texts(list)).toEqual(expected));
  fireEvent.keyDown(list, { key: 'Escape' });
}

async function choose(label: string, option: string) {
  fireEvent.mouseDown(await screen.findByLabelText(label));
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}

async function loaded() {
  await screen.findByText(/^1 разпис —/);
}

describe('TimetablesPage names of the timetables (#556)', () => {
  afterEach(() => vi.restoreAllMocks());

  const at = (iso: string) => new Date(iso).toLocaleString('bg-BG');
  const first = { ...run, score: '-9hard/-2056soft', publishedAt: '2026-12-02T10:00:00Z' };
  const second = { ...first, id: 'r2', datasetId: 'd2', createdAt: '2026-12-03T10:00:00Z', publishedAt: '2026-12-04T10:00:00Z' };
  const props = { selectedRun: RUN, onSelectRun: () => undefined, grid: DEFAULT_GRID };

  it('shows a visitor the time of publishing and no score', async () => {
    mockGet();
    render(<TimetablesPage {...props} runs={[first, second]} />);
    const names = await options('Разпис');
    expect(names).toEqual([`Публикуван на ${at(first.publishedAt)}`, `Публикуван на ${at(second.publishedAt)}`]);
    expect(names.join()).not.toMatch(/hard|soft/);
  });

  it('shows staff the data first, then creation time, score and state', async () => {
    mockGet();
    const running = { ...second, id: 'r3', status: 'SOLVING', score: undefined, publication: undefined } as TimetableStatus;
    render(
      <TimetablesPage {...props} canPublish runs={[first, second, running]} datasets={[{ id: run.datasetId, name: 'зимен.json' }]} />,
    );
    expect(await options('Разпис')).toEqual([
      `зимен.json — ${at(first.createdAt)} — -9hard/-2056soft (Публикуван)`,
      // Data that is not in the list leaves no empty name.
      `${at(second.createdAt)} — -9hard/-2056soft (Публикуван)`,
      `${at(running.createdAt)} — генерира се`,
    ]);
  });

  it('keeps the field empty under the loading bar until the names of the data have come (D9.2)', async () => {
    mockGet();
    const page = (datasetsLoaded: boolean) => (
      <TimetablesPage {...props} canPublish runs={[first]} datasetsLoaded={datasetsLoaded}
        datasets={datasetsLoaded ? [{ id: run.datasetId, name: 'зимен.json' }] : []} />
    );
    const { rerender } = render(page(false));
    expect(screen.getByRole('progressbar', { name: 'Разписите се зареждат' })).toBeInTheDocument();
    expect(screen.getByLabelText('Разпис')).not.toHaveTextContent(/hard/);
    expect(screen.queryByText(/Няма генерирани разписи/)).not.toBeInTheDocument();
    rerender(page(true));
    expect(screen.getByLabelText('Разпис')).toHaveTextContent(/^зимен\.json — /);
    await loaded();
  });
});

describe('TimetablesPage filters', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the four new selects filled from /filters, the study form in Bulgarian', async () => {
    mockGet();
    show();
    await loaded();
    await expectOptions('Форма на обучение', ['Всички', 'Редовно', 'Задочно', 'EVENING']);
    expect(await options('Учебна година')).toEqual(['Всички', '2026/2027']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(await options('Катедра')).toEqual(['Всички', 'Софтуерни и интернет технологии', 'Математика']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(await options('Факултет')).toEqual([
      'Всички',
      'Факултет по изчислителна техника и автоматизация',
      'Корабостроителен факултет',
    ]);
  });

  it('sends the study form as its code to /sheets and /filters', async () => {
    const calls = mockGet();
    show();
    await loaded();
    await choose('Форма на обучение', 'Задочно');
    await waitFor(() => expect(last(calls.sheets)).toEqual({ studyForm: 'PART_TIME' }));
    expect(last(calls.filters)).toEqual({ studyForm: 'PART_TIME' });
    // the closing menu keeps the label until its transition ends, so ask for the select itself
    expect(screen.getByRole('combobox', { name: 'Форма на обучение' })).toHaveTextContent('Задочно');
  });

  it('sends a chosen faculty to /sheets and /filters and shows the narrowed values', async () => {
    const calls = mockGet((q) => (q.faculty ? { ...all, departments: ['Математика'] } : all));
    show();
    await loaded();
    await choose('Факултет', 'Корабостроителен факултет');
    await waitFor(() => expect(last(calls.sheets)).toEqual({ faculty: 'Корабостроителен факултет' }));
    expect(last(calls.filters)).toEqual({ faculty: 'Корабостроителен факултет' });
    await expectOptions('Катедра', ['Всички', 'Математика']);
  });

  it('sends two chosen filters together, and "Всички" removes one from both calls', async () => {
    const calls = mockGet();
    show();
    await loaded();
    await choose('Учебна година', '2026/2027');
    await choose('Катедра', 'Математика');
    await waitFor(() => expect(last(calls.sheets)).toEqual({ academicYear: '2026/2027', department: 'Математика' }));
    expect(last(calls.filters)).toEqual({ academicYear: '2026/2027', department: 'Математика' });

    await choose('Учебна година', 'Всички');
    await waitFor(() => expect(last(calls.sheets)).toEqual({ department: 'Математика' }));
    expect(last(calls.filters)).toEqual({ department: 'Математика' });
  });

  it('calls /filters with the same query as /sheets after the free text changes', async () => {
    const calls = mockGet();
    show();
    await loaded();
    await choose('Курс', '2');
    fireEvent.change(screen.getByLabelText('Търсене (предмет, зала, преподавател)'), { target: { value: 'БД' } });
    await waitFor(() => expect(last(calls.sheets)).toEqual({ course: 2, q: 'БД' }));
    expect(last(calls.filters)).toEqual(last(calls.sheets));
  });

  it('keeps a chosen value that the next /filters answer no longer has, and can still clear it', async () => {
    const calls = mockGet((q) => (q.department ? { ...all, departments: [], faculties: [] } : all));
    show();
    await loaded();
    await choose('Катедра', 'Математика');
    await waitFor(() => expect(last(calls.filters)).toEqual({ department: 'Математика' }));
    await expectOptions('Факултет', ['Всички']);
    expect(screen.getByRole('combobox', { name: 'Катедра' })).toHaveTextContent('Математика');
    expect(await options('Катедра')).toEqual(['Всички', 'Математика']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });

    await choose('Катедра', 'Всички');
    await waitFor(() => expect(last(calls.sheets)).toEqual({}));
    expect(last(calls.filters)).toEqual({});
  });

  it('shows a select with only "Всички" for an empty list, without an error', async () => {
    mockGet(() => ({ ...all, academicYears: [] }));
    show();
    await loaded();
    expect(await options('Учебна година')).toEqual(['Всички']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the error alert when /filters fails and keeps the sheets already shown', async () => {
    mockGet((q) => (q.group ? 'fail' : all));
    show();
    await loaded();
    await choose('Група', '2');
    expect(await screen.findByRole('alert')).toHaveTextContent('Филтрите не могат да бъдат обновени.');
    expect(screen.getByText(/^1 разпис —/)).toBeInTheDocument();
  });

  it('sends the chosen filters only with the HTML export request', async () => {
    vi.spyOn(globalThis, 'open').mockReturnValue({ location: { href: '' }, close: vi.fn() } as never);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const calls = mockGet();
    show();
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: /HTML експорт/ }));
    await waitFor(() => expect(calls.exports).toHaveLength(1));
    expect(calls.exports[0]).toEqual({
      path: '/api/timetables/{timetableId}/export',
      timetableId: RUN,
      query: {},
      parseAs: 'text',
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /HTML експорт/ })).toBeEnabled());

    await choose('Форма на обучение', 'Редовно');
    await choose('Учебна година', '2026/2027');
    await choose('Катедра', 'Математика');
    await choose('Факултет', 'Корабостроителен факултет');
    fireEvent.click(screen.getByRole('button', { name: /HTML експорт/ }));
    await waitFor(() => expect(calls.exports).toHaveLength(2));
    expect(calls.exports[1].query).toEqual({
      studyForm: 'FULL_TIME',
      academicYear: '2026/2027',
      department: 'Математика',
      faculty: 'Корабостроителен факултет',
    });
  });

  it('names every filter in the hint line', async () => {
    mockGet();
    show();
    expect(await screen.findByText(/филтрирайте по/)).toHaveTextContent(
      'преподавател, специалност, курс, група, форма на обучение, учебна година, катедра или факултет',
    );
  });
});

describe('TimetablesPage clear button and hint of narrowed filters (#499)', () => {
  afterEach(() => vi.restoreAllMocks());

  const SEARCH = 'Търсене (предмет, зала, преподавател)';
  const SELECTS = ['Специалност', 'Курс', 'Група', 'Форма на обучение', 'Учебна година', 'Катедра', 'Факултет'];
  const clear = () => screen.queryByRole('button', { name: 'Изчисти филтрите' });
  const courses = [1, 2, 3, 4];
  /** Longer than the 300 ms after which the typed text is sent. */
  const afterTyping = () => act(() => new Promise((resolve) => setTimeout(resolve, 400)));

  it('clears the teacher, every select and the text with one click and reads the sheets once', async () => {
    const calls = mockGet();
    show();
    await loaded();
    await choose('Специалност', 'Софтуерни и интернет технологии');
    await choose('Преподавател', 'доц. Иванов');
    fireEvent.change(screen.getByLabelText(SEARCH), { target: { value: 'БД' } });
    await waitFor(() =>
      expect(last(calls.sheets)).toEqual({ specialty: 'Софтуерни и интернет технологии', teacher: 't1', q: 'БД' }),
    );
    const before = { sheets: calls.sheets.length, filters: calls.filters.length };

    fireEvent.click(clear()!);
    expect(clear()).not.toBeInTheDocument();
    await afterTyping();
    expect(calls.sheets.slice(before.sheets).map(sent)).toEqual([{}]);
    expect(calls.filters.slice(before.filters).map(sent)).toEqual([{}]);
    for (const label of SELECTS) {
      // An empty value is the entry "Всички"; the closed field shows only its label.
      expect(screen.getByRole('combobox', { name: label }).parentElement?.querySelector('input')).toHaveValue('');
    }
    expect(screen.getByLabelText('Преподавател')).toHaveValue('');
    expect(screen.getByLabelText(SEARCH)).toHaveValue('');
  });

  it('is shown only while a filter or the text is set', async () => {
    mockGet();
    show();
    await loaded();
    expect(clear()).not.toBeInTheDocument();
    await choose('Курс', '2');
    expect(clear()).toBeInTheDocument();
    await choose('Курс', 'Всички');
    expect(clear()).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(SEARCH), { target: { value: 'БД' } });
    expect(clear()).toBeInTheDocument();
  });

  it('reads nothing again when the text is cleared before it was sent', async () => {
    const calls = mockGet();
    show();
    await loaded();
    const before = calls.sheets.length;
    fireEvent.change(screen.getByLabelText(SEARCH), { target: { value: 'БД' } });
    fireEvent.click(clear()!);
    await afterTyping();
    expect(calls.sheets).toHaveLength(before);
  });

  it('says under a select and under the teacher that other filters narrow them, but not under the chosen one', async () => {
    const teachers = [...all.teachers, { id: 't2', name: 'доц. Петров' }];
    mockGet((q) => (q.specialty ? { ...all, courses: [2] } : { ...all, teachers, courses, specialties: ['А', 'Б'] }));
    show();
    await loaded();
    expect(screen.queryByText(/^Показани са/)).not.toBeInTheDocument();
    await choose('Специалност', 'А');
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Курс' })).toHaveAccessibleDescription(
        'Показани са 1 от 4 — ограничени от другите филтри',
      ),
    );
    expect(screen.getByLabelText('Преподавател')).toHaveAccessibleDescription(
      'Показани са 1 от 2 — ограничени от другите филтри',
    );
    // Not under the specialty, which is chosen, nor under the filters that lost no value.
    expect(screen.getAllByText(/^Показани са/)).toHaveLength(2);
  });

  it('says nothing while the answer for the whole timetable is missing, and the selects work', async () => {
    mockGet((q) => (Object.keys(sent(q)).length ? { ...all, courses: [2] } : 'fail'));
    show();
    await loaded();
    fireEvent.change(screen.getByLabelText(SEARCH), { target: { value: 'БД' } });
    await expectOptions('Курс', ['Всички', '2']);
    expect(screen.queryByText(/^Показани са/)).not.toBeInTheDocument();
  });
});

describe('TimetablesPage teacher, loading and errors', () => {
  afterEach(() => vi.restoreAllMocks());

  const teacherField = () => screen.getByLabelText('Преподавател');

  async function chooseTeacher(name: string) {
    fireEvent.mouseDown(teacherField());
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name }));
  }

  it('keeps a chosen teacher that the next /filters answer no longer has, and can still clear it', async () => {
    const calls = mockGet((q) => (q.teacher ? { ...all, teachers: [] } : all));
    show();
    await loaded();
    await chooseTeacher('доц. Иванов');
    await waitFor(() => expect(last(calls.filters)).toEqual({ teacher: 't1' }));
    expect(last(calls.sheets)).toEqual({ teacher: 't1' });
    expect(teacherField()).toHaveValue('доц. Иванов');

    fireEvent.click(screen.getByTitle('Изчисти'));
    await waitFor(() => expect(last(calls.sheets)).toEqual({}));
    expect(last(calls.filters)).toEqual({});
    expect(teacherField()).toHaveValue('');
  });

  it('still offers a chosen teacher that the next /filters answer no longer has', async () => {
    mockGet((q) => (q.teacher ? { ...all, teachers: [{ id: 't2', name: 'проф. Петров' }] } : all));
    show();
    await loaded();
    await chooseTeacher('доц. Иванов');
    fireEvent.mouseDown(teacherField());
    const list = await screen.findByRole('listbox');
    await waitFor(() => expect(texts(list)).toEqual(['проф. Петров', 'доц. Иванов']));
  });

  it('shows a progress bar while the sheets load, over the top edge of the filter card so nothing moves', async () => {
    let release: (v: unknown) => void = () => undefined;
    vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
      path.endsWith('/filters')
        ? answer(all)
        : (new Promise((resolve) => {
            release = resolve;
          }) as never)) as never);
    show();
    const bar = await screen.findByRole('progressbar', { name: 'Разписите се зареждат' });
    // D9.2: the bar is laid over the card that holds the filters, not added to the page flow.
    expect(getComputedStyle(bar).position).toBe('absolute');
    expect(bar.parentElement).toContainElement(screen.getByLabelText('Факултет'));
    release({ data: [sheet], error: undefined, response: new Response() });
    await loaded();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows a Bulgarian alert when /sheets fails on the server', async () => {
    mockGet(undefined, (q) => (q.group ? 'fail' : 'ok'));
    show();
    await loaded();
    await choose('Група', '2');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Разписите не могат да бъдат заредени. Сървърът не успя да изпълни заявката.',
    );
    expect(screen.queryByText(/HTTP 500/)).not.toBeInTheDocument();
  });

  it('shows a Bulgarian alert when /sheets cannot reach the server', async () => {
    mockGet(undefined, (q) => (q.course ? 'offline' : 'ok'));
    show();
    await loaded();
    await choose('Курс', '1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Разписите не могат да бъдат заредени. Няма връзка със сървъра.');
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
  });
});

describe('TimetablesPage messages lie in the card of the filters (design D8.1)', () => {
  afterEach(() => vi.restoreAllMocks());

  const card = () => screen.getByText('Преглед на разписите').closest<HTMLElement>('.MuiPaper-root');
  const showRun = (other: Partial<TimetableStatus>) =>
    render(<TimetablesPage runs={[{ ...run, ...other }]} selectedRun={RUN} onSelectRun={() => undefined} grid={DEFAULT_GRID} />);

  it('a failed load of the sheets and of the filters', async () => {
    mockGet(() => 'fail', () => 'fail');
    show();
    expect(card()).toContainElement(await screen.findByText(/^Разписите не могат да бъдат заредени/));
    expect(card()).toContainElement(await screen.findByText(/^Филтрите не могат да бъдат обновени/));
  });

  it('a search that finds nothing', async () => {
    vi.spyOn(api, 'GET').mockImplementation(((path: string) => answer(path.endsWith('/filters') ? all : [])) as never);
    show();
    expect(card()).toContainElement(await screen.findByText('Няма разписи, отговарящи на търсенето. Махнете някой филтър или потърсете друго.'));
  });

  it.each([
    ['before the first result', undefined, /^Първоначално подреждане на 7 занятия/],
    ['with a result so far', '0hard/-5soft', /^Разписът още се генерира/],
  ])('a run that is still generating, %s', async (_, score, text) => {
    mockGet();
    showRun({ status: 'SOLVING', score, lessons: 7 });
    await loaded();
    expect(card()).toContainElement(screen.getByText(text));
  });

  it('says that there is no timetable when every run failed', () => {
    const get = mockGet();
    render(<TimetablesPage runs={[{ ...run, status: 'FAILED' }]} onSelectRun={() => undefined} grid={DEFAULT_GRID} canPublish />);
    expect(card()).toContainElement(screen.getByText(/^Няма генерирани разписи\. Импортирайте данни/));
    expect(get.sheets).toHaveLength(0);
  });
});

describe('TimetablesPage note about the departments of the data (#498)', () => {
  afterEach(() => vi.restoreAllMocks());

  const SIT = 'Софтуерни и интернет технологии';
  const OTHER = '33333333-3333-3333-3333-333333333333';
  const page = (selectedRun = RUN, first = run) => (
    <TimetablesPage runs={[first, { ...run, id: OTHER }]} selectedRun={selectedRun} onSelectRun={() => undefined} grid={DEFAULT_GRID} />
  );
  const whole = (calls: Calls) => calls.filters.filter((q) => Object.keys(sent(q)).length === 0);

  it('names the only department in one note above the filters', async () => {
    mockGet(() => ({ ...all, departments: [SIT] }));
    render(page());
    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent(/само занятията .* „Софтуерни и интернет технологии“/);
    expect(note.compareDocumentPosition(screen.getByLabelText('Разпис'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('names three departments', async () => {
    mockGet(() => ({ ...all, departments: ['А', 'Б', 'В'] }));
    render(page());
    expect(await screen.findByRole('note')).toHaveTextContent('от катедрите „А“, „Б“ и „В“.');
  });

  it.each([
    ['no department', []],
    ['six departments', ['А', 'Б', 'В', 'Г', 'Д', 'Е']],
  ])('shows no note for %s', async (_, departments) => {
    mockGet(() => ({ ...all, departments }));
    render(page());
    await loaded();
    await expectOptions('Катедра', ['Всички', ...departments]);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('keeps the note and asks no second time when filters are chosen, but asks for another timetable', async () => {
    const calls = mockGet((q) => ({ ...all, departments: q.course ? ['Математика'] : [SIT] }));
    const { rerender } = render(page());
    const text = (await screen.findByRole('note')).textContent;
    await choose('Курс', '2');
    await expectOptions('Катедра', ['Всички', 'Математика']);
    expect(screen.getByRole('note')).toHaveTextContent(text);
    fireEvent.change(screen.getByLabelText('Търсене (предмет, зала, преподавател)'), { target: { value: 'БД' } });
    await waitFor(() => expect(last(calls.filters)).toEqual({ course: 2, q: 'БД' }));
    expect(whole(calls)).toHaveLength(1);

    // The filters stay chosen, so the whole timetable needs a call of its own.
    rerender(page(OTHER));
    await waitFor(() => expect(whole(calls)).toHaveLength(2));
    expect(await screen.findByRole('note')).toHaveTextContent(text);
  });

  it('asks again when a running timetable gets its first result', async () => {
    let departments: string[] = [];
    const calls = mockGet(() => ({ ...all, departments }));
    const solving = { ...run, status: 'SOLVING', score: undefined } as TimetableStatus;
    const { rerender } = render(page(RUN, solving));
    await loaded();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    departments = [SIT];
    rerender(page(RUN, { ...solving, score: '0hard/-5soft' }));
    expect(await screen.findByRole('note')).toHaveTextContent(SIT);
    expect(whole(calls)).toHaveLength(2);
  });

  it('shows the sheets, one error and no note when the call fails', async () => {
    mockGet(() => 'fail');
    render(page());
    await loaded();
    expect(await screen.findAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(/^Филтрите не могат да бъдат обновени/);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('shows no error when only the call for the whole of another timetable fails', async () => {
    let fail = false;
    const calls = mockGet((q) => (fail && !q.course ? 'fail' : { ...all, departments: [SIT] }));
    const { rerender } = render(page());
    await screen.findByRole('note');
    await choose('Курс', '2');
    fail = true;
    rerender(page(OTHER));
    await waitFor(() => expect(whole(calls)).toHaveLength(2));
    await loaded();
    await expectOptions('Катедра', ['Всички', SIT]);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('exportQuery', () => {
  it('copies the new filters and leaves out empty ones', () => {
    expect(exportQuery({})).toEqual({});
    expect(exportQuery({ studyForm: 'PART_TIME', academicYear: undefined, department: '', faculty: 'ФИТА' })).toEqual({
      studyForm: 'PART_TIME',
      faculty: 'ФИТА',
    });
  });
});

describe('TimetablesPage HTML export (#356)', () => {
  afterEach(() => vi.restoreAllMocks());

  const button = () => screen.getByRole('button', { name: /HTML експорт/ });

  function mockTab() {
    const tab = {
      location: { href: '' },
      close: vi.fn(),
      document: document.implementation.createHTMLDocument(''),
    };
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(tab as never);
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:http://localhost/export-1';
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    return { tab, open, blobs, revoke };
  }

  it('opens a new tab in the click and sets its location to a blob URL of the HTML', async () => {
    const { tab, open, blobs } = mockTab();
    mockGet();
    show();
    await loaded();
    fireEvent.click(button());
    expect(open).toHaveBeenCalledWith('', '_blank');
    await waitFor(() => expect(tab.location.href).toBe('blob:http://localhost/export-1'));
    expect(blobs).toHaveLength(1);
    expect(blobs[0].type).toMatch(/^text\/html/);
    expect(await blobs[0].text()).toBe('<html>разпис</html>');
    expect(tab.close).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('disables the button while the export loads and enables it again afterwards', async () => {
    mockTab();
    let finish: (value: never) => void = () => undefined;
    mockGet(undefined, undefined, () => new Promise<never>((resolve) => (finish = resolve)));
    show();
    await loaded();
    expect(button()).toBeEnabled();
    fireEvent.click(button());
    await waitFor(() => expect(button()).toBeDisabled());
    finish(answer('<html></html>'));
    await waitFor(() => expect(button()).toBeEnabled());
  });

  it('shows a spinner in the button and a loading text in the new tab while the export loads', async () => {
    const { tab } = mockTab();
    let finish: (value: never) => void = () => undefined;
    mockGet(undefined, undefined, () => new Promise<never>((resolve) => (finish = resolve)));
    show();
    await loaded();
    expect(screen.queryByLabelText('Експортиране')).not.toBeInTheDocument();
    fireEvent.click(button());
    expect(await screen.findByLabelText('Експортиране')).toBeInTheDocument();
    expect(tab.document.title).toBe('Зареждане на експорта…');
    expect(tab.document.body.textContent).toBe('Зареждане на експорта…');
    finish(answer('<html></html>'));
    await waitFor(() => expect(screen.queryByLabelText('Експортиране')).not.toBeInTheDocument());
    expect(tab.location.href).toBe('blob:http://localhost/export-1');
  });

  it('still exports when the new tab cannot be written into', async () => {
    const tab = {
      location: { href: '' },
      close: vi.fn(),
      get document(): Document {
        throw new DOMException('Blocked', 'SecurityError');
      },
    };
    vi.spyOn(globalThis, 'open').mockReturnValue(tab as never);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/export-1');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    mockGet();
    show();
    await loaded();
    fireEvent.click(button());
    await waitFor(() => expect(tab.location.href).toBe('blob:http://localhost/export-1'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    [401, () => failure(401)],
    [403, () => failure(403)],
    [404, () => failure(404)],
    ['network', () => Promise.reject(new TypeError('Failed to fetch')) as never],
  ])('closes the tab and shows an alert on %s, keeping the sheets', async (_, outcome) => {
    const { tab, blobs } = mockTab();
    mockGet(undefined, undefined, outcome);
    show();
    await loaded();
    fireEvent.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent('Експортът не може да бъде зареден.');
    expect(tab.close).toHaveBeenCalled();
    expect(blobs).toHaveLength(0);
    expect(tab.location.href).toBe('');
    expect(button()).toBeEnabled();
    expect(screen.getByText(/^1 разпис —/)).toBeInTheDocument();
  });

  it('revokes the blob URL after the tab has had time to load it', async () => {
    const { tab, revoke } = mockTab();
    mockGet();
    show();
    await loaded();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.click(button());
      await waitFor(() => expect(tab.location.href).toBe('blob:http://localhost/export-1'));
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(60_000);
      expect(revoke).toHaveBeenCalledWith('blob:http://localhost/export-1');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('TimetablesPage editing (#31)', () => {
  const draft = { ...run, publication: 'DRAFT', version: 1 } as TimetableStatus;
  const page = (r: TimetableStatus, canPublish: boolean) =>
    render(<TimetablesPage runs={[r]} selectedRun={RUN} onSelectRun={() => undefined} grid={DEFAULT_GRID} canPublish={canPublish} />);

  it('offers moving classes to staff on a draft', async () => {
    mockGet();
    page(draft, true);
    await loaded();
    expect(screen.getByRole('region', { name: 'Редактиране на разписа' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Генерирай отново' })).toBeEnabled();
  });

  it('keeps a published timetable and the visitor view read-only', async () => {
    mockGet();
    const { unmount } = page({ ...run, publication: 'PUBLISHED' }, true);
    await loaded();
    expect(screen.queryByRole('region', { name: 'Редактиране на разписа' })).not.toBeInTheDocument();
    unmount();
    page(draft, false);
    await loaded();
    expect(screen.queryByRole('region', { name: 'Редактиране на разписа' })).not.toBeInTheDocument();
  });

  it.each([true, false])('shows a loading bar, not that there is none, until the list has come (staff: %s)', (staff) => {
    const props = { runs: [], onSelectRun: () => undefined, grid: DEFAULT_GRID, canPublish: staff };
    const { rerender } = render(<TimetablesPage {...props} runsLoaded={false} />);
    expect(screen.getByRole('progressbar', { name: 'Разписите се зареждат' })).toBeInTheDocument();
    expect(screen.queryByText(/Няма генерирани|Все още няма/)).not.toBeInTheDocument();

    rerender(<TimetablesPage {...props} runsLoaded />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText(staff ? /Няма генерирани разписи/ : /Все още няма публикувани разписи/)).toBeInTheDocument();
  });
});

describe('TimetablesPage shows only the sheets of the chosen timetable (#559)', () => {
  afterEach(() => vi.restoreAllMocks());

  const OTHER = '33333333-3333-3333-3333-333333333333';
  const draft = { ...run, publication: 'DRAFT', version: 1 } as TimetableStatus;
  const other = { ...draft, id: OTHER, createdAt: '2026-12-02T10:00:00Z' };
  const EMPTY = /^Няма разписи, отговарящи на търсенето/;
  const sheetOf = (specialty: string) => ({ ...sheet, key: specialty, specialty, specialtyShort: specialty });
  const FORMER = 'Специалност на първия';
  const LATTER = 'Специалност на втория';

  const page = (selectedRun: string, runs = [draft, other]) => (
    <TimetablesPage runs={runs} selectedRun={selectedRun} onSelectRun={() => undefined} grid={DEFAULT_GRID} canPublish />
  );

  /** The first timetable answers at once; every later call for sheets waits for `finish`. */
  function holdAfterFirst(first: Sheet[] = [sheetOf(FORMER)]) {
    const held: { id: unknown; finish: (value: never) => void }[] = [];
    let calls = 0;
    vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { path: Query } }) => {
      if (path.endsWith('/filters')) return answer(all);
      if (path.endsWith(RECORDS)) return answer([]);
      calls += 1;
      if (calls === 1) return answer(first);
      return new Promise<never>((finish) => held.push({ id: init.params.path.timetableId, finish }));
    }) as never);
    return { held, count: () => calls };
  }

  const bar = () => screen.queryByRole('progressbar', { name: 'Разписите се зареждат' });

  function expectNothingOfTheFormer() {
    expect(screen.queryByText(new RegExp(FORMER))).not.toBeInTheDocument();
    expect(screen.queryByText(/^1 разпис —/)).not.toBeInTheDocument();
  }

  it('hides the former sheets and their count while another timetable loads, then shows its own', async () => {
    const { held } = holdAfterFirst();
    const { rerender } = render(page(RUN));
    expect(await screen.findByText(new RegExp(FORMER))).toBeInTheDocument();
    await loaded();

    rerender(page(OTHER));
    await waitFor(() => expect(held).toHaveLength(1));
    expect(held[0].id).toBe(OTHER);
    expectNothingOfTheFormer();
    expect(bar()).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();

    held[0].finish(answer([sheetOf(LATTER)]));
    expect(await screen.findByText(new RegExp(LATTER))).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(FORMER))).not.toBeInTheDocument();
  });

  it('shows only the error when the sheets of another timetable fail with 500', async () => {
    const { held } = holdAfterFirst();
    const { rerender } = render(page(RUN));
    await loaded();

    rerender(page(OTHER));
    await waitFor(() => expect(held).toHaveLength(1));
    held[0].finish(failure(500));
    expect(await screen.findByText(/^Разписите не могат да бъдат заредени/)).toBeInTheDocument();
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
    expectNothingOfTheFormer();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it('does not say that nothing was found while another timetable or filter loads after an empty answer', async () => {
    const { held } = holdAfterFirst([]);
    const { rerender } = render(page(RUN));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();

    await choose('Група', '2');
    await waitFor(() => expect(held).toHaveLength(1));
    expect(bar()).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    held[0].finish(answer([]));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();

    rerender(page(OTHER));
    await waitFor(() => expect(held).toHaveLength(2));
    expect(bar()).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it('keeps the former sheets while a filter of the same timetable loads', async () => {
    const { held } = holdAfterFirst();
    render(page(RUN));
    await loaded();

    await choose('Група', '2');
    await waitFor(() => expect(held).toHaveLength(1));
    expect(bar()).toBeInTheDocument();
    expect(screen.getByText(new RegExp(FORMER))).toBeInTheDocument();
    expect(screen.getByText(/^1 разпис —/)).toBeInTheDocument();

    held[0].finish(answer([sheetOf(LATTER)]));
    expect(await screen.findByText(new RegExp(LATTER))).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(FORMER))).not.toBeInTheDocument();
  });

  it('reads the sheets once when the page opens and nobody types in the search', async () => {
    const { count } = holdAfterFirst();
    render(page(RUN));
    await loaded();
    // Longer than the 300 ms that the search waits after the last key
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(count()).toBe(1);
  });

  it('keeps the sheets when a running timetable gets a new score or ends', async () => {
    const { held, count } = holdAfterFirst();
    const solving = { ...draft, status: 'SOLVING', score: '0hard/-9soft' } as TimetableStatus;
    const { rerender } = render(page(RUN, [solving]));
    await loaded();

    rerender(page(RUN, [{ ...solving, score: '0hard/-5soft' }]));
    // The score so far is not in the name of a running timetable (#556).
    expect(screen.getByLabelText('Разпис')).toHaveTextContent(/ — генерира се \(Чернова\)$/);
    expect(screen.getByText(new RegExp(FORMER))).toBeInTheDocument();
    expect(count()).toBe(1);

    rerender(page(RUN, [{ ...solving, status: 'SOLVED', score: '0hard/-5soft' }]));
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.getByText(new RegExp(FORMER))).toBeInTheDocument();
    expect(screen.getByText(/^1 разпис —/)).toBeInTheDocument();
  });
});

describe('TimetablesPage starts afresh for another timetable or filter (#518)', () => {
  afterEach(() => vi.restoreAllMocks());

  const OTHER = '33333333-3333-3333-3333-333333333333';
  const other = { ...run, id: OTHER, createdAt: '2026-12-02T10:00:00Z' };
  const ONLY_ALL = ['Всички'];
  const latter: FilterOptions = { ...all, teachers: [{ id: 't9', name: 'проф. Петров' }], departments: ['Корабостроене'] };
  const sheetsOf = (name: string, count = 1) =>
    Array.from({ length: count }, (_, i) => ({ ...sheet, key: `${name}-${i}`, specialty: `${name} ${i + 1}.`, specialtyShort: name }));

  const page = (selectedRun: string) => (
    <TimetablesPage runs={[run, other]} selectedRun={selectedRun} onSelectRun={() => undefined} grid={DEFAULT_GRID} />
  );

  interface Call {
    path: string;
    id: unknown;
    query: Query;
    /** Answers the call; everything that follows from the answer has happened when it ends. */
    finish: (value: never) => Promise<void>;
  }

  /** Every call waits until the test answers it. */
  function holdAll() {
    const calls: Call[] = [];
    vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { path: Query; query?: Query } }) =>
      new Promise<never>((resolve) =>
        calls.push({
          path: path.split('/').at(-1) ?? '',
          id: init.params.path.timetableId,
          query: sent(init.params.query ?? {}),
          finish: (value) =>
            act(async () => {
              resolve(value);
              await new Promise((done) => setTimeout(done, 0));
            }),
        }),
      )) as never);
    /** The newest call with the chosen filters; `/filters` is also asked for the whole timetable (#499). */
    const newest = (path: string, id: string) => {
      const query = JSON.stringify(calls.filter((c) => c.path === 'sheets' && c.id === id).at(-1)?.query);
      const call = calls.filter((c) => c.path === path && c.id === id && JSON.stringify(c.query) === query).at(-1);
      if (!call) throw new Error(`no call for ${path} of ${id}`);
      return call;
    };
    const count = (path: string) => calls.filter((c) => c.path === path).length;
    return { newest, count };
  }

  /** The page with the first timetable, both calls answered. */
  async function openFirst(sheets = sheetsOf('Първи')) {
    const server = holdAll();
    const view = render(page(RUN));
    await server.newest('filters', RUN).finish(answer(all));
    await server.newest('sheets', RUN).finish(answer(sheets));
    return { ...server, view };
  }

  const bar = () => screen.queryByRole('progressbar', { name: 'Разписите се зареждат' });
  const shown = (name: string) => screen.queryAllByLabelText(new RegExp(`^Разпис ${name} \\d+\\. `)).length;

  /** What a select offers right now, without waiting for a later answer; the list is gone when it ends. */
  async function expectOffered(label: string, expected: string[]) {
    expect(await options(label)).toEqual(expected);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  }

  async function expectTeachers(names: string[]) {
    const field = screen.getByRole('combobox', { name: 'Преподавател' });
    fireEvent.mouseDown(field);
    if (names.length > 0) expect(texts(await screen.findByRole('listbox', { name: 'Преподавател' }))).toEqual(names);
    else expect(await screen.findByText('Няма преподаватели')).toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'Escape' });
  }

  it('offers no value of the former timetable until the /filters of the new one have come', async () => {
    const { newest, view } = await openFirst();
    await expectOffered('Катедра', ['Всички', ...all.departments]);

    view.rerender(page(OTHER));
    await expectOffered('Катедра', ONLY_ALL);
    await expectOffered('Факултет', ONLY_ALL);
    await expectTeachers([]);
    // The sheets alone do not bring the values.
    await newest('sheets', OTHER).finish(answer(sheetsOf('Втори')));
    await expectOffered('Катедра', ONLY_ALL);
    expect(bar()).toBeInTheDocument();

    await newest('filters', OTHER).finish(answer(latter));
    await expectOffered('Катедра', ['Всички', 'Корабостроене']);
    await expectTeachers(['проф. Петров']);
    expect(bar()).not.toBeInTheDocument();
  });

  it('goes back to the first 10 sheets after a filter change and for another timetable', async () => {
    const { newest, count, view } = await openFirst(sheetsOf('Първи', 12));
    const showMore = () => fireEvent.click(screen.getByRole('button', { name: /^Покажи още/ }));
    expect(shown('Първи')).toBe(10);
    showMore();
    expect(shown('Първи')).toBe(12);

    const asked = count('sheets');
    await choose('Група', '2');
    // The former sheets stay under the bar, already cut to the first page.
    expect(count('sheets')).toBe(asked + 1);
    expect(bar()).toBeInTheDocument();
    expect(shown('Първи')).toBe(10);
    await newest('sheets', RUN).finish(answer(sheetsOf('Филтриран', 12)));
    expect(shown('Филтриран')).toBe(10);
    showMore();
    expect(shown('Филтриран')).toBe(12);

    view.rerender(page(OTHER));
    await newest('sheets', OTHER).finish(answer(sheetsOf('Втори', 12)));
    expect(shown('Втори')).toBe(10);
  });

  it('ignores answers of the former timetable that arrive after another one was chosen', async () => {
    const { newest, view } = await openFirst();
    await choose('Група', '2');
    const lateSheets = newest('sheets', RUN);
    const lateFilters = newest('filters', RUN);

    view.rerender(page(OTHER));
    await lateSheets.finish(answer(sheetsOf('Закъснял')));
    await lateFilters.finish(answer(all));
    expect(shown('Закъснял')).toBe(0);
    expect(bar()).toBeInTheDocument();
    await expectOffered('Катедра', ONLY_ALL);

    await newest('sheets', OTHER).finish(answer(sheetsOf('Втори')));
    await newest('filters', OTHER).finish(answer(latter));
    expect(shown('Втори')).toBe(1);
    await expectOffered('Катедра', ['Всички', 'Корабостроене']);
    expect(bar()).not.toBeInTheDocument();
  });

  it('ignores late answers of the former timetable also when the new one has already answered, and late failures', async () => {
    const { newest, view } = await openFirst();
    await choose('Група', '2');
    const lateSheets = newest('sheets', RUN);
    const lateFilters = newest('filters', RUN);
    view.rerender(page(OTHER));
    await newest('sheets', OTHER).finish(answer(sheetsOf('Втори')));
    await newest('filters', OTHER).finish(answer(latter));

    await lateSheets.finish(failure(500));
    await lateFilters.finish(answer(all));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(shown('Втори')).toBe(1);
    await expectOffered('Катедра', ['Всички', 'Корабостроене']);
  });

  it('removes the errors of the former requests as soon as the next ones start, and keeps the sheets', async () => {
    const { newest } = await openFirst();
    await choose('Група', '2');
    await newest('sheets', RUN).finish(failure(500));
    await newest('filters', RUN).finish(failure(500));
    expect(screen.getByText(/^Разписите не могат да бъдат заредени/)).toBeInTheDocument();
    expect(screen.getByText(/^Филтрите не могат да бъдат обновени/)).toBeInTheDocument();
    expect(bar()).not.toBeInTheDocument();

    await choose('Група', '1');
    expect(newest('sheets', RUN).query).toEqual({ group: '1' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(bar()).toBeInTheDocument();
    expect(shown('Първи')).toBe(1);
  });

  it('loads a timetable again when it is chosen a second time, without its former error', async () => {
    const { newest, count, view } = await openFirst();
    await choose('Група', '2');
    await newest('sheets', RUN).finish(failure(500));
    await newest('filters', RUN).finish(failure(500));
    view.rerender(page(OTHER));
    const asked = count('sheets');

    view.rerender(page(RUN));
    expect(count('sheets')).toBe(asked + 1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(bar()).toBeInTheDocument();
    await expectOffered('Катедра', ONLY_ALL);
  });
});

describe('TimetablesPage when the list cannot be refreshed (#570)', () => {
  afterEach(() => vi.restoreAllMocks());

  const page = (props: Partial<Parameters<typeof TimetablesPage>[0]>) => (
    <TimetablesPage runs={[run]} selectedRun={RUN} onSelectRun={() => undefined} grid={DEFAULT_GRID} {...props} />
  );
  const OUTDATED = /^Състоянието не може да бъде обновено; показано е последното известно\./;

  it('shows one warning with the reason, keeps the sheets, and removes it after the next answer', async () => {
    mockGet();
    const { rerender } = render(page({}));
    await loaded();
    rerender(page({ loadError: 'Няма връзка със сървъра.' }));
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent(
      'Състоянието не може да бъде обновено; показано е последното известно. Няма връзка със сървъра.',
    );
    expect(warning).toHaveClass('MuiAlert-colorWarning');
    expect(screen.getByText(/^1 разпис —/)).toBeInTheDocument();
    rerender(page({}));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not claim that the timetable is still being generated while the state is unknown', async () => {
    mockGet();
    const GENERATING = 'Разписът още се генерира: показва се най-доброто решение досега.';
    const solving = { ...run, status: 'SOLVING' as const, score: '0hard/-5soft' };
    const { rerender } = render(page({ runs: [solving] }));
    expect(await screen.findByText(GENERATING)).toBeInTheDocument();
    rerender(page({ runs: [solving], loadError: 'Няма връзка.' }));
    expect(screen.getByText(OUTDATED)).toBeInTheDocument();
    expect(screen.queryByText(GENERATING)).not.toBeInTheDocument();
  });

  it('gives only the message about the names when only the datasets failed', async () => {
    mockGet();
    render(page({ canPublish: true, loadError: 'Няма връзка.', datasetsError: 'Няма връзка.' }));
    await loaded();
    expect(screen.getByText('Имената на данните не могат да бъдат заредени. Няма връзка.')).toBeInTheDocument();
    expect(screen.queryByText(OUTDATED)).not.toBeInTheDocument();
  });

  it('keeps the present error without timetables', () => {
    render(page({ runs: [], loadError: 'Няма връзка със сървъра.' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Разписите не могат да бъдат заредени. Няма връзка със сървъра.');
  });
});

describe('TimetablesPage room sheets (#185)', () => {
  afterEach(() => vi.restoreAllMocks());

  const roomSheet = {
    ...sheet, key: 'room|608 Е', course: 0, courseRoman: '', stream: '', specialty: '', specialtyShort: '', group: '', language: '',
    subgroups: [], room: { id: '608 Е', type: 'LECTURE_HALL', capacity: 150, occupancy: 3.1 },
  } as unknown as Sheet;

  /** Mocks `api.GET`; returns the calls for sheets as "path query". */
  function mockRooms(rooms: Sheet[] = [roomSheet]) {
    const calls: string[] = [];
    vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { query?: Query } }) => {
      if (path.endsWith('/filters')) return answer(all);
      if (path.endsWith(RECORDS)) return answer([]);
      calls.push(`${path.split('/').at(-1)} ${JSON.stringify(sent(init.params.query ?? {}))}`);
      return answer(path.endsWith('/room-sheets') ? rooms : [sheet]);
    }) as never);
    return calls;
  }
  const ROOM = '608 Е — лекционна зала, 150 места';
  const groupSheet = { name: 'Разпис Софтуерни и интернет технологии 2 курс група 1' };

  it('shows the sheet of the chosen room, and the group sheets again when it is cleared', async () => {
    const calls = mockRooms();
    show();
    await loaded();
    expect(await options('Зала')).toEqual(['408 ТВ — компютърна лаборатория, 30 места', ROOM]);
    fireEvent.click(screen.getByRole('option', { name: ROOM }));

    const view = within(await screen.findByRole('region', { name: 'Разпис на зала 608 Е' }));
    for (const text of ['608 Е', 'лекционна зала', '150', '3,1 %']) expect(view.getByText(text)).toBeInTheDocument();
    expect(calls.at(-1)).toBe('room-sheets {"room":"608 Е"}');
    expect(screen.queryByRole('region', groupSheet)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Зала')).toHaveValue('608 Е');
    expect(screen.getByText(/другите филтри и експортът не важат/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /HTML експорт/ })).toBeDisabled();

    // Material UI shows the button on hover or focus only.
    fireEvent.click(screen.getByTitle('Изчисти'));
    expect(await screen.findByRole('region', groupSheet)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Разпис на зала 608 Е' })).not.toBeInTheDocument();
    expect(calls.at(-1)).toBe('sheets {}');
    expect(screen.getByRole('button', { name: /HTML експорт/ })).toBeEnabled();
  });

  it('is cleared together with the other filters', async () => {
    mockRooms();
    show();
    await loaded();
    await choose('Зала', ROOM);
    await screen.findByRole('region', { name: 'Разпис на зала 608 Е' });
    fireEvent.click(screen.getByRole('button', { name: 'Изчисти филтрите' }));
    expect(await screen.findByRole('region', groupSheet)).toBeInTheDocument();
    expect(screen.getByLabelText('Зала')).toHaveValue('');
  });

  it('says that the timetable has no such room', async () => {
    mockRooms([]);
    show();
    await loaded();
    await choose('Зала', ROOM);
    expect(await screen.findByText(/В този разпис няма зала 608 Е/)).toBeInTheDocument();
  });

  it('only reads the sheet of a room, also on a draft', async () => {
    mockRooms();
    const draft = { ...run, publication: 'DRAFT', version: 1 } as TimetableStatus;
    render(<TimetablesPage runs={[draft]} selectedRun={RUN} onSelectRun={() => undefined} grid={DEFAULT_GRID} canPublish />);
    await loaded();
    expect(screen.getByRole('region', { name: 'Редактиране на разписа' })).toBeInTheDocument();
    await choose('Зала', ROOM);
    await screen.findByRole('region', { name: 'Разпис на зала 608 Е' });
    expect(screen.queryByRole('region', { name: 'Редактиране на разписа' })).not.toBeInTheDocument();
  });
});

describe('TimetablesPage classes that are not held on a date (#889)', () => {
  afterEach(() => vi.restoreAllMocks());

  const record = {
    id: 'c1', lessonId: 'l1', date: '2026-09-15', dayLabel: 'вторник', start: '09:15', end: '11:00', subject: 'Бази от данни',
    typeLabel: 'л.', teacherName: 'доц. Иванов', groups: ['СИТ 2 к. гр. 1'], createdAt: '2026-09-14T08:00:00Z',
    createdBy: 'staff', applies: true,
  };
  const page = (r: Partial<TimetableStatus>, canPublish: boolean) => (
    <TimetablesPage runs={[{ ...run, ...r } as TimetableStatus]} selectedRun={RUN} onSelectRun={() => undefined} grid={DEFAULT_GRID} canPublish={canPublish} />
  );

  /** Answers every path and counts the calls for the records and for the sheets. */
  function mockRecords() {
    const calls: string[] = [];
    vi.spyOn(api, 'GET').mockImplementation(((path: string) => {
      calls.push(path.split('/').at(-1) ?? '');
      if (path.endsWith('/filters')) return answer(all);
      return answer(path.endsWith(RECORDS) ? [record] : [sheet]);
    }) as never);
    return (name: string) => calls.filter((c) => c === name).length;
  }

  it('shows staff the card of a published timetable', async () => {
    mockRecords();
    render(page({ publication: 'PUBLISHED' }, true));
    expect(await screen.findByRole('region', { name: 'Отпаднали занятия' })).toBeInTheDocument();
    expect(await screen.findByText('л. Бази от данни')).toBeInTheDocument();
  });

  it.each([
    ['a visitor', { publication: 'PUBLISHED' }, false],
    ['staff on a cancelled timetable', { publication: 'CANCELLED' }, true],
    ['staff on a timetable that still generates', { status: 'SOLVING', publication: undefined }, true],
  ] as [string, Partial<TimetableStatus>, boolean][])('shows %s no card and asks for no records', async (_, state, staff) => {
    const count = mockRecords();
    render(page(state, staff));
    await screen.findByText('1 разпис', { exact: false });
    expect(count('lesson-cancellations')).toBe(0);
    expect(screen.queryByText('Отпаднали занятия')).not.toBeInTheDocument();
  });

  it('reads the sheets again after a record was withdrawn', async () => {
    const count = mockRecords();
    vi.spyOn(api, 'DELETE').mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) } as never);
    render(page({ publication: 'PUBLISHED' }, true));
    fireEvent.click(await screen.findByRole('button', { name: /^Възстанови: / }));
    const before = count('sheets');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Възстанови' }));
    await waitFor(() => expect(count('sheets')).toBe(before + 1));
  });
});
