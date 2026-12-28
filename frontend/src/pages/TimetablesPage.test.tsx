import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, exportUrl, type FilterOptions, type Sheet, type TimetableStatus } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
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
} as FilterOptions;

type Query = Record<string, unknown>;
interface Calls {
  sheets: Query[];
  filters: Query[];
}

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
): Calls {
  const calls: Calls = { sheets: [], filters: [] };
  vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { query?: Query } }) => {
    const query = { ...(init.params.query ?? {}) };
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
  return render(<TimetablesPage runs={[run]} selectedRun={RUN} onSelectRun={() => undefined} grid={DEFAULT_GRID} />);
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
  await screen.findByText(/1 разписа/);
}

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
    expect(screen.getByText(/1 разписа/)).toBeInTheDocument();
  });

  it('puts the new filters into the HTML export link only when they are chosen', async () => {
    mockGet();
    show();
    await loaded();
    const link = () => screen.getByRole('link', { name: /HTML експорт/ }).getAttribute('href') ?? '';
    expect(link()).toBe(`/api/timetables/${RUN}/export`);

    await choose('Форма на обучение', 'Редовно');
    await choose('Учебна година', '2026/2027');
    await choose('Катедра', 'Математика');
    await choose('Факултет', 'Корабостроителен факултет');
    const params = new URL(link(), 'http://localhost').searchParams;
    expect(params.get('studyForm')).toBe('FULL_TIME');
    expect(params.get('academicYear')).toBe('2026/2027');
    expect(params.get('department')).toBe('Математика');
    expect(params.get('faculty')).toBe('Корабостроителен факултет');
  });

  it('names every filter in the hint line', async () => {
    mockGet();
    show();
    expect(await screen.findByText(/филтрирайте по/)).toHaveTextContent(
      'преподавател, специалност, курс, група, форма на обучение, учебна година, катедра или факултет',
    );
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

describe('exportUrl', () => {
  it('copies the new filters and leaves out empty ones', () => {
    expect(exportUrl(RUN, {})).toBe(`/api/timetables/${RUN}/export`);
    expect(exportUrl(RUN, { studyForm: 'PART_TIME', academicYear: undefined, department: '', faculty: 'ФИТА' })).toBe(
      `/api/timetables/${RUN}/export?studyForm=PART_TIME&faculty=%D0%A4%D0%98%D0%A2%D0%90`,
    );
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
    const { unmount } = page({ ...run, publication: 'PUBLISHED' } as TimetableStatus, true);
    await loaded();
    expect(screen.queryByRole('region', { name: 'Редактиране на разписа' })).not.toBeInTheDocument();
    unmount();
    page(draft, false);
    await loaded();
    expect(screen.queryByRole('region', { name: 'Редактиране на разписа' })).not.toBeInTheDocument();
  });
});
