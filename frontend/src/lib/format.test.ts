import { describe, expect, it } from 'vitest';
import type { SheetEntry, TimetableStatus } from '../api/client';
import { exportUrl } from '../api/client';
import { DEFAULT_GRID, entryLines, formatDate, hourParts, parseDate, parseDates, progress, statusLabel } from './format';

const entry = (over: Partial<SheetEntry>): SheetEntry => ({
  lessonId: 'l1',
  day: 'MONDAY',
  startHour: 1,
  hours: 2,
  subgroup: '*',
  type: 'LECTURE',
  typeLabel: 'л.',
  subject: 'Компютърни мрежи и Интернет',
  subjectShort: 'КМИ',
  teacher: 'Р. Радков',
  teacherId: 't1',
  room: '608 Е',
  weeks: '',
  parity: 'EVERY',
  ...over,
});

describe('entryLines', () => {
  it('shows subject, teacher and room for lectures', () => {
    expect(entryLines(entry({}))).toEqual(['л. КМИ', 'Р. Радков', '608 Е']);
  });

  it('shows subgroup, subject and room for labs, with the week label', () => {
    expect(
      entryLines(entry({ type: 'LAB', typeLabel: 'л.у.', subgroup: 'б', weeks: 'четна седм.', room: '404 ТВ' })),
    ).toEqual(['(четна седм.) б) л.у. КМИ - 404 ТВ']);
  });

  it('has no subgroup prefix for whole-group seminars', () => {
    expect(entryLines(entry({ type: 'SEMINAR', typeLabel: 'с.у.' }))).toEqual(['с.у. КМИ - 608 Е']);
  });
});

describe('grid and status helpers', () => {
  it('splits hours like the official header', () => {
    expect(hourParts('07:15')).toEqual({ hour: '7', minutes: '15' });
    expect(DEFAULT_GRID.hours).toHaveLength(13);
    expect(DEFAULT_GRID.hours[5].lunchAfter).toBe(true);
  });

  const run = (over: Partial<TimetableStatus>): TimetableStatus => ({
    id: 'r',
    datasetId: 'd',
    status: 'SOLVING',
    lessons: 10,
    createdAt: new Date(0).toISOString(),
    timeLimitSeconds: 100,
    ...over,
  });

  it('computes progress from the time limit', () => {
    expect(progress(run({}), 50_000)).toBe(50);
    expect(progress(run({}), 500_000)).toBe(99);
    expect(progress(run({ status: 'SOLVED' }))).toBe(100);
  });

  it('labels the status', () => {
    expect(statusLabel(run({}))).toBe('Генерира се');
    expect(statusLabel(run({ status: 'SOLVED', feasible: true }))).toContain('без нарушения');
    expect(statusLabel(run({ status: 'SOLVED', feasible: false }))).toContain('с нарушения');
    expect(statusLabel(run({ status: 'FAILED' }))).toBe('Грешка');
  });

  it('builds the export URL with the view filters', () => {
    expect(exportUrl('abc', {})).toBe('/api/timetables/abc/export');
    expect(exportUrl('abc', { specialty: 'СИТ', course: 3, q: '' })).toBe(
      '/api/timetables/abc/export?specialty=%D0%A1%D0%98%D0%A2&course=3',
    );
  });
});

describe('parseDates', () => {
  it('reads ISO and Bulgarian dates', () => {
    expect(parseDates('2026-09-07, 24.05.2027 г.; 1.1.2027')).toEqual({
      dates: ['2026-09-07', '2027-05-24', '2027-01-01'],
      invalid: [],
    });
  });

  it('returns text that is no date and days that do not exist as invalid', () => {
    expect(parseDates('утре, 2026-02-30, 31.04.2027')).toEqual({
      dates: [],
      invalid: ['утре', '2026-02-30', '31.04.2027'],
    });
  });

  it('keeps the valid dates next to invalid ones and reads blank text as no dates', () => {
    expect(parseDates('2026-09-07; 22.9.2026, 2026-02-30, x')).toEqual({
      dates: ['2026-09-07', '2026-09-22'],
      invalid: ['2026-02-30', 'x'],
    });
    expect(parseDates('  ')).toEqual({ dates: [], invalid: [] });
  });
});

describe('formatDate and parseDate', () => {
  it('shows an ISO date as ДД.ММ.ГГГГ г.', () => {
    expect(formatDate('2027-01-25')).toBe('25.01.2027 г.');
  });

  it('reads one typed date in the Bulgarian or ISO form', () => {
    expect(parseDate('25.01.2027')).toBe('2027-01-25');
    expect(parseDate('5.1.2027 г.')).toBe('2027-01-05');
    expect(parseDate('2027-01-25')).toBe('2027-01-25');
    expect(parseDate('32.13.2027')).toBeUndefined();
    expect(parseDate('25.01.2027, 26.01.2027')).toBeUndefined();
    expect(parseDate('')).toBeUndefined();
  });
});
