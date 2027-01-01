import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (request: Request) => Response | Promise<Response>;
const server = vi.hoisted(() => {
  const state = { routes: new Map<string, Handler>(), calls: [] as Request[] };
  const NodeRequest = globalThis.Request;
  globalThis.Request = class extends NodeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, globalThis.location.href) : input, init);
    }
  };
  globalThis.fetch = (async (input: Request) => {
    state.calls.push(input.clone());
    const handler = state.routes.get(`${input.method} ${new URL(input.url).pathname}`);
    if (!handler) return new Response(JSON.stringify({ title: 'Not Found', status: 404 }), { status: 404 });
    return handler(input);
  }) as typeof fetch;
  return state;
});

import { ThemeProvider } from '@mui/material';
import axe from 'axe-core';
import type { Sheet, TimetableStatus } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { theme } from '../theme';
import { NOT_FOUND_FILTERS, NOT_FOUND_NUMBER, SearchPage, TERM_LIMIT_MS } from './SearchPage';

const RUN = '11111111-1111-1111-1111-111111111111';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const published: TimetableStatus = {
  id: RUN,
  datasetId: '22222222-2222-2222-2222-222222222222',
  status: 'SOLVED',
  score: '0hard/0soft',
  feasible: true,
  lessons: 1,
  createdAt: '2026-12-01T10:00:00Z',
  publication: 'PUBLISHED',
  publishedAt: '2026-12-02T10:00:00Z',
};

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
  entries: [
    {
      lessonId: 'l1',
      day: 'MONDAY',
      startHour: 1,
      hours: 2,
      subgroup: '*',
      type: 'LECTURE',
      typeLabel: 'л.',
      subject: 'Бази от данни',
      subjectShort: 'БД',
      teacher: 'доц. Иванов',
      teacherId: 't1',
      room: '420 НУК',
      weeks: '',
      parity: 'EVERY',
    },
  ],
  days: [
    { day: 'MONDAY', label: 'понеделник', rows: [{ subgroup: 'а', cells: [{ startHour: 1, colSpan: 2, rowSpan: 1, entries: [0], shaded: false }] }] },
    { day: 'TUESDAY', label: 'вторник', rows: [{ subgroup: 'а', cells: [] }] },
  ],
  electives: [],
  notes: [],
} as unknown as Sheet;

const options = {
  teachers: [{ id: 't1', name: 'доц. Иванов' }],
  specialties: ['Софтуерни и интернет технологии'],
  courses: [2],
  groups: ['1'],
  studyForms: ['FULL_TIME'],
  academicYears: ['2026/2027'],
  departments: [],
  faculties: [], rooms: [],
};
// The key is CalendarExporter.groupKey('sit-2-1'): "group-" and 16 hex digits of the SHA-256 of the sheet key.
const calendar = { key: 'group-703c63fa1abddef7', name: 'СИТ, 2 курс, група 1', kind: 'GROUP', url: '/api/calendars/group-703c63fa1abddef7' };

function serve(sheets: unknown[] = [sheet], calendars: unknown[] = [calendar]) {
  server.routes.set(`GET /api/timetables/${RUN}/filters`, () => json(options));
  server.routes.set(`GET /api/timetables/${RUN}/sheets`, () => json(sheets));
  server.routes.set(`GET /api/timetables/${RUN}/calendars`, () => json(calendars));
}
const calls = (path: string) => server.calls.filter((c) => new URL(c.url).pathname === path);

/** The cards that hold the messages (design D8.1). */
const numberCard = () => screen.getByText('По факултетен номер').closest<HTMLElement>('.MuiPaper-root');
const filterCard = () => screen.getByText('Или по специалност, курс и група').closest<HTMLElement>('.MuiPaper-root');

const originalMatchMedia = globalThis.matchMedia;

/** Phone width: MUI's useMediaQuery reads globalThis.matchMedia; afterEach puts the original back. */
function phone(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

describe('SearchPage', () => {
  beforeEach(() => {
    server.routes.clear();
    server.calls.length = 0;
    globalThis.history.replaceState(null, '', '/#search');
    phone(false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(globalThis.matchMedia).toBe(originalMatchMedia);
  });

  it('finds a timetable by faculty number and keeps the number out of the address', async () => {
    serve();
    server.routes.set('GET /api/students/21621234/timetable', () => json({ timetableId: RUN, subgroup: 'а', sheets: [sheet] }));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);

    fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '21621234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));

    expect(await screen.findByRole('region', { name: /Разпис Софтуерни и интернет технологии 2 курс група 1/ })).toBeInTheDocument();
    expect(screen.getByText(/Намерен е 1 разпис за вашата подгрупа/)).toBeInTheDocument();
    expect(globalThis.location.href).not.toContain('21621234');
    expect(await screen.findByDisplayValue('http://localhost:3000/api/calendars/group-703c63fa1abddef7')).toBeInTheDocument();
  });

  it('says that the timetable and the students are examples and gives numbers to try (#353)', async () => {
    serve();
    server.routes.set('GET /example.json', () => json({ facultyNumbers: '99210001,99210002' }));
    server.routes.set('GET /api/students/99210002/timetable', () => json({ timetableId: RUN, subgroup: 'а', sheets: [sheet] }));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);

    const note = await screen.findByRole('note', { name: 'Примерен разпис' });
    expect(note).toHaveTextContent(/студентите и факултетните им номера са измислени/);
    fireEvent.click(within(note).getByRole('button', { name: '99210002' }));
    expect(screen.getByLabelText('Факултетен номер')).toHaveValue('99210002');
    fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    expect(await screen.findByRole('region', { name: /Разпис Софтуерни и интернет технологии 2 курс група 1/ })).toBeInTheDocument();
  });

  it('shows no note about an example on a server without one', async () => {
    serve();
    server.routes.set('GET /example.json', () => json({ facultyNumbers: '' }));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    await waitFor(() => expect(calls('/example.json')).toHaveLength(1));
    await screen.findByText('Или по специалност, курс и група');
    expect(screen.queryByRole('note', { name: 'Примерен разпис' })).not.toBeInTheDocument();
  });

  it('says clearly when no timetable has the faculty number', async () => {
    serve();
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    expect(await screen.findByText(NOT_FOUND_NUMBER)).toBeInTheDocument();
  });

  it('asks for a number instead of calling the server with an empty one', () => {
    serve();
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    expect(screen.getByText('Въведете факултетния си номер.')).toBeInTheDocument();
    expect(screen.getByLabelText('Факултетен номер')).toBeInvalid();
  });

  it('tells a visitor who tries too many numbers to wait', async () => {
    serve();
    server.routes.set('GET /api/students/1/timetable', () => json({ title: 'Too Many', status: 429 }, 429));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    expect(await screen.findByText(/Твърде много опити/)).toBeInTheDocument();
  });

  describe('after a lookup by faculty number (#552)', () => {
    /** jsdom has no scrollIntoView. Newer browsers return a promise, which React must not take for a cleanup function. */
    const scroll = vi.fn();
    beforeEach(() => {
      scroll.mockReset().mockResolvedValue(undefined);
      Element.prototype.scrollIntoView = scroll;
    });
    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    const lookUp = (number: string) => {
      const field = screen.getByLabelText('Факултетен номер');
      field.focus();
      fireEvent.change(field, { target: { value: number } });
      fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    };
    const found = (sheets: unknown[]) => () => json({ timetableId: RUN, subgroup: 'а', sheets });

    it('announces the count, focuses it and brings it to the top of the screen', async () => {
      serve();
      server.routes.set('GET /api/students/1/timetable', found([sheet]));
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      lookUp('1');

      const count = await screen.findByRole('status');
      expect(count).toHaveTextContent('Намерен е 1 разпис за вашата подгрупа.');
      await waitFor(() => expect(count).toHaveFocus());
      // No `behavior: 'smooth'`: the page jumps, also for a user who asked for reduced motion.
      expect(scroll.mock.calls).toEqual([[{ block: 'start' }]]);
      expect(scroll.mock.contexts).toEqual([count]);
    });

    it('brings the result of each of two lookups into view, also when the text stays the same', async () => {
      serve();
      server.routes.set('GET /api/students/1/timetable', found([sheet]));
      server.routes.set('GET /api/students/2/timetable', found([{ ...sheet, key: 'sit-2-2', group: '2' }]));
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      lookUp('1');
      await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());

      lookUp('2');
      expect(await screen.findByRole('region', { name: /2 курс група 2$/ })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
      expect(scroll).toHaveBeenCalledTimes(2);
    });

    it.each([
      [404, NOT_FOUND_NUMBER],
      [429, /Твърде много опити/],
    ])('stays where it is after an answer %i and says why in the card of the number', async (status, message) => {
      serve();
      server.routes.set('GET /api/students/1/timetable', () => json({ status }, status));
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      lookUp('1');

      expect(numberCard()).toContainElement(await screen.findByText(message));
      expect(screen.getByLabelText('Факултетен номер')).toHaveFocus();
      expect(scroll).not.toHaveBeenCalled();
    });

    it.each([
      ['before a lookup', false],
      ['after a lookup', true],
    ])('does not move when a filter is chosen %s', async (_, afterLookup) => {
      serve();
      server.routes.set('GET /api/students/1/timetable', found([sheet]));
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      if (afterLookup) {
        lookUp('1');
        await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
        scroll.mockClear();
      }

      fireEvent.mouseDown(await screen.findByLabelText('Курс'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '2' }));
      const count = await screen.findByText('Намерен е 1 разпис.');
      expect(count).not.toHaveFocus();
      expect(scroll).not.toHaveBeenCalled();
    });
  });

  describe('the exams of the student (#494)', () => {
    const calendars = ['g1', 'g2'].map((key) => ({ key, name: `Изпити ${key}`, kind: 'GROUP', url: `/api/exam-calendars/${key}` }));
    const exam = {
      id: '1', discipline: 'Физика', kind: 'REGULAR', examiners: ['Иванов'], groups: ['СИТ 2 к. гр. 1'],
      students: 30, durationHours: 3, date: '2999-01-25', start: '08:00', room: '201',
    };
    const withExams = () =>
      json({ group: 'СИТ 2к. 1а', exams: [{ examScheduleId: 'a', studyForm: 'FULL_TIME', exam }], calendars });
    const withTimetable = () => json({ timetableId: RUN, subgroup: 'а', sheets: [sheet] });
    const refused = (status: number) => () => json({ title: 'no', status }, status);
    const lookUp = (timetable: Handler, exams: Handler) => {
      serve();
      server.routes.set('GET /api/students/1/timetable', timetable);
      server.routes.set('GET /api/students/1/exams', exams);
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    };
    const heading = () => screen.queryByRole('heading', { name: 'Моите изпити' });
    const timetableRegion = () => screen.findByRole('region', { name: /^Разпис .* 2 курс група 1$/ });

    it.each([
      ['with a timetable', withTimetable],
      ['without a timetable', refused(404)],
    ])('shows the exams by date and every calendar %s', async (_, timetable) => {
      lookUp(timetable, withExams);
      expect(await screen.findByRole('heading', { name: 'Моите изпити', level: 2 })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /^25\.01\.2999 г\./, level: 3 })).toBeInTheDocument();
      expect(screen.getByText('Физика')).toBeInTheDocument();
      expect(screen.getAllByRole('region', { name: /^Календар Изпити/ })).toHaveLength(2);
      if (timetable === withTimetable) expect(await timetableRegion()).toBeInTheDocument();
      else expect(screen.getByText(NOT_FOUND_NUMBER)).toBeInTheDocument();
    });

    it('moves to the exams only when no timetable was found', async () => {
      lookUp(refused(404), withExams);
      await waitFor(() => expect(heading()).toHaveFocus());
      server.routes.set('GET /api/students/1/timetable', withTimetable);
      fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
      await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
      expect(heading()).toBeInTheDocument();
    });

    it('shows neither the section nor an error when the number has no exams', async () => {
      lookUp(withTimetable, refused(404));
      expect(await timetableRegion()).toBeInTheDocument();
      expect(calls('/api/students/1/exams')).toHaveLength(1);
      expect(heading()).not.toBeInTheDocument();
      expect(screen.queryByText(/Изпитите не могат/)).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it.each([
      [429, /Твърде много опити/],
      [500, /Сървърът не успя/],
    ])('warns in the section after an answer %i and still shows the timetable', async (status, reason) => {
      lookUp(withTimetable, refused(status));
      expect(await timetableRegion()).toBeInTheDocument();
      const card = heading()!.closest<HTMLElement>('.MuiPaper-root')!;
      const warning = within(card).getByRole('alert');
      expect(warning).toHaveTextContent('Изпитите не могат да бъдат заредени.');
      expect(warning).toHaveTextContent(reason);
    });

    it('removes the exams when a filter is chosen', async () => {
      lookUp(withTimetable, withExams);
      await screen.findByRole('heading', { name: 'Моите изпити' });
      fireEvent.mouseDown(await screen.findByLabelText('Курс'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '2' }));
      expect(await screen.findByText('Намерен е 1 разпис.')).toBeInTheDocument();
      expect(heading()).not.toBeInTheDocument();
    });

    it('removes the exams of the former number while the next search runs', async () => {
      lookUp(withTimetable, withExams);
      await screen.findByRole('heading', { name: 'Моите изпити' });
      server.routes.set('GET /api/students/1/exams', () => new Promise<Response>(() => undefined));
      fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
      expect(heading()).not.toBeInTheDocument();
    });
  });

  it('opens a shared link with its filters and asks the server for them', async () => {
    globalThis.history.replaceState(null, '', '/?specialty=Софтуерни+и+интернет+технологии&course=2&group=1#search');
    serve();
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);

    expect(await screen.findByRole('region', { name: /Разпис Софтуерни и интернет технологии 2 курс група 1$/ })).toBeInTheDocument();
    const asked = new URL(calls(`/api/timetables/${RUN}/sheets`)[0].url).searchParams;
    expect(asked.get('specialty')).toBe('Софтуерни и интернет технологии');
    expect(asked.get('course')).toBe('2');
    expect(asked.get('group')).toBe('1');
    expect(screen.getByLabelText('Курс')).toHaveTextContent('2');
  });

  it('writes a chosen filter into the address, so the link can be shared', async () => {
    serve();
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    expect(screen.getByText(/Изберете поне един филтър/)).toBeInTheDocument();
    expect(calls(`/api/timetables/${RUN}/sheets`)).toHaveLength(0);

    fireEvent.mouseDown(await screen.findByLabelText('Курс'));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '2' }));

    await waitFor(() => expect(globalThis.location.search).toBe('?course=2'));
    expect(globalThis.location.hash).toBe('#search');
    expect(await screen.findByRole('region', { name: /2 курс група 1$/ })).toBeInTheDocument();
  });

  it('brings the former filter and its sheets with "back" after a changed filter', async () => {
    globalThis.history.replaceState(null, '', '/?course=2#search');
    serve();
    server.routes.set(`GET /api/timetables/${RUN}/filters`, () => json({ ...options, courses: [2, 3] }));
    server.routes.set(`GET /api/timetables/${RUN}/sheets`, (request) => {
      const course = Number(new URL(request.url).searchParams.get('course'));
      return json([{ ...sheet, key: `sit-${course}-1`, course }]);
    });
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    expect(await screen.findByRole('region', { name: /2 курс група 1$/ })).toBeInTheDocument();

    fireEvent.mouseDown(await screen.findByLabelText('Курс'));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '3' }));
    expect(await screen.findByRole('region', { name: /3 курс група 1$/ })).toBeInTheDocument();
    expect(globalThis.location.search).toBe('?course=3');

    globalThis.history.back();
    expect(await screen.findByRole('region', { name: /2 курс група 1$/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /3 курс група 1$/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Курс')).toHaveTextContent('2');
    expect(globalThis.location.search).toBe('?course=2');
  });

  describe('in the history of the browser (#699)', () => {
    const HINT = /Изберете поне един филтър/;
    const search = () => globalThis.location.search;
    const length = () => globalThis.history.length;
    const region = (name: RegExp) => screen.findByRole('region', { name });
    const field = (name: string) => screen.getByRole('combobox', { name });

    /** Opens the page on an entry of its own, so no test reaches an entry of another one. */
    async function open(address = '/#search') {
      globalThis.history.pushState(null, '', address);
      const before = length();
      serve();
      server.routes.set(`GET /api/timetables/${RUN}/filters`, () => json({ ...options, courses: [2, 3], groups: ['1', '2'] }));
      // The name of the sheet says with which filters it was asked for; group 7 stands for no group.
      server.routes.set(`GET /api/timetables/${RUN}/sheets`, (request) => {
        const asked = new URL(request.url).searchParams;
        const course = Number(asked.get('course') ?? 6);
        const group = asked.get('group') ?? '7';
        return json([{ ...sheet, key: `sit-${course}-${group}`, course, group }]);
      });
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      // The options have arrived when nothing loads any more.
      await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
      return before;
    }
    async function choose(label: string, option: string) {
      fireEvent.mouseDown(field(label));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
      await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    }
    const lookUp = (number: string) => {
      fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: number } });
      fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    };

    it('adds one entry for each chosen filter; "back" undoes them one by one and "forward" brings them again', async () => {
      const before = await open();
      await choose('Курс', '2');
      await choose('Група', '1');
      expect(await region(/2 курс група 1$/)).toBeInTheDocument();
      expect(length()).toBe(before + 2);

      globalThis.history.back();
      expect(await region(/2 курс група 7$/)).toBeInTheDocument();
      expect(search()).toBe('?course=2');
      expect(field('Група')).not.toHaveTextContent('1');
      globalThis.history.back();
      expect(await screen.findByText(HINT)).toBeInTheDocument();
      expect(search()).toBe('');
      expect(screen.queryByRole('region', { name: /курс група/ })).not.toBeInTheDocument();

      globalThis.history.forward();
      expect(await region(/2 курс група 7$/)).toBeInTheDocument();
      expect(field('Курс')).toHaveTextContent('2');
      globalThis.history.forward();
      expect(await region(/2 курс група 1$/)).toBeInTheDocument();
      expect(search()).toBe('?course=2&group=1');
      expect(field('Курс')).toHaveTextContent('2');
      expect(field('Група')).toHaveTextContent('1');
      expect(length()).toBe(before + 2);
    });

    it('clears all filters in one entry, and "back" brings all of them again', async () => {
      const before = await open('/?course=2&group=1&teacher=t1#search');
      fireEvent.click(screen.getByRole('button', { name: 'Изчисти филтрите' }));
      expect(await screen.findByText(HINT)).toBeInTheDocument();
      expect(length()).toBe(before + 1);
      expect(search()).toBe('');

      globalThis.history.back();
      expect(await region(/2 курс група 1$/)).toBeInTheDocument();
      expect(search()).toBe('?course=2&group=1&teacher=t1');
      expect(field('Курс')).toHaveTextContent('2');
      expect(field('Група')).toHaveTextContent('1');
      expect(field('Преподавател')).toHaveValue('доц. Иванов');
    });

    it('adds one entry when a filter is cleared with „Всички“', async () => {
      const before = await open('/?course=2&group=1#search');
      await choose('Група', 'Всички');
      expect(await region(/2 курс група 7$/)).toBeInTheDocument();
      expect(length()).toBe(before + 1);
      globalThis.history.back();
      expect(await region(/2 курс група 1$/)).toBeInTheDocument();
    });

    it('adds one entry for a chosen teacher and one for a cleared one', async () => {
      const before = await open();
      await choose('Преподавател', 'доц. Иванов');
      expect(length()).toBe(before + 1);
      expect(search()).toBe('?teacher=t1');
      act(() => field('Преподавател').focus());
      fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
      expect(length()).toBe(before + 2);
      expect(search()).toBe('');

      globalThis.history.back();
      await waitFor(() => expect(field('Преподавател')).toHaveValue('доц. Иванов'));
      globalThis.history.back();
      await waitFor(() => expect(field('Преподавател')).toHaveValue(''));
    });

    it.each([
      ['/', ''],
      ['/#search', ''],
      ['/?course=2&group=1#search', '?course=2&group=1'],
      ['/?course=9&x=1', ''],
      ['/?course=9&x=1&group=1#search', '?group=1'],
    ])('adds no entry when the page opens on %s, and tidies the address', async (address, tidied) => {
      const before = await open(address);
      expect(length()).toBe(before);
      expect(search()).toBe(tidied);
      expect(globalThis.location.hash).toBe('#search');
    });

    it('adds no entry when the value already chosen is chosen again', async () => {
      const before = await open('/?course=2&teacher=t1#search');
      await choose('Курс', '2');
      await choose('Преподавател', 'доц. Иванов');
      expect(length()).toBe(before);
      expect(search()).toBe('?course=2&teacher=t1');
    });

    it('shows the sheets of the former filters after "back" instead of the timetable of a student', async () => {
      const before = await open();
      const student = { ...sheet, key: 'sit-4-5', course: 4, group: '5' };
      server.routes.set('GET /api/students/21621234/timetable', () => json({ timetableId: RUN, subgroup: 'а', sheets: [student] }));
      server.routes.set('GET /api/students/21621234/exams', () => json({ group: 'СИТ', exams: [], calendars: [] }));
      await choose('Курс', '2');
      await choose('Група', '1');
      lookUp('21621234');
      expect(await region(/4 курс група 5$/)).toBeInTheDocument();
      expect(await screen.findByRole('heading', { name: 'Моите изпити' })).toBeInTheDocument();
      expect(length()).toBe(before + 2);
      expect(globalThis.location.href).not.toContain('21621234');

      globalThis.history.back();
      expect(await region(/2 курс група 7$/)).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: /4 курс група 5$/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Моите изпити' })).not.toBeInTheDocument();
      expect(globalThis.location.href).not.toContain('21621234');
    });

    it('removes the message of a failed lookup with "back"', async () => {
      const before = await open();
      await choose('Курс', '2');
      lookUp('000');
      expect(await screen.findByText(NOT_FOUND_NUMBER)).toBeInTheDocument();
      expect(length()).toBe(before + 1);
      expect(search()).toBe('?course=2');

      globalThis.history.back();
      expect(await screen.findByText(HINT)).toBeInTheDocument();
      expect(screen.queryByText(NOT_FOUND_NUMBER)).not.toBeInTheDocument();
      expect(search()).toBe('');
    });
  });

  it('shows the next sheets with „Покажи още“ until all are shown', async () => {
    globalThis.history.replaceState(null, '', '/?course=2#search');
    serve(Array.from({ length: 23 }, (_, i) => ({ ...sheet, key: `sit-2-${i + 1}`, group: String(i + 1) })));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    const groups = () =>
      screen.getAllByRole('region', { name: /^Разпис / }).map((r) => Number(/група (\d+)$/.exec(r.getAttribute('aria-label') ?? '')?.[1]));
    const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

    const next = await screen.findByRole('button', { name: 'Покажи още (13 оставащи)' });
    expect(groups()).toEqual(upTo(10));
    expect(screen.getByRole('status')).toHaveTextContent('Намерени са 23 разписа, показани 10.');
    fireEvent.click(next);
    expect(groups()).toEqual(upTo(20));
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (3 оставащи)' }));
    expect(groups()).toEqual(upTo(23));
    expect(screen.getByRole('status')).toHaveTextContent('Намерени са 23 разписа.');
    expect(screen.queryByRole('button', { name: /Покажи още/ })).not.toBeInTheDocument();
  });

  describe('when the filters change while the sheets load (#519)', () => {
    const BAR = 'Зареждане на разписите';
    const many = (course: number) =>
      Array.from({ length: 23 }, (_, i) => ({ ...sheet, key: `sit-${course}-${i + 1}`, course, group: String(i + 1) }));
    const regions = (course: number) => screen.queryAllByRole('region', { name: new RegExp(`${course} курс група \\d+$`) });

    /** The page opened with course 2; the answers for the sheets of a course come when the test releases them. */
    async function open() {
      globalThis.history.replaceState(null, '', '/?course=2#search');
      serve();
      server.routes.set(`GET /api/timetables/${RUN}/filters`, () => json({ ...options, courses: [2, 3] }));
      const release: Record<string, (response: Response) => void> = {};
      server.routes.set(
        `GET /api/timetables/${RUN}/sheets`,
        (request) =>
          new Promise((resolve) => (release[new URL(request.url).searchParams.get('course') ?? ''] = resolve)),
      );
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      await waitFor(() => expect(release['2']).toBeDefined());
      await waitFor(() => expect(calls('/api/term')).toHaveLength(1));
      return async (course: number, response: Response) => {
        await waitFor(() => expect(release[course]).toBeDefined());
        await act(async () => {
          release[course](response);
          await new Promise((r) => setTimeout(r, 20));
        });
      };
    }
    async function chooseCourse3() {
      fireEvent.mouseDown(await screen.findByLabelText('Курс'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '3' }));
    }

    it('takes the loading bar away with the last filter, and the late answer shows no sheets', async () => {
      const answer = await open();
      expect(screen.getByRole('progressbar', { name: BAR })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Изчисти филтрите' }));
      await waitFor(() => expect(screen.queryByRole('progressbar', { name: BAR })).not.toBeInTheDocument());
      await answer(2, json(many(2)));
      expect(regions(2)).toHaveLength(0);
      expect(screen.queryByRole('progressbar', { name: BAR })).not.toBeInTheDocument();
      expect(screen.getByText(/Изберете поне един филтър/)).toBeInTheDocument();
    });

    it('shows only the sheets of the second filter when the first answers last', async () => {
      const answer = await open();
      await chooseCourse3();
      await answer(3, json(many(3)));
      await answer(2, json(many(2)));
      expect(regions(3)).toHaveLength(10);
      expect(regions(2)).toHaveLength(0);
    });

    it('removes the former sheets at once and starts again at the first ones', async () => {
      const answer = await open();
      await answer(2, json(many(2)));
      fireEvent.click(await screen.findByRole('button', { name: 'Покажи още (13 оставащи)' }));
      expect(regions(2)).toHaveLength(20);
      await chooseCourse3();
      expect(regions(2)).toHaveLength(0);
      expect(screen.getByRole('progressbar', { name: BAR })).toBeInTheDocument();
      await answer(3, json(many(3)));
      expect(regions(3)).toHaveLength(10);
    });

    it('removes the error of the former search at once', async () => {
      const FAILED = /^Разписите не могат да бъдат заредени\./;
      const answer = await open();
      await answer(2, json({ status: 500 }, 500));
      expect(screen.getByText(FAILED)).toBeInTheDocument();
      await chooseCourse3();
      expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: BAR })).toBeInTheDocument();
    });
  });

  it('says clearly when no timetable matches the filters', async () => {
    globalThis.history.replaceState(null, '', '/?group=9#search');
    serve([]);
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    expect(await screen.findByText(NOT_FOUND_FILTERS)).toBeInTheDocument();
  });

  it('shows the timetable by day at phone width', async () => {
    phone(true);
    globalThis.history.replaceState(null, '', '/?course=2#search');
    serve();
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);

    const days = await screen.findByRole('region', { name: /група 1 по дни/ });
    expect(within(days).getByRole('heading', { name: 'Понеделник' })).toBeInTheDocument();
    expect(within(days).getByText('07:15 – 09:00 · Бази от данни (л.)')).toBeInTheDocument();
    expect(within(days).getByText('Няма занятия')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the grid at desktop width', async () => {
    globalThis.history.replaceState(null, '', '/?course=2#search');
    serve();
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /по дни/ })).not.toBeInTheDocument();
  });

  it('only searches published timetables and says when there is none', () => {
    render(<SearchPage runs={[{ ...published, publication: 'DRAFT' }]} grid={DEFAULT_GRID} />);
    expect(numberCard()).toContainElement(
      screen.getByText('Все още няма публикуван разпис. Проверете отново по-късно.'),
    );
    expect(server.calls).toHaveLength(0);
  });

  it('waits for the list of timetables before saying that none is published', () => {
    render(<SearchPage runs={[]} runsLoaded={false} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('progressbar', { name: 'Зареждане на разписите' })).toBeInTheDocument();
    expect(screen.queryByText(/Все още няма публикуван разпис/)).not.toBeInTheDocument();
  });

  it('gives each sheet its own calendar, also when calendars share a name', async () => {
    // The English group and the weeks of a part-time cohort get calendars with the same name.
    const same = (key: string) => ({ key, name: 'СИТ, 2 курс, група 1', kind: 'GROUP', url: `/api/calendars/${key}` });
    const english = { ...sheet, key: 'sit-2-1-en', language: 'ENGLISH' };
    const week1 = { ...sheet, key: 'sit-2-1/1' };
    const week2 = { ...sheet, key: 'sit-2-1/2' };
    globalThis.history.replaceState(null, '', '/?course=2#search');
    serve(
      [sheet, english, week1, week2],
      [same('group-0428ad8d3ffbaeab'), same('group-d3fd8d7c5d5e760e'), same('group-bf12ae67a39df719'), calendar],
    );
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);

    await screen.findByDisplayValue('http://localhost:3000/api/calendars/group-703c63fa1abddef7');
    const addresses = screen.getAllByDisplayValue(/\/api\/calendars\//).map((input) => (input as HTMLInputElement).value);
    expect(addresses).toEqual([
      'http://localhost:3000/api/calendars/group-703c63fa1abddef7',
      'http://localhost:3000/api/calendars/group-bf12ae67a39df719',
      'http://localhost:3000/api/calendars/group-d3fd8d7c5d5e760e',
      'http://localhost:3000/api/calendars/group-0428ad8d3ffbaeab',
    ]);
  });

  it('shows the error when the timetables cannot be loaded', () => {
    render(<SearchPage runs={[]} grid={DEFAULT_GRID} loadError="Няма връзка със сървъра." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Разписите не могат да бъдат заредени.');
    expect(numberCard()).toContainElement(screen.getByRole('alert'));
    expect(screen.queryByText(/Все още няма публикуван разпис/)).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('says once that the calendar addresses could not be loaded and still shows the timetables', async () => {
    globalThis.history.replaceState(null, '', '/?course=2#search');
    serve([sheet, { ...sheet, key: 'sit-2-2', group: '2' }]);
    server.routes.set(`GET /api/timetables/${RUN}/calendars`, () => json({}, 500));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    // Exactly one message, although two timetables miss their calendar.
    const message = await screen.findByText(/^Адресите на календарите не могат да бъдат заредени\. Сървърът не успя/);
    expect(filterCard()).toContainElement(message);
    expect(screen.getAllByRole('table')).toHaveLength(2);
  });

  it('says beside the faculty number that the calendar address could not be loaded', async () => {
    serve();
    server.routes.set(`GET /api/timetables/${RUN}/calendars`, () => json({}, 500));
    server.routes.set('GET /api/students/1/timetable', () => json({ timetableId: RUN, subgroup: 'а', sheets: [sheet] }));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
    expect(numberCard()).toContainElement(await screen.findByText(/^Адресите на календарите не могат да бъдат заредени/));
  });

  it('shows a loading bar until the filters come and says what failed when they do not', async () => {
    serve();
    let release: (r: Response) => void = () => undefined;
    server.routes.set(`GET /api/timetables/${RUN}/filters`, () => new Promise<Response>((resolve) => (release = resolve)));
    render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('progressbar', { name: 'Зареждане на разписите' })).toBeInTheDocument();
    await waitFor(() => expect(calls(`/api/timetables/${RUN}/filters`)).toHaveLength(1));
    release(json({}, 500));
    expect(filterCard()).toContainElement(await screen.findByText(/^Филтрите не могат да бъдат обновени\. Сървърът не успя/));
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  describe('the week of a teacher (#553)', () => {
    const week = () => screen.findByRole('region', { name: 'Седмицата на преподавателя' });
    const noWeek = () => expect(screen.queryByRole('region', { name: 'Седмицата на преподавателя' })).not.toBeInTheDocument();
    const second = { ...sheet, key: 'sit-2-2', group: '2' };

    it.each([
      ['phone', true],
      ['desktop', false],
    ])('stands above the group sheets at %s width, a shared lecture once with its groups', async (_, narrow) => {
      phone(narrow);
      globalThis.history.replaceState(null, '', '/?teacher=t1#search');
      serve([sheet, second]);
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);

      const list = await week();
      expect(within(list).getAllByRole('listitem')).toHaveLength(1);
      expect(list).toHaveTextContent('07:15 – 09:00 · Бази от данни (л.)');
      expect(list).toHaveTextContent('СИТ, 2 курс: група 1, група 2');
      expect(within(list).queryByText(/всички избрани филтри/)).not.toBeInTheDocument();
      const heading = screen.getByRole('heading', { level: 2, name: 'Разписи по групи' });
      expect(list.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      const sheets = screen.getAllByRole('region', { name: /^Разпис Софтуерни/ });
      expect(sheets).toHaveLength(2);
      expect(heading.compareDocumentPosition(sheets[0])).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('holds only the classes of the sheets found when another filter is chosen', async () => {
      globalThis.history.replaceState(null, '', '/?teacher=t1#search');
      serve([sheet, second]);
      server.routes.set(`GET /api/timetables/${RUN}/sheets`, (request) =>
        json(new URL(request.url).searchParams.get('group') === '1' ? [sheet] : [sheet, second]),
      );
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      expect(await week()).toHaveTextContent('група 2');

      fireEvent.mouseDown(screen.getByLabelText('Група'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '1' }));
      await screen.findByText(/всички избрани филтри/);
      expect(await week()).toHaveTextContent('СИТ, 2 курс: група 1');
      expect(await week()).not.toHaveTextContent('група 2');
    });

    it('is not shown without a teacher', async () => {
      globalThis.history.replaceState(null, '', '/?course=2#search');
      serve();
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      expect(await screen.findByText('Намерен е 1 разпис.')).toBeInTheDocument();
      noWeek();
      expect(screen.queryByText('Разписи по групи')).not.toBeInTheDocument();
    });

    it('goes away after a lookup by faculty number', async () => {
      globalThis.history.replaceState(null, '', '/?teacher=t1#search');
      serve();
      server.routes.set('GET /api/students/1/timetable', () => json({ timetableId: RUN, subgroup: 'а', sheets: [sheet] }));
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      await week();
      fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
      expect(await screen.findByText(/за вашата подгрупа/)).toBeInTheDocument();
      noWeek();
      expect(screen.queryByText('Разписи по групи')).not.toBeInTheDocument();
    });
  });

  describe('this week (#483)', () => {
    const term = {
      termStartDate: '2026-09-14',
      teachingWeeks: 15,
      nonTeachingDays: [{ name: 'Ден на народните будители', firstDay: '2026-11-02', lastDay: null }],
    };
    const weeks = (last: number) => Array.from({ length: last }, (_, i) => i + 1);
    const [every] = sheet.entries;
    const weekly = {
      ...sheet,
      entries: [
        { ...every, weekNumbers: weeks(15) },
        { ...every, lessonId: 'l2', day: 'TUESDAY', subject: 'Логика', subjectShort: 'ЛОГ', weeks: 'седм. 1-7', weekNumbers: weeks(7) },
      ],
      days: [
        sheet.days[0],
        { day: 'TUESDAY', label: 'вторник', rows: [{ subgroup: 'а', cells: [{ startHour: 1, colSpan: 2, rowSpan: 1, entries: [1], shaded: false }] }] },
      ],
    };
    const open = (today: string, search = 'course=2', answer: Handler = () => json(term), clock: Parameters<typeof vi.useFakeTimers>[0] = { toFake: ['Date'] }) => {
      vi.useFakeTimers({ ...clock, now: new Date(`${today}T00:30:00`) });
      globalThis.history.replaceState(null, '', `/?${search}#search`);
      serve([weekly]);
      server.routes.set('GET /api/term', answer);
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    };
    const group = () => screen.findByRole('region', { name: /^Разпис .* група 1/ });
    const next = () => fireEvent.click(screen.getByRole('button', { name: 'Следваща седмица' }));
    const toggle = () => fireEvent.click(screen.getByRole('switch', { name: 'Цял семестър' }));
    afterEach(() => vi.useRealTimers());

    it.each([
      ['in the term', '2026-10-14', 'Седмица 5 (нечетна) · 12.10–18.10.2026'],
      ['before the term', '2026-08-20', 'Седмица 1 (нечетна) · 14.09–20.09.2026'],
      ['after the last week', '2027-02-10', 'Седмица 15 (нечетна) · 21.12–27.12.2026'],
    ])('opens on the right week %s, also without a filter', async (_, today, label) => {
      open(today, '');
      expect(await screen.findByText(label)).toBeInTheDocument();
      expect(calls('/api/term')).toHaveLength(1);
    });

    it.each([
      ['phone', true, 'Бази от данни', 'Логика'],
      ['desktop', false, 'БД', 'ЛОГ'],
    ])('leaves out the classes of other weeks at %s width and brings all back with the whole term', async (_, narrow, all, half) => {
      phone(narrow);
      open('2026-10-28');
      await screen.findByText(/^Седмица 7 /);
      expect(await group()).toHaveTextContent(half);
      expect(await group()).toHaveTextContent(all);

      next();
      next();
      expect(screen.getByText('Седмица 9 (нечетна) · 09.11–15.11.2026')).toBeInTheDocument();
      expect(await group()).not.toHaveTextContent(half);
      expect(await group()).toHaveTextContent(all);
      expect(await group()).toHaveTextContent(/понеделник, 09\.11/i);
      expect(screen.getByRole('status')).toHaveTextContent('Намерен е 1 разпис.');

      toggle();
      expect(await group()).toHaveTextContent(half);
      expect(await group()).toHaveTextContent(all);
      expect(await group()).not.toHaveTextContent('09.11');

      toggle();
      expect(screen.getByText(/^Седмица 9 /)).toBeInTheDocument();
      expect(await group()).not.toHaveTextContent(half);
    });

    it.each([
      ['phone', true, 'Бази от данни'],
      ['desktop', false, 'БД'],
    ])('names the holiday instead of the classes of its day at %s width', async (_, narrow, subject) => {
      phone(narrow);
      open('2026-11-04');
      await screen.findByText(/^Седмица 8 /);
      expect(await group()).toHaveTextContent('Неучебен ден: Ден на народните будители');
      expect(await group()).not.toHaveTextContent(subject);
    });

    it('shows the same week in the list of a teacher, below the switcher', async () => {
      open('2026-11-11', 'teacher=t1');
      const label = await screen.findByText(/^Седмица 9 /);
      const list = await screen.findByRole('region', { name: 'Седмицата на преподавателя' });
      expect(label.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(list).toHaveTextContent('Понеделник, 09.11');
      expect(list).toHaveTextContent('Бази от данни');
      expect(list).not.toHaveTextContent('Логика');
      toggle();
      expect(list).toHaveTextContent('Логика');
    });

    it('holds the place of the switcher and shows no sheet until the term answers', async () => {
      let answer: (r: Response) => void = () => undefined;
      open('2026-11-11', 'course=2', () => new Promise<Response>((resolve) => { answer = resolve; }));
      await waitFor(() => expect(calls('/api/term')).toHaveLength(1));
      await waitFor(() => expect(calls(`/api/timetables/${RUN}/sheets`)).toHaveLength(1));
      expect(await screen.findByRole('switch', { name: 'Цял семестър' })).toBeDisabled();
      expect(screen.getByRole('progressbar', { name: 'Зареждане на разписите' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: /^Разпис / })).not.toBeInTheDocument();
      answer(json(term));
      expect(await group()).not.toHaveTextContent('ЛОГ');
      expect(screen.getByText(/^Седмица 9 /)).toBeInTheDocument();
    });

    it('shows the whole term after the time limit, and a later answer changes nothing', async () => {
      let answer: (r: Response) => void = () => undefined;
      open('2026-11-11', 'course=2', () => new Promise<Response>((resolve) => { answer = resolve; }), { shouldAdvanceTime: true });
      // The clock of the test passes the limit, so nobody waits for it (#1012); it starts when the page is drawn.
      await waitFor(() => expect(calls(`/api/timetables/${RUN}/sheets`)).toHaveLength(1));
      expect(await screen.findByRole('switch')).toBeDisabled();
      act(() => void vi.advanceTimersByTime(TERM_LIMIT_MS - 1000));
      expect(screen.getByRole('switch')).toBeDisabled();
      expect(screen.queryByRole('region', { name: /^Разпис / })).not.toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(1000));
      expect(await screen.findByRole('region', { name: /^Разпис / })).toHaveTextContent('ЛОГ');
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      answer(json(term));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      expect(await group()).toHaveTextContent('ЛОГ');
    });

    it('brings a timetable found by number into view once the term is there', async () => {
      let answer: (r: Response) => void = () => undefined;
      open('2026-11-11', '', () => new Promise<Response>((resolve) => { answer = resolve; }));
      server.routes.set('GET /api/students/21621234/timetable', () => json({ timetableId: RUN, subgroup: 'а', sheets: [weekly] }));
      fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '21621234' } });
      fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
      await waitFor(() => expect(calls('/api/students/21621234/timetable')).toHaveLength(1));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      answer(json(term));
      expect(await screen.findByRole('status')).toHaveTextContent('Намерен е 1 разпис');
      await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
    });

    it('shows the whole term without a switcher or a message when the term cannot be loaded', async () => {
      open('2026-11-11', 'course=2', () => json({ status: 500 }, 500));
      expect(await group()).toHaveTextContent('ЛОГ');
      await waitFor(() => expect(calls('/api/term')).toHaveLength(1));
      expect(await group()).toHaveTextContent('БД');
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Следваща седмица' })).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('when it was published and what moved (#895)', () => {
    const run: TimetableStatus = { ...published, publishedAt: '2026-10-12T10:00:00Z', replacedTimetableId: '33333333-3333-3333-3333-333333333333' };
    const [lesson] = sheet.entries;
    const earlier = { day: 'FRIDAY', startHour: 3, room: '202 ТВ' };
    /** One sheet per list of ids; those that start with "m" have moved. */
    const sheetsOf = (...lessons: string[][]): Sheet[] =>
      lessons.map((ids, i) => ({
        ...sheet,
        key: `s${i}`,
        entries: ids.map((lessonId) => ({ ...lesson, lessonId, weekNumbers: [1], ...(lessonId.startsWith('m') && { earlier }) })),
      }));
    const line = () => screen.queryByText(/^Публикуван на/);
    const COMPARED = 'спрямо предишния публикуван разпис.';
    async function search(address: string, sheets: Sheet[], runs = [run]) {
      globalThis.history.replaceState(null, '', address);
      serve(sheets);
      render(<SearchPage runs={runs} grid={DEFAULT_GRID} />);
      return screen.findByRole('status');
    }

    it('counts a class of two sheets once, directly below the count of the sheets', async () => {
      const count = await search('/?course=2#search', sheetsOf(['m1', 'same'], ['m1', 'm2']));
      expect(count).toHaveTextContent('Намерени са 2 разписа.');
      expect(line()).toHaveTextContent(`Публикуван на 12.10.2026 г. 2 преместени занятия ${COMPARED}`);
      expect(count.nextElementSibling).toBe(line());
      expect(screen.getAllByText(/променено: беше петък, 9:15, зала 202 ТВ/).length).toBeGreaterThan(0);
    });

    it('writes one class in the singular', async () => {
      await search('/?course=2#search', sheetsOf(['m1']));
      expect(line()).toHaveTextContent(`Публикуван на 12.10.2026 г. 1 преместено занятие ${COMPARED}`);
    });

    it('says that none of the classes found has moved', async () => {
      await search('/?course=2#search', sheetsOf(['same']));
      expect(line()).toHaveTextContent(`Публикуван на 12.10.2026 г. Няма преместени занятия ${COMPARED}`);
      expect(screen.queryByText(/Няма промени/)).not.toBeInTheDocument();
    });

    it('shows only the date when there is nothing to compare with', async () => {
      await search('/?course=2#search', sheetsOf(['same']), [{ ...run, replacedTimetableId: undefined }]);
      expect(line()?.textContent).toBe('Публикуван на 12.10.2026 г.');
    });

    it('counts the sheets behind „Покажи още“, and the same in every week and in the whole term', async () => {
      server.routes.set('GET /api/term', () => json({ termStartDate: '2026-09-14', teachingWeeks: 15, nonTeachingDays: [] }));
      await search('/?course=2#search', sheetsOf(...Array.from({ length: 12 }, (_, i) => [`m${i}`])));
      const text = `Публикуван на 12.10.2026 г. 12 преместени занятия ${COMPARED}`;
      expect(line()).toHaveTextContent(text);
      const [back, next] = ['Предишна седмица', 'Следваща седмица'].map((name) => screen.getByRole<HTMLButtonElement>('button', { name }));
      fireEvent.click(back.disabled ? next : back);
      expect(line()).toHaveTextContent(text);
      fireEvent.click(screen.getByRole('switch', { name: 'Цял семестър' }));
      expect(line()).toHaveTextContent(text);
      fireEvent.click(screen.getByRole('button', { name: /Покажи още/ }));
      expect(line()).toHaveTextContent(text);
    });

    it('stands above the week of a chosen teacher, once', async () => {
      await search('/?teacher=t1#search', sheetsOf(['m1']));
      expect(screen.getAllByText(/^Публикуван на/)).toHaveLength(1);
      expect(line()?.nextElementSibling).toBe(screen.getByRole('region', { name: 'Седмицата на преподавателя' }));
    });

    it('is not shown without sheets', async () => {
      globalThis.history.replaceState(null, '', '/?course=2#search');
      serve([]);
      render(<SearchPage runs={[run]} grid={DEFAULT_GRID} />);
      expect(await screen.findByText(NOT_FOUND_FILTERS)).toBeInTheDocument();
      expect(line()).not.toBeInTheDocument();
    });

    describe('after a lookup by faculty number', () => {
      const OTHER = '44444444-4444-4444-4444-444444444444';
      async function lookUp(runs: TimetableStatus[]) {
        serve();
        server.routes.set('GET /api/students/21621234/timetable', () => json({ timetableId: OTHER, subgroup: 'а', sheets: sheetsOf(['m1', 'same']) }));
        render(<SearchPage runs={runs} grid={DEFAULT_GRID} />);
        fireEvent.change(screen.getByLabelText('Факултетен номер'), { target: { value: '21621234' } });
        fireEvent.click(screen.getByRole('button', { name: 'Покажи разписа' }));
        const count = await screen.findByRole('status');
        await waitFor(() => expect(count).toHaveFocus());
      }

      it('belongs to the timetable of the student, and the focus stays on the count', async () => {
        await lookUp([run, { ...run, id: OTHER, publishedAt: '2026-09-20T10:00:00Z' }]);
        expect(line()).toHaveTextContent(`Публикуван на 20.09.2026 г. 1 преместено занятие ${COMPARED}`);
      });

      it('is left out when that timetable is not in the list, and the class keeps its text', async () => {
        await lookUp([run]);
        expect(line()).not.toBeInTheDocument();
        expect(screen.getByText(/променено: беше петък/)).toBeInTheDocument();
      });
    });
  });

  describe('the note about the departments of the data (#498)', () => {
    const SIT = 'Софтуерни и интернет технологии';
    const filters = `/api/timetables/${RUN}/filters`;
    const whole = () => calls(filters).filter((c) => new URL(c.url).search === '');
    /** Answers `/filters` with these departments, and with „Математика“ once a filter is chosen. */
    const serveDepartments = (departments: string[]) => {
      serve();
      server.routes.set(`GET ${filters}`, (r) =>
        json({ ...options, departments: new URL(r.url).search ? ['Математика'] : departments }),
      );
    };
    const open = () => render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    const filtersLoaded = () => waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());

    it('names the only department in one note above the filters', async () => {
      serveDepartments([SIT]);
      open();
      const note = await screen.findByRole('note');
      expect(note).toHaveTextContent(/само занятията .* „Софтуерни и интернет технологии“/);
      expect(filterCard()).toContainElement(note);
      expect(note.compareDocumentPosition(screen.getByLabelText('Специалност'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('names three departments', async () => {
      serveDepartments(['А', 'Б', 'В']);
      open();
      expect(await screen.findByRole('note')).toHaveTextContent('от катедрите „А“, „Б“ и „В“.');
    });

    it.each([
      ['no department', []],
      ['six departments', ['А', 'Б', 'В', 'Г', 'Д', 'Е']],
    ])('shows no note for %s', async (_, departments) => {
      serveDepartments(departments);
      open();
      await filtersLoaded();
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });

    it('keeps the note and asks no second time when a filter is chosen', async () => {
      serveDepartments([SIT]);
      open();
      const text = (await screen.findByRole('note')).textContent;
      fireEvent.mouseDown(screen.getByLabelText('Курс'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '2' }));
      await screen.findByText('Намерен е 1 разпис.');
      await waitFor(() => expect(calls(filters)).toHaveLength(2));
      expect(screen.getByRole('note')).toHaveTextContent(text);
      expect(whole()).toHaveLength(1);
    });

    it('asks once for the whole timetable when a shared link opens with a filter', async () => {
      globalThis.history.replaceState(null, '', '/?course=2#search');
      serveDepartments([SIT]);
      open();
      expect(await screen.findByRole('note')).toHaveTextContent(SIT);
      expect(calls(filters)).toHaveLength(2);
      expect(whole()).toHaveLength(1);
    });

    it('shows one error and no note when the call fails', async () => {
      serve();
      server.routes.set(`GET ${filters}`, () => json({}, 500));
      open();
      expect(await screen.findAllByText(/^Филтрите не могат да бъдат обновени/)).toHaveLength(1);
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });

    it('finds the timetable without an error when only the call for the whole timetable fails', async () => {
      globalThis.history.replaceState(null, '', '/?course=2#search');
      serve();
      server.routes.set(`GET ${filters}`, (r) => (new URL(r.url).search ? json(options) : json({}, 500)));
      open();
      await screen.findByText('Намерен е 1 разпис.');
      await waitFor(() => expect(whole()).toHaveLength(1));
      await filtersLoaded();
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('the hint of a select narrowed by other filters (#499)', () => {
    const filters = `/api/timetables/${RUN}/filters`;
    const teachers = [...options.teachers, { id: 't2', name: 'доц. Петров' }];
    const HINT = 'Показани са 1 от 4 — ограничени от другите филтри';
    const course = () => screen.getByRole('combobox', { name: 'Курс' });
    /** Opens the page with a specialty chosen; `whole` answers `/filters` without a filter. */
    const open = (whole: Handler) => {
      globalThis.history.replaceState(null, '', `/?specialty=${encodeURIComponent(options.specialties[0])}#search`);
      serve();
      server.routes.set(`GET ${filters}`, (r) => (new URL(r.url).search ? json(options) : whole(r)));
      return render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    };

    it('is linked to the select and the teacher, passes axe and goes with the filters', async () => {
      const { container } = open(() => json({ ...options, teachers, courses: [1, 2, 3, 4], specialties: ['А', 'Б'] }));
      await waitFor(() => expect(course()).toHaveAccessibleDescription(HINT));
      expect(screen.getByLabelText('Преподавател')).toHaveAccessibleDescription(/^Показани са 1 от 2 /);
      expect(screen.getAllByText(/^Показани са/)).toHaveLength(2);
      const result = await axe.run(container, {
        rules: { 'color-contrast': { enabled: false }, 'link-in-text-block': { enabled: false } },
      });
      expect(result.violations.map((v) => v.id)).toEqual([]);

      fireEvent.click(screen.getByRole('button', { name: 'Изчисти филтрите' }));
      await waitFor(() => expect(screen.queryByText(/^Показани са/)).not.toBeInTheDocument());
    });

    it.each<[string, Handler]>([
      ['still loads', () => new Promise<Response>(() => undefined)],
      ['failed', () => json({}, 500)],
    ])('is not shown while the answer for the whole timetable %s, and the select works', async (_, whole) => {
      open(whole);
      await screen.findByText('Намерен е 1 разпис.');
      fireEvent.mouseDown(course());
      const list = await screen.findByRole('listbox');
      await waitFor(() => expect(within(list).getByRole('option', { name: '2' })).toBeInTheDocument());
      expect(screen.queryByText(/^Показани са/)).not.toBeInTheDocument();
      fireEvent.click(within(list).getByRole('option', { name: '2' }));
      await waitFor(() => expect(globalThis.location.search).toContain('course=2'));
    });
  });

  describe('a chosen teacher that the other filters rule out (#555)', () => {
    const filters = `GET /api/timetables/${RUN}/filters`;
    const field = () => screen.getByRole('combobox', { name: 'Преподавател' });
    const without = { ...options, teachers: [], courses: [2, 3], groups: ['7'] };
    const asksFor = (r: Request, key: string) => new URL(r.url).searchParams.get(key);
    async function chooseCourse(course: string) {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Курс' }));
      fireEvent.click(await within(await screen.findByRole('listbox')).findByRole('option', { name: course }));
    }

    /** Waits until the page has drawn the answer without the teacher: only that one offers group 7. */
    async function laterAnswer() {
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Група' }));
      const list = await screen.findByRole('listbox');
      fireEvent.keyDown(await within(list).findByRole('option', { name: '7' }), { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    }

    it('stays shown by name when a later answer leaves them out', async () => {
      serve();
      server.routes.set(filters, (r) => json(asksFor(r, 'course') ? without : { ...options, courses: [2, 3] }));
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      fireEvent.mouseDown(field());
      fireEvent.click(await screen.findByRole('option', { name: 'доц. Иванов' }));
      await waitFor(() => expect(globalThis.location.search).toBe('?teacher=t1'));

      await chooseCourse('3');
      await laterAnswer();
      expect(field()).toHaveValue('доц. Иванов');
      expect(globalThis.location.search).toBe('?course=3&teacher=t1');
    });

    it('keeps the name of a teacher from a link when the answer for the whole timetable failed', async () => {
      globalThis.history.replaceState(null, '', '/?teacher=t1#search');
      serve();
      server.routes.set(filters, (r) => {
        if (!new URL(r.url).search) return json({}, 500);
        return json(asksFor(r, 'course') ? without : { ...options, courses: [2, 3] });
      });
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      await waitFor(() => expect(field()).toHaveValue('доц. Иванов'));

      await chooseCourse('3');
      await laterAnswer();
      expect(field()).toHaveValue('доц. Иванов');
    });

    it('takes the name of a teacher from a link out of the answer for the whole timetable', async () => {
      globalThis.history.replaceState(null, '', '/?teacher=t1&course=2#search');
      serve([]);
      server.routes.set(filters, (r) => json(new URL(r.url).search ? without : options));
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      await waitFor(() => expect(field()).toHaveValue('доц. Иванов'));
    });

    it('is shown as chosen when no answer names them, and clearing the field searches again without them', async () => {
      globalThis.history.replaceState(null, '', '/?teacher=t9&course=2#search');
      serve();
      server.routes.set(filters, () => json(without));
      server.routes.set(`GET /api/timetables/${RUN}/sheets`, (r) => json(asksFor(r, 'teacher') ? [] : [sheet]));
      render(
        <ThemeProvider theme={theme}>
          <SearchPage runs={[published]} grid={DEFAULT_GRID} />
        </ThemeProvider>,
      );
      expect(await screen.findByText(NOT_FOUND_FILTERS)).toBeInTheDocument();
      expect(field()).toHaveValue('Избран преподавател');

      // The clear button is there once the field has the focus or the pointer.
      act(() => field().focus());
      fireEvent.click(screen.getByRole('button', { name: 'Изчисти' }));
      expect(await screen.findByRole('region', { name: /2 курс група 1$/ })).toBeInTheDocument();
      expect(globalThis.location.search).toBe('?course=2');
      expect(field()).toHaveValue('');
      const last = calls(`/api/timetables/${RUN}/sheets`).at(-1)!;
      expect(asksFor(last, 'teacher')).toBeNull();
      expect(asksFor(last, 'course')).toBe('2');
    });

    it('gets the name from a later answer, also while the field has the focus', async () => {
      globalThis.history.replaceState(null, '', '/?teacher=t9&course=2#search');
      serve();
      server.routes.set(filters, (r) =>
        json(asksFor(r, 'course') === '3' ? { ...without, teachers: [{ id: 't9', name: 'доц. Петров' }] } : without),
      );
      render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
      await screen.findByText('Намерен е 1 разпис.');
      expect(field()).toHaveValue('Избран преподавател');

      await chooseCourse('3');
      act(() => field().focus());
      await waitFor(() => expect(field()).toHaveValue('доц. Петров'));
    });
  });

  // jsdom cannot compute colours, so the contrast rules run only in a browser (axe-core README).
  it.each([
    ['phone', 'a course', true, 'course=2'],
    ['desktop', 'a course', false, 'course=2'],
    ['phone', 'a teacher', true, 'teacher=t1'],
    ['desktop', 'a teacher', false, 'teacher=t1'],
  ])('has no serious accessibility problems at %s width with %s chosen', async (_width, _filter, narrow, search) => {
    phone(narrow);
    globalThis.history.replaceState(null, '', `/?${search}#search`);
    serve();
    server.routes.set(`GET /api/timetables/${RUN}/filters`, () =>
      json({ ...options, departments: ['Софтуерни и интернет технологии'] }),
    );
    const { container } = render(<SearchPage runs={[published]} grid={DEFAULT_GRID} />);
    await screen.findByDisplayValue('http://localhost:3000/api/calendars/group-703c63fa1abddef7');
    expect(await screen.findByRole('note', { name: 'Обхват на данните' })).toBeInTheDocument();

    const result = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, 'link-in-text-block': { enabled: false } },
    });
    const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
});
