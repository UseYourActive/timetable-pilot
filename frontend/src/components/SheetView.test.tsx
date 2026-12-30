import { act, render, screen, within } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sheet } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import type { TeachingWeek } from '../lib/teachingWeek';
import { theme } from '../theme';
import { SheetView } from './SheetView';

const emptyRow = (subgroup: string, from: number) => ({
  subgroup,
  cells: Array.from({ length: 14 - from }, (_, i) => ({
    startHour: from + i,
    colSpan: 1,
    rowSpan: 1,
    entries: [],
    shaded: false,
  })),
});

const sheet: Sheet = {
  key: 'k',
  academicYear: '2026/2027',
  semester: 'ЗИМЕН',
  course: 3,
  courseRoman: 'III',
  stream: '',
  specialty: 'Софтуерни и интернет технологии',
  specialtyShort: 'СИТ',
  group: '1',
  language: 'BULGARIAN',
  subgroups: ['а', 'б'],
  entries: [
    {
      lessonId: 'lecture', day: 'MONDAY', startHour: 1, hours: 2, subgroup: '*', type: 'LECTURE',
      typeLabel: 'л.', subject: 'Програмни среди', subjectShort: 'ПС', teacher: 'Р. Радков',
      teacherId: 't', room: '608 Е', weeks: '', parity: 'EVERY',
    },
    {
      lessonId: 'lab', day: 'MONDAY', startHour: 3, hours: 2, subgroup: 'б', type: 'LAB',
      typeLabel: 'л.у.', subject: 'Програмни среди', subjectShort: 'ПС', teacher: 'Р. Радков',
      teacherId: 't', room: '404 ТВ', weeks: 'четна седм.', parity: 'EVEN',
    },
  ],
  days: [
    {
      day: 'MONDAY',
      label: 'понеделник',
      rows: [
        {
          subgroup: 'а',
          cells: [{ startHour: 1, colSpan: 2, rowSpan: 2, entries: [0], shaded: false }, ...emptyRow('а', 3).cells],
        },
        {
          subgroup: 'б',
          cells: [
            { startHour: 3, colSpan: 2, rowSpan: 1, entries: [1], shaded: true },
            ...emptyRow('б', 5).cells,
          ],
        },
      ],
    },
  ],
  electives: ['к.пр. Web програмиране - 408ТВ'],
  notes: ['Занятията, провеждани през четна седмица, са в сив цвят.'],
};

describe('SheetView', () => {
  it('looks the same under the theme of the client as under the theme before it (#215)', () => {
    // The theme before #215: Material UI defaults with only the primary colour set.
    const before = createTheme({ palette: { primary: { main: '#1f3a68' } } });
    const html = (t: typeof theme) =>
      render(
        <ThemeProvider theme={t}>
          <SheetView sheet={sheet} grid={DEFAULT_GRID} />
        </ThemeProvider>,
      ).container.innerHTML;
    const styles = () => [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
    const withBefore = html(before);
    const stylesBefore = styles();
    const withTheme = html(theme);
    // Emotion names a class after its styles, so the same class means the same look.
    expect(withTheme).toBe(withBefore);
    expect(styles()).toBe(stylesBefore);
    expect(stylesBefore).toContain('Times New Roman');
  });


  it('shows the room in the header and the groups in the cells of a room sheet (#185)', () => {
    const roomSheet: Sheet = {
      ...sheet,
      course: 0, courseRoman: '', specialty: '', specialtyShort: '', group: '', language: '', subgroups: [], electives: [],
      entries: [
        { ...sheet.entries[0], groups: 'СИТ 3 к. гр. 1 а,б; СИТ 3 к. гр. 2 а' },
        { ...sheet.entries[1], subgroup: '*', groups: 'СИТ 3 к. гр. 1 б' },
      ],
      room: { id: '608 Е', type: 'LECTURE_HALL', capacity: 150, occupancy: 4 },
    };
    render(<SheetView sheet={roomSheet} grid={DEFAULT_GRID} />);
    const view = within(screen.getByRole('region', { name: 'Разпис на зала 608 Е' }));
    for (const text of ['зала', 'вид', 'места', 'заетост', '608 Е', 'лекционна зала', '150', '4,0 %']) {
      expect(view.getByText(text)).toBeInTheDocument();
    }
    for (const text of ['курс', 'поток', 'спец.', 'група']) expect(view.queryByText(text)).not.toBeInTheDocument();
    expect(view.getByText('л. ПС')).toBeInTheDocument();
    expect(view.getByText('СИТ 3 к. гр. 1 а,б; СИТ 3 к. гр. 2 а')).toBeInTheDocument();
    expect(view.getByText('(четна седм.) л.у. ПС')).toBeInTheDocument();
    expect(view.getByText('СИТ 3 к. гр. 1 б')).toBeInTheDocument();
    expect(view.getAllByText('Р. Радков')).toHaveLength(2);
  });

  it('renders the official header', () => {
    render(<SheetView sheet={sheet} grid={DEFAULT_GRID} />);
    expect(screen.getByText('РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ')).toBeInTheDocument();
    expect(screen.getByText('2026/2027')).toBeInTheDocument();
    expect(screen.getByText('III')).toBeInTheDocument();
    expect(screen.getByText('СИТ')).toBeInTheDocument();
    expect(screen.getByText('ден/час')).toBeInTheDocument();
  });

  it('spans lectures over both subgroup rows and shades even weeks', () => {
    const { container } = render(<SheetView sheet={sheet} grid={DEFAULT_GRID} />);
    const lecture = screen.getByText('л. ПС').closest('td')!;
    expect(lecture).toHaveAttribute('rowspan', '2');
    expect(lecture).toHaveAttribute('colspan', '2');
    expect(within(lecture).getByText('Р. Радков')).toBeInTheDocument();
    expect(within(lecture).getByText('608 Е')).toBeInTheDocument();
    const lab = screen.getByText('(четна седм.) б) л.у. ПС - 404 ТВ').closest('td')!;
    expect(lab).toHaveAttribute('data-shaded', 'true');
    expect(container.querySelectorAll('td[data-shaded]')).toHaveLength(1);
  });

  it('lists course projects and notes under the grid', () => {
    render(<SheetView sheet={sheet} grid={DEFAULT_GRID} />);
    expect(screen.getByText(/к.пр. Web програмиране/)).toBeInTheDocument();
    expect(screen.getByText(/четна седмица, са в сив цвят/)).toBeInTheDocument();
  });

  it('labels a part-time sheet as the official one: break 13:15–14:00, no stream', () => {
    const partTime: Sheet = {
      ...sheet,
      specialtyShort: 'ИМ',
      days: [{ ...sheet.days[0], label: '31.08.2026 г.', date: '2026-08-31' }],
    };
    const { container } = render(<SheetView sheet={partTime} grid={DEFAULT_GRID} />);
    const headers = Array.from(container.querySelectorAll('th.hour')).map((th) => th.textContent);
    expect(headers).toContain('1215 - 1300');
    expect(headers).toContain('1315 - 1400');
    expect(headers).not.toContain('1330 - 1415');
    expect(screen.queryByText('поток')).not.toBeInTheDocument();
    expect(screen.queryByText('—')).not.toBeInTheDocument();
    expect(screen.getByText('ИМ')).toHaveAttribute('colspan', '2');
  });

  it('keeps the weekly labels and the stream on a weekly sheet', () => {
    const { container } = render(<SheetView sheet={sheet} grid={DEFAULT_GRID} />);
    const headers = Array.from(container.querySelectorAll('th.hour')).map((th) => th.textContent);
    expect(headers).toContain('1330 - 1415');
    expect(screen.getByText('поток')).toBeInTheDocument();
  });

  it('marks English-taught groups', () => {
    render(<SheetView sheet={{ ...sheet, language: 'ENGLISH', stream: 'VI' }} grid={DEFAULT_GRID} />);
    expect(screen.getByText('СИТ (ENGLISH)')).toBeInTheDocument();
    expect(screen.getByText('VI')).toBeInTheDocument();
  });
});

describe('SheetView with pinned classes (#558)', () => {
  const pinned: Sheet = { ...sheet, entries: sheet.entries.map((e, i) => (i === 0 ? { ...e, pinned: true } : e)) };
  const editing = { onSelect: vi.fn(), onTarget: vi.fn(), onNudge: vi.fn(), onCancel: vi.fn() };

  it('marks only the pinned class of an editable sheet, with an icon and in words', () => {
    render(<SheetView sheet={pinned} grid={DEFAULT_GRID} editing={editing} />);
    const lecture = screen.getByRole('button', { name: 'л. ПС Р. Радков 608 Е, Програмни среди, закрепено' });
    expect(within(lecture).getByTestId('PushPinIcon')).toBeInTheDocument();
    const lab = screen.getByRole('button', { name: '(четна седм.) б) л.у. ПС - 404 ТВ, Програмни среди, Р. Радков' });
    expect(within(lab).queryByTestId('PushPinIcon')).toBeNull();
  });

  it('names a class with all the text its cell shows (WCAG 2.5.3, #295)', () => {
    render(<SheetView sheet={sheet} grid={DEFAULT_GRID} editing={editing} />);
    const classes = screen.getAllByRole('button');
    expect(classes).toHaveLength(sheet.entries.length);
    for (const button of classes) {
      expect(button.getAttribute('aria-label')).toContain(button.textContent.trim());
    }
  });

  it('renders a read-only sheet as without the pin', () => {
    const plain = render(<SheetView sheet={sheet} grid={DEFAULT_GRID} />).container.innerHTML;
    expect(render(<SheetView sheet={pinned} grid={DEFAULT_GRID} />).container.innerHTML).toBe(plain);
  });
});

describe('SheetView in one teaching week', () => {
  const all = Array.from({ length: 15 }, (_, i) => i + 1);
  const [lecture, lab] = sheet.entries;
  const cell = (startHour: number, colSpan: number, rowSpan: number, entries: number[]) => ({
    startHour, colSpan, rowSpan, entries, shaded: false,
  });
  /** Monday: a lecture of the whole term and a lab of even weeks. Tuesday: one cell shared by both parities. */
  const weekly: Sheet = {
    ...sheet,
    entries: [
      { ...lecture, weekNumbers: all },
      { ...lab, weekNumbers: all.filter((w) => w % 2 === 0) },
      { ...lecture, lessonId: 'odd', day: 'TUESDAY', hours: 3, subjectShort: 'НЕЧ', parity: 'ODD', weekNumbers: all.filter((w) => w % 2 === 1) },
      { ...lecture, lessonId: 'even', day: 'TUESDAY', startHour: 2, subjectShort: 'ЧЕТ', parity: 'EVEN', weekNumbers: all.filter((w) => w % 2 === 0) },
    ],
    days: [
      sheet.days[0],
      {
        day: 'TUESDAY',
        label: 'вторник',
        rows: [
          { subgroup: 'а', cells: [cell(1, 3, 2, [2, 3]), ...emptyRow('а', 4).cells] },
          { subgroup: 'б', cells: emptyRow('б', 4).cells },
        ],
      },
      { day: 'WEDNESDAY', label: 'сряда', rows: [emptyRow('а', 1), emptyRow('б', 1)] },
    ],
  };
  const week = (number: number, holidays: Record<string, string> = {}): TeachingWeek => ({
    number,
    dates: { MONDAY: '2026-10-05', TUESDAY: '2026-10-06', WEDNESDAY: '2026-10-07' },
    holidays,
  });
  const show = (w: TeachingWeek) => render(<SheetView sheet={weekly} grid={DEFAULT_GRID} week={w} />);

  it('shows the classes of even weeks in an even week, of odd weeks in an odd one', () => {
    const { rerender } = show(week(4));
    expect(screen.getByText('л. ЧЕТ')).toBeInTheDocument();
    expect(screen.getByText(/л.у. ПС/)).toBeInTheDocument();
    expect(screen.queryByText('л. НЕЧ')).not.toBeInTheDocument();
    rerender(<SheetView sheet={weekly} grid={DEFAULT_GRID} week={week(5)} />);
    expect(screen.getByText('л. НЕЧ')).toBeInTheDocument();
    expect(screen.queryByText('л. ЧЕТ')).not.toBeInTheDocument();
    expect(screen.queryByText(/л.у. ПС/)).not.toBeInTheDocument();
  });

  it('keeps every class over its own hours when it shared a wider cell', () => {
    const { container } = show(week(4));
    const even = screen.getByText('л. ЧЕТ').closest('td')!;
    expect(even).toHaveAttribute('colspan', '2');
    expect(even).toHaveAttribute('data-shaded', 'true');
    // Label, one empty hour before it, then the class; the row still covers all 13 hours.
    expect(even.cellIndex).toBe(2);
    for (const label of ['понеделник, 05.10', 'вторник, 06.10', 'сряда, 07.10']) {
      const row = screen.getByText(label).closest('tr')!;
      expect([...row.cells].reduce((sum, td) => sum + td.colSpan, 0)).toBe(14);
    }
    expect(container.querySelectorAll('td.day')).toHaveLength(3);
  });

  it('puts the date into each day label and says when a day is free', () => {
    show(week(4));
    expect(screen.getByText('понеделник, 05.10')).toBeInTheDocument();
    expect(screen.getByText('Няма занятия').closest('tr')).toHaveTextContent('сряда, 07.10');
  });

  it('names the holiday instead of the classes', () => {
    show(week(4, { MONDAY: 'Съединение' }));
    expect(screen.getByText('Неучебен ден: Съединение').closest('tr')).toHaveTextContent('понеделник, 05.10');
    expect(screen.queryByText('л. ПС')).not.toBeInTheDocument();
    expect(screen.queryByText(/л.у. ПС/)).not.toBeInTheDocument();
    expect(screen.getByText('л. ЧЕТ')).toBeInTheDocument();
  });

  it('offers no editing', () => {
    const editing = { onSelect: vi.fn(), onTarget: vi.fn(), onNudge: vi.fn(), onCancel: vi.fn() };
    render(<SheetView sheet={weekly} grid={DEFAULT_GRID} editing={editing} week={week(4)} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders a part-time sheet the same with and without a week', () => {
    const partTime: Sheet = { ...sheet, days: [{ ...sheet.days[0], label: '31.08.2026 г.', date: '2026-08-31' }] };
    const plain = render(<SheetView sheet={partTime} grid={DEFAULT_GRID} />).container.innerHTML;
    const w = week(4, { MONDAY: 'Празник' });
    expect(render(<SheetView sheet={partTime} grid={DEFAULT_GRID} week={w} />).container.innerHTML).toBe(plain);
  });
});

describe('SheetView with a class that is not held on a date (#888)', () => {
  const [lecture] = sheet.entries;
  /** One cell shared by an odd-week class, marked on two dates, and an even-week class. */
  const marked: Sheet = {
    ...sheet,
    entries: [
      { ...lecture, lessonId: 'odd', subjectShort: 'НЕЧ', parity: 'ODD', weekNumbers: [1, 3, 5], cancelledDates: ['2026-09-14', '2026-09-28'] },
      { ...lecture, lessonId: 'even', subjectShort: 'ЧЕТ', parity: 'EVEN', weekNumbers: [2, 4] },
    ],
    days: [{
      day: 'MONDAY',
      label: 'понеделник',
      rows: [{ subgroup: 'а', cells: [{ startHour: 1, colSpan: 2, rowSpan: 1, entries: [0, 1], shaded: false }, ...emptyRow('а', 3).cells] }],
    }],
  };
  const week = (number: number, date: string, holidays: Record<string, string> = {}): TeachingWeek => ({
    number, dates: { MONDAY: date }, holidays,
  });
  const classOf = (text: string) => screen.getByText(text).closest('.entry')!;

  it('says so in the cell in the week of the date, which keeps its hours, subject and room', () => {
    render(<SheetView sheet={marked} grid={DEFAULT_GRID} week={week(1, '2026-09-14')} />);
    expect(classOf('л. НЕЧ')).toHaveTextContent('л. НЕЧ Р. Радков 608 Е Отпада на 14.09');
    const cell = screen.getByText('л. НЕЧ').closest('td')!;
    expect(cell).toHaveAttribute('colspan', '2');
    expect(cell.cellIndex).toBe(1);
  });

  it.each([[2, '2026-09-21', 'л. ЧЕТ'], [5, '2026-10-12', 'л. НЕЧ']])('says nothing in week %i', (number, date, shown) => {
    render(<SheetView sheet={marked} grid={DEFAULT_GRID} week={week(number, date)} />);
    expect(screen.getByText(shown)).toBeInTheDocument();
    expect(screen.queryByText(/Отпада/)).not.toBeInTheDocument();
  });

  it('lists all dates in the whole term, only on the marked class of a shared cell', () => {
    render(<SheetView sheet={marked} grid={DEFAULT_GRID} />);
    expect(classOf('л. НЕЧ')).toHaveTextContent('Отпада на 14.09, 28.09');
    expect(classOf('л. ЧЕТ')).not.toHaveTextContent('Отпада');
  });

  it('shows only the name of a non-teaching day', () => {
    render(<SheetView sheet={marked} grid={DEFAULT_GRID} week={week(1, '2026-09-14', { MONDAY: 'Празник' })} />);
    expect(screen.getByText('Неучебен ден: Празник')).toBeInTheDocument();
    expect(screen.queryByText(/Отпада/)).not.toBeInTheDocument();
  });

  it('is part of the name of a class that can be moved (WCAG 2.5.3)', () => {
    const editing = { onSelect: vi.fn(), onTarget: vi.fn(), onNudge: vi.fn(), onCancel: vi.fn() };
    render(<SheetView sheet={marked} grid={DEFAULT_GRID} editing={editing} />);
    const button = screen.getByRole('button', { name: /НЕЧ.*Отпада на 14\.09, 28\.09/ });
    expect(button.getAttribute('aria-label')).toContain(button.textContent.trim());
  });
});

describe('SheetView with a moved class (#895)', () => {
  const [lecture] = sheet.entries;
  const earlier = { day: 'FRIDAY', startHour: 3, room: '202 ТВ' };
  /** One cell shared by an odd-week class that moved and an even-week class that did not. */
  const shared: Sheet = {
    ...sheet,
    entries: [
      { ...lecture, lessonId: 'odd', subjectShort: 'НЕЧ', parity: 'ODD', weekNumbers: [1, 3], cancelledDates: ['2026-09-14'], earlier },
      { ...lecture, lessonId: 'even', subjectShort: 'ЧЕТ', parity: 'EVEN', weekNumbers: [2, 4] },
    ],
    days: [{
      day: 'MONDAY',
      label: 'понеделник',
      rows: [{ subgroup: 'а', cells: [{ startHour: 1, colSpan: 2, rowSpan: 1, entries: [0, 1], shaded: false }, ...emptyRow('а', 3).cells] }],
    }],
  };
  const classOf = (text: string) => screen.getByText(text).closest('.entry')!;
  const TEXT = 'променено: беше петък, 9:15, зала 202 ТВ';

  it('says where it was only on the moved class of a shared cell', () => {
    render(<SheetView sheet={shared} grid={DEFAULT_GRID} />);
    expect(classOf('л. НЕЧ')).toHaveTextContent(`л. НЕЧ Р. Радков 608 Е Отпада на 14.09 ${TEXT}`);
    expect(classOf('л. ЧЕТ')).not.toHaveTextContent('променено');
  });

  it('says so in one week too', () => {
    const at = (number: number, date: string): TeachingWeek => ({ number, dates: { MONDAY: date }, holidays: {} });
    const { rerender } = render(<SheetView sheet={shared} grid={DEFAULT_GRID} week={at(3, '2026-09-28')} />);
    expect(classOf('л. НЕЧ')).toHaveTextContent(TEXT);
    rerender(<SheetView sheet={shared} grid={DEFAULT_GRID} week={at(2, '2026-09-21')} />);
    expect(screen.queryByText(/променено/)).not.toBeInTheDocument();
  });

  it('gives a part-time class its earlier date and the hour of the part-time grid', () => {
    const partTime: Sheet = {
      ...shared,
      entries: shared.entries.map((e) => ({ ...e, date: '2026-09-07', earlier: { ...earlier, date: '2026-08-31', startHour: 7 } })),
      days: [{ ...shared.days[0], label: '07.09.2026 г.', date: '2026-09-07' }],
    };
    render(<SheetView sheet={partTime} grid={DEFAULT_GRID} />);
    expect(classOf('л. НЕЧ')).toHaveTextContent('променено: беше 31.08.2026 г., 13:15, зала 202 ТВ');
  });

  it('is part of the name of a class that can be moved (WCAG 2.5.3)', () => {
    const editing = { onSelect: vi.fn(), onTarget: vi.fn(), onNudge: vi.fn(), onCancel: vi.fn() };
    render(<SheetView sheet={shared} grid={DEFAULT_GRID} editing={editing} />);
    const button = screen.getByRole('button', { name: /НЕЧ.*променено: беше петък/ });
    expect(button.getAttribute('aria-label')).toContain(button.textContent.trim());
  });
});

describe('SheetView wider than its card (#935)', () => {
  /** The sizes that jsdom does not have; the table is never narrower than 1000 px. */
  let cardWidth = 0;
  let resized: (() => void)[] = [];
  const resizeTo = (width: number) => {
    cardWidth = width;
    act(() => resized.forEach((call) => call()));
  };

  beforeEach(() => {
    resized = [];
    vi.stubGlobal('ResizeObserver', class {
      private readonly call: () => void;
      constructor(callback: () => void) {
        this.call = callback;
      }
      observe() {
        resized.push(this.call);
      }
      disconnect() {
        resized = resized.filter((call) => call !== this.call);
      }
    });
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => cardWidth);
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => Math.max(cardWidth, 1000));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const editing = { onSelect: vi.fn(), onTarget: vi.fn(), onNudge: vi.fn(), onCancel: vi.fn() };

  it.each([['read-only', undefined], ['editable', editing]])('takes the focus in a %s sheet only while it scrolls', (_, moving) => {
    const { unmount } = render(<SheetView sheet={sheet} grid={DEFAULT_GRID} editing={moving} />);
    const section = screen.getByRole('region');
    resizeTo(1300);
    expect(section).not.toHaveAttribute('tabindex');
    resizeTo(326);
    expect(section).toHaveAttribute('tabindex', '0');
    resizeTo(1000);
    expect(section).not.toHaveAttribute('tabindex');
    unmount();
    expect(resized).toHaveLength(0);
  });

  it('works without a ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    render(<SheetView sheet={sheet} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('region')).not.toHaveAttribute('tabindex');
  });
});

describe('The name of a sheet (#935)', () => {
  const nameOf = (shown: Sheet) => {
    const { unmount } = render(<SheetView sheet={shown} grid={DEFAULT_GRID} />);
    const name = screen.getByRole('region').getAttribute('aria-label');
    unmount();
    return name;
  };
  const dated = (...dates: string[]): Sheet => ({ ...sheet, days: dates.map((date) => ({ ...sheet.days[0], label: date, date })) });
  const NAME = 'Разпис Софтуерни и интернет технологии 3 курс група 1';

  it('has the first and the last day in each week of a part-time group', () => {
    expect(nameOf(dated('2026-08-31', '2026-09-02', '2026-09-05'))).toBe(`${NAME}, 31.08.2026 г. – 05.09.2026 г.`);
    expect(nameOf(dated('2026-09-07', '2026-09-12'))).toBe(`${NAME}, 07.09.2026 г. – 12.09.2026 г.`);
    expect(nameOf({ ...dated('2026-09-07', '2026-09-12'), language: 'ENGLISH' })).toBe(`${NAME} (ENGLISH), 07.09.2026 г. – 12.09.2026 г.`);
  });

  it('has a single day once', () => {
    expect(nameOf(dated('2026-08-31'))).toBe(`${NAME}, 31.08.2026 г.`);
  });

  it('has no dates for a weekly sheet and for a room', () => {
    expect(nameOf(sheet)).toBe(NAME);
    const room = { id: '608 Е', type: 'LECTURE_HALL', capacity: 150, occupancy: 4 } as const;
    expect(nameOf({ ...sheet, room })).toBe('Разпис на зала 608 Е');
    expect(nameOf({ ...dated('2026-08-31', '2026-09-05'), room })).toBe('Разпис на зала 608 Е');
  });
});
