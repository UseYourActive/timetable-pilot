import { render, screen, within } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { describe, expect, it } from 'vitest';
import type { Sheet } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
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
