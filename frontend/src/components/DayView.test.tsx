import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Sheet, SheetEntry } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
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

  it('starts the name of a weekday with a capital letter', () => {
    render(<DayView sheet={{ ...partTime, days: [{ day: 'MONDAY', label: 'понеделник', rows: [] }] } as unknown as Sheet} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('heading', { level: 4 })).toHaveTextContent(/^Понеделник$/);
  });

  it('names the language of a group that is not taught in Bulgarian, as the grid does', () => {
    render(<DayView sheet={{ ...partTime, language: 'ENGLISH' } as Sheet} grid={DEFAULT_GRID} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('СИТ (ENGLISH), 1 курс, група 1');
    expect(screen.getByRole('region', { name: /група 1 \(ENGLISH\) по дни/ })).toBeInTheDocument();
  });
});
