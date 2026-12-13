import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Sheet } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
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

  it('marks English-taught groups', () => {
    render(<SheetView sheet={{ ...sheet, language: 'ENGLISH', stream: 'VI' }} grid={DEFAULT_GRID} />);
    expect(screen.getByText('СИТ (ENGLISH)')).toBeInTheDocument();
    expect(screen.getByText('VI')).toBeInTheDocument();
  });
});
