import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Sheet, SheetEntry } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import type { TeachingWeek } from '../lib/teachingWeek';
import { classTime, DayView, sheetDays } from './DayView';

const entry = (patch: Partial<SheetEntry>): SheetEntry =>
  ({
    lessonId: 'l', day: 'MONDAY', startHour: 1, hours: 2, subgroup: '*', type: 'EXERCISE', typeLabel: 'л.у.',
    subject: 'Програмиране', subjectShort: 'П', teacher: 'гл. ас. Петров', teacherId: 't', room: '301 Е',
    weeks: '', parity: 'EVERY', ...patch,
  }) as SheetEntry;

const partTime = {
  key: 'pt', academicYear: '2026/2027', semester: 'ЗИМЕН', course: 1, stream: '', specialty: 'СИТ', specialtyShort: 'СИТ',
  group: '1', language: 'BULGARIAN', subgroups: ['а'], electives: [], notes: ['Занятията са в НУК'],
  entries: [
    entry({ lessonId: 'b', day: 'SATURDAY', date: '2026-10-03', startHour: 5, subgroup: 'а', weeks: 'седм. 1-7' }),
    entry({ lessonId: 'a', day: 'SATURDAY', date: '2026-10-03', startHour: 1 }),
    entry({ lessonId: 'c', day: 'SATURDAY', date: '2026-10-10', startHour: 1 }),
  ],
  days: [
    { day: 'SATURDAY', date: '2026-10-03', label: '03.10.2026 г.', rows: [] },
    { day: 'SATURDAY', date: '2026-10-10', label: '10.10.2026 г.', rows: [] },
  ],
} as unknown as Sheet;

describe('DayView', () => {
  it('puts each class under its own date, in order of its first hour', () => {
    const days = sheetDays(partTime);
    expect(days.map((d) => d.entries.map((e) => e.lessonId))).toEqual([['a', 'b'], ['c']]);
  });

  it('gives the time from the first to the last hour of a class', () => {
    expect(classTime(entry({ startHour: 3, hours: 2 }), DEFAULT_GRID.hours)).toBe('09:15 – 11:00');
  });

  it('lists room, teacher, subgroup and weeks of a class, and the notes', () => {
    render(<DayView sheet={partTime} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('heading', { name: '03.10.2026 г.' })).toBeInTheDocument();
    expect(screen.getByText('зала 301 Е · гл. ас. Петров · подгрупа а · седм. 1-7')).toBeInTheDocument();
    expect(screen.getByText('Забележка: Занятията са в НУК')).toBeInTheDocument();
  });

  it('lists the course projects under the days and before the note', () => {
    const projects = ['к.пр. Web програмиране - 408ТВ - доц. Иванов', 'к.пр. Бази от данни - 301 Е - гл. ас. Петров'];
    render(<DayView sheet={{ ...partTime, electives: projects }} grid={DEFAULT_GRID} />);
    const headings = screen.getAllByRole('heading', { level: 4 });
    expect(headings.map((h) => h.textContent)).toEqual(['03.10.2026 г.', '10.10.2026 г.', 'Курсови проекти']);
    const list = screen.getByRole('list', { name: 'Курсови проекти' });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(projects);
    const note = screen.getByText(/^Забележка:/);
    expect(list.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no heading for course projects when the group has none', () => {
    render(<DayView sheet={partTime} grid={DEFAULT_GRID} />);
    expect(screen.queryByText(/Курсови проекти/)).not.toBeInTheDocument();
  });

  it('starts the name of a weekday with a capital letter', () => {
    render(<DayView sheet={{ ...partTime, days: [{ day: 'MONDAY', label: 'понеделник', rows: [] }] }} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('heading', { level: 4 })).toHaveTextContent(/^Понеделник$/);
  });

  it('names the language of a group that is not taught in Bulgarian, as the grid does', () => {
    render(<DayView sheet={{ ...partTime, language: 'ENGLISH' }} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('СИТ (ENGLISH), 1 курс, група 1');
    expect(screen.getByRole('region', { name: /група 1 \(ENGLISH\), .+ по дни$/ })).toBeInTheDocument();
  });

  it('gives each week of a part-time group its own name (#935)', () => {
    const [first, last] = partTime.days;
    render(
      <>
        <DayView sheet={partTime} grid={DEFAULT_GRID} />
        <DayView sheet={{ ...partTime, days: [{ ...first, date: '2026-10-12' }, { ...last, date: '2026-10-17' }] }} grid={DEFAULT_GRID} />
      </>,
    );
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual([
      'Разпис СИТ 1 курс група 1, 03.10.2026 г. – 10.10.2026 г. по дни',
      'Разпис СИТ 1 курс група 1, 12.10.2026 г. – 17.10.2026 г. по дни',
    ]);
  });

  it('keeps the name of a weekly sheet without dates', () => {
    render(<DayView sheet={{ ...partTime, days: [{ day: 'MONDAY', label: 'понеделник', rows: [] }] }} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('region', { name: 'Разпис СИТ 1 курс група 1 по дни' })).toBeInTheDocument();
  });
});

describe('DayView in one teaching week', () => {
  const all = Array.from({ length: 15 }, (_, i) => i + 1);
  const weekly = {
    ...partTime,
    notes: [],
    entries: [
      entry({ lessonId: 'short', subject: 'Физика', weekNumbers: all.slice(0, 7) }),
      entry({ lessonId: 'full', subject: 'Химия', startHour: 3, weekNumbers: all }),
      entry({ lessonId: 'odd', subject: 'Логика', day: 'TUESDAY', weekNumbers: all.filter((w) => w % 2 === 1) }),
      entry({ lessonId: 'even', subject: 'Статистика', day: 'TUESDAY', weekNumbers: all.filter((w) => w % 2 === 0) }),
    ],
    days: [
      { day: 'MONDAY', label: 'понеделник', rows: [] },
      { day: 'TUESDAY', label: 'вторник', rows: [] },
      { day: 'WEDNESDAY', label: 'сряда', rows: [] },
    ],
  } as unknown as Sheet;
  const week = (number: number, holidays: Record<string, string> = {}): TeachingWeek => ({
    number,
    dates: { MONDAY: '2026-10-12', TUESDAY: '2026-10-13', WEDNESDAY: '2026-10-14' },
    holidays,
  });
  const show = (w: TeachingWeek) => render(<DayView sheet={weekly} grid={DEFAULT_GRID} week={w} />);

  it('leaves out a class that has ended before the week', () => {
    show(week(9));
    expect(screen.queryByText(/Физика/)).not.toBeInTheDocument();
    expect(screen.getByText(/Химия/)).toBeInTheDocument();
  });

  it('shows the classes of even weeks in an even week, of odd weeks in an odd one', () => {
    const { rerender } = show(week(4));
    expect(screen.queryByText(/Логика/)).not.toBeInTheDocument();
    expect(screen.getByText(/Статистика/)).toBeInTheDocument();
    rerender(<DayView sheet={weekly} grid={DEFAULT_GRID} week={week(5)} />);
    expect(screen.getByText(/Логика/)).toBeInTheDocument();
    expect(screen.queryByText(/Статистика/)).not.toBeInTheDocument();
  });

  it('puts the date into each day label and says when a day is free', () => {
    show(week(4));
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      'Понеделник, 12.10', 'Вторник, 13.10', 'Сряда, 14.10',
    ]);
    expect(screen.getAllByText('Няма занятия')).toHaveLength(1);
  });

  it('names the holiday instead of the classes', () => {
    show(week(4, { MONDAY: 'Съединение' }));
    expect(screen.getByText('Неучебен ден: Съединение')).toBeInTheDocument();
    expect(screen.queryByText(/Химия/)).not.toBeInTheDocument();
    expect(screen.getByText(/Статистика/)).toBeInTheDocument();
  });

  it('renders a part-time sheet the same with and without a week', () => {
    const plain = render(<DayView sheet={partTime} grid={DEFAULT_GRID} />).container.innerHTML;
    const w = { number: 4, dates: { SATURDAY: '2026-10-17' }, holidays: { SATURDAY: 'Празник' } };
    expect(render(<DayView sheet={partTime} grid={DEFAULT_GRID} week={w} />).container.innerHTML).toBe(plain);
  });
});

describe('DayView with a class that is not held on a date (#888)', () => {
  const weekly = {
    ...partTime,
    entries: [
      entry({ lessonId: 'odd', subject: 'Логика', weekNumbers: [1, 3], cancelledDates: ['2026-09-14', '2026-09-28'] }),
      entry({ lessonId: 'even', subject: 'Статистика', weekNumbers: [2, 4] }),
      entry({ lessonId: 'every', subject: 'Химия', startHour: 3, weekNumbers: [1, 2, 3, 4] }),
    ],
    days: [{ day: 'MONDAY', label: 'понеделник', rows: [] }],
  } as unknown as Sheet;
  const week = (number: number, date: string, holidays: Record<string, string> = {}): TeachingWeek => ({
    number, dates: { MONDAY: date }, holidays,
  });
  const item = (subject: RegExp) => screen.getByText(subject).closest('li')!;

  it('says so in the class in the week of the date, which keeps its hour, subject and room', () => {
    render(<DayView sheet={weekly} grid={DEFAULT_GRID} week={week(1, '2026-09-14')} />);
    expect(item(/Логика/)).toHaveTextContent('07:15 – 09:00 · Логика (л.у.)Отпада на 14.09 зала 301 Е · гл. ас. Петров');
    expect(item(/Химия/)).not.toHaveTextContent('Отпада');
  });

  it.each([[2, '2026-09-21'], [4, '2026-10-05']])('says nothing in week %i', (number, date) => {
    render(<DayView sheet={weekly} grid={DEFAULT_GRID} week={week(number, date)} />);
    expect(screen.getByText(/Химия/)).toBeInTheDocument();
    expect(screen.queryByText(/Отпада/)).not.toBeInTheDocument();
  });

  it('lists all dates in the whole term, only on the marked class', () => {
    render(<DayView sheet={weekly} grid={DEFAULT_GRID} />);
    expect(item(/Логика/)).toHaveTextContent('Отпада на 14.09, 28.09');
    expect(screen.getAllByText(/Отпада/)).toHaveLength(1);
  });

  it('shows only the name of a non-teaching day', () => {
    render(<DayView sheet={weekly} grid={DEFAULT_GRID} week={week(1, '2026-09-14', { MONDAY: 'Празник' })} />);
    expect(screen.getByText('Неучебен ден: Празник')).toBeInTheDocument();
    expect(screen.queryByText(/Отпада/)).not.toBeInTheDocument();
  });
});

describe('DayView with a moved class (#895)', () => {
  const weekly = {
    ...partTime,
    entries: [
      entry({ lessonId: 'moved', subject: 'Логика', weekNumbers: [1], cancelledDates: ['2026-09-14'], earlier: { day: 'TUESDAY', startHour: 3, room: '202 ТВ' } }),
      entry({ lessonId: 'same', subject: 'Химия', startHour: 3, weekNumbers: [1] }),
    ],
    days: [{ day: 'MONDAY', label: 'понеделник', rows: [] }],
  } as unknown as Sheet;
  const item = (subject: RegExp) => screen.getByText(subject).closest('li')!;

  it.each([
    ['one week', { number: 1, dates: { MONDAY: '2026-09-14' }, holidays: {} }],
    ['the whole term', undefined],
  ])('says in %s where it was, below the text of a date on which it is not held', (_, week) => {
    render(<DayView sheet={weekly} grid={DEFAULT_GRID} week={week} />);
    expect(item(/Логика/)).toHaveTextContent('(л.у.)Отпада на 14.09 променено: беше вторник, 9:15, зала 202 ТВ зала 301 Е');
    expect(item(/Химия/)).not.toHaveTextContent('променено');
  });

  it('gives a part-time class its earlier date and the hour of the part-time grid', () => {
    const earlier = { day: 'MONDAY', date: '2026-08-31', startHour: 7, room: '202 ТВ' };
    render(<DayView sheet={{ ...partTime, entries: [{ ...partTime.entries[0], earlier }] }} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('променено: беше 31.08.2026 г., 13:15, зала 202 ТВ');
  });
});
