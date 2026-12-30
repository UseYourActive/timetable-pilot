import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Sheet, SheetEntry } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { TeacherWeek } from './TeacherWeek';

const entry = (patch: Partial<SheetEntry>): SheetEntry =>
  ({
    lessonId: 'l', day: 'MONDAY', startHour: 7, hours: 2, subgroup: '*', type: 'LECTURE', typeLabel: 'л.',
    subject: 'Бази от данни', subjectShort: 'БД', teacher: 'доц. Иванов', teacherId: 't1', room: '420 НУК',
    weeks: '', parity: 'EVERY', ...patch,
  });

const base = {
  course: 2, specialty: 'Софтуерни и интернет технологии', specialtyShort: 'СИТ', group: '1', language: 'BULGARIAN',
  subgroups: ['а', 'б'], electives: [], notes: [],
};
const weekly = {
  ...base,
  key: 'weekly',
  entries: [
    entry({ lessonId: 'odd', subject: 'Логика', weeks: 'нечетна седм.', weekNumbers: [1, 3] }),
    entry({ lessonId: 'even', subject: 'Физика', weeks: 'четна седм.', weekNumbers: [2, 4], subgroup: 'а' }),
  ],
  days: [{ day: 'MONDAY', label: 'понеделник', rows: [] }],
} as unknown as Sheet;
const partTime = {
  ...base,
  key: 'part-time/1',
  entries: [entry({ lessonId: 'dated', day: 'SATURDAY', date: '2026-10-03' })],
  days: [{ day: 'SATURDAY', date: '2026-10-03', label: '03.10.2026 г.', rows: [] }],
} as unknown as Sheet;

describe('TeacherWeek', () => {
  it('shows an odd-week and an even-week class at the same hour, each with its weeks', () => {
    render(<TeacherWeek sheets={[weekly]} grid={DEFAULT_GRID} />);
    const [odd, even] = screen.getAllByRole('listitem');
    expect(odd).toHaveTextContent('13:30 – 15:00 · Логика (л.)');
    expect(odd).toHaveTextContent('зала 420 НУК · нечетна седм. · СИТ, 2 курс: група 1');
    expect(even).toHaveTextContent('13:30 – 15:00 · Физика (л.)');
    expect(even).toHaveTextContent('зала 420 НУК · четна седм. · СИТ, 2 курс: група 1 (подгрупа а)');
  });

  it('gives a weekly class the weekly hours when the server sends its date as null', () => {
    const nullDates = JSON.parse(
      JSON.stringify({ ...weekly, entries: weekly.entries.map((e) => ({ ...e, date: null })), days: weekly.days.map((d) => ({ ...d, date: null })) }),
    ) as Sheet;
    render(<TeacherWeek sheets={[nullDates]} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Понеделник');
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('13:30 – 15:00 · Логика (л.)');
  });

  it('shows part-time classes after the weekly ones, with the hours of the part-time grid', () => {
    render(<TeacherWeek sheets={[partTime, weekly]} grid={DEFAULT_GRID} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Понеделник', '03.10.2026 г.']);
    expect(screen.getAllByRole('listitem')[2]).toHaveTextContent('13:15 – 15:00 · Бази от данни (л.)');
  });

  it('says that other filters narrow the list only when they do', () => {
    const { rerender } = render(<TeacherWeek sheets={[weekly]} grid={DEFAULT_GRID} />);
    const region = screen.getByRole('region', { name: 'Седмицата на преподавателя' });
    expect(within(region).queryByText(/всички избрани филтри/)).not.toBeInTheDocument();
    rerender(<TeacherWeek sheets={[weekly]} grid={DEFAULT_GRID} narrowed />);
    expect(within(region).getByText(/всички избрани филтри/)).toBeInTheDocument();
  });

  it('shows nothing without classes', () => {
    const { container } = render(<TeacherWeek sheets={[]} grid={DEFAULT_GRID} />);
    expect(container).toBeEmptyDOMElement();
  });

  describe('in one teaching week (#483)', () => {
    const week = (number: number, holidays: Record<string, string> = {}) => ({ number, dates: { MONDAY: '2026-09-21' }, holidays });

    it('keeps the weekly classes of the week under a dated day, and every part-time class', () => {
      render(<TeacherWeek sheets={[weekly, partTime]} grid={DEFAULT_GRID} week={week(2)} />);
      expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Понеделник, 21.09', '03.10.2026 г.']);
      const [even, dated] = screen.getAllByRole('listitem');
      expect(even).toHaveTextContent('Физика');
      expect(dated).toHaveTextContent('Бази от данни');
    });

    it('names a holiday instead of its classes', () => {
      render(<TeacherWeek sheets={[weekly]} grid={DEFAULT_GRID} week={week(2, { MONDAY: 'Празник' })} />);
      expect(screen.getByText('Неучебен ден: Празник')).toBeInTheDocument();
      expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    });

    it('says when the teacher has no class in the week', () => {
      render(<TeacherWeek sheets={[weekly]} grid={DEFAULT_GRID} week={week(9)} />);
      expect(screen.getByText('Няма занятия през тази седмица.')).toBeInTheDocument();
    });
  });
});

describe('TeacherWeek with a class that is not held on a date (#888)', () => {
  const lecture = (weekNumbers: number[], cancelledDates?: string[]) => entry({ lessonId: 'shared', weekNumbers, cancelledDates });
  /** Group 1 has a shorter term, so only the sheet of group 2 has the date of week 3. */
  const sheets = [
    { ...weekly, entries: [lecture([1, 2])] },
    { ...weekly, group: '2', entries: [lecture([1, 2, 3], ['2026-09-28'])] },
  ] as Sheet[];
  const week = (number: number, date: string, holidays: Record<string, string> = {}) => ({ number, dates: { MONDAY: date }, holidays });

  it('says so in the week of the date, in the class with its hour, subject and room', () => {
    render(<TeacherWeek sheets={sheets} grid={DEFAULT_GRID} week={week(3, '2026-09-28')} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('13:30 – 15:00 · Бази от данни (л.)Отпада на 28.09 зала 420 НУК');
  });

  it('says nothing in the week before', () => {
    render(<TeacherWeek sheets={sheets} grid={DEFAULT_GRID} week={week(2, '2026-09-21')} />);
    expect(screen.getByRole('listitem')).not.toHaveTextContent('Отпада');
  });

  it('says so in the whole term, also when only the sheet of one group has the date', () => {
    render(<TeacherWeek sheets={sheets} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('Отпада на 28.09');
  });

  it('shows only the name of a non-teaching day', () => {
    render(<TeacherWeek sheets={sheets} grid={DEFAULT_GRID} week={week(3, '2026-09-28', { MONDAY: 'Празник' })} />);
    expect(screen.getByText('Неучебен ден: Празник')).toBeInTheDocument();
    expect(screen.queryByText(/Отпада/)).not.toBeInTheDocument();
  });
});

describe('TeacherWeek with a moved class (#895)', () => {
  const earlier = { day: 'FRIDAY', startHour: 3, room: '202 ТВ' };
  const [odd, even] = weekly.entries;

  it.each([
    ['one week', { number: 1, dates: { MONDAY: '2026-09-14' }, holidays: {} }, 1],
    ['the whole term', undefined, 2],
  ])('says in %s where it was, and nothing on a class that did not move', (_, week, classes) => {
    render(<TeacherWeek sheets={[{ ...weekly, entries: [{ ...odd, earlier }, even] }]} grid={DEFAULT_GRID} week={week} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(classes);
    expect(items[0]).toHaveTextContent('Логика (л.)променено: беше петък, 9:15, зала 202 ТВ зала 420 НУК');
    expect(screen.getAllByText(/променено/)).toHaveLength(1);
  });

  it('gives a part-time class its earlier date and the hour of the part-time grid', () => {
    const dated = { ...earlier, date: '2026-08-31', startHour: 7 };
    render(<TeacherWeek sheets={[{ ...partTime, entries: [{ ...partTime.entries[0], earlier: dated }] }]} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('променено: беше 31.08.2026 г., 13:15, зала 202 ТВ');
  });
});
