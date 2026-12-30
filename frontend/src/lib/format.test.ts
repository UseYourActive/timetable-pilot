import { describe, expect, it } from 'vitest';
import type { SheetEntry, TimetableStatus } from '../api/client';
import { exportQuery } from '../api/client';
import { DEFAULT_GRID, entryLines, formatDate, formatDay, hourParts, parseDate, parseDates, progress, statusLabel, timetableLabel, withReadableDates } from './format';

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
    expect(statusLabel(run({ status: 'SOLVED', feasible: false, hardScore: -1 }))).toContain('с нарушения');
    expect(statusLabel(run({ status: 'FAILED' }))).toBe('Грешка');
  });

  it.each<[string, Partial<TimetableStatus>]>([
    ['Готов, без нарушения на твърдите правила', { feasible: true, hardScore: 0, unassigned: 0 }],
    ['Готов, с нарушения и неразпределени занятия', { feasible: false, hardScore: -6, unassigned: 5 }],
    ['Готов, с нарушения', { feasible: false, hardScore: -6, unassigned: 0 }],
    ['Готов, с неразпределени занятия', { feasible: false, hardScore: 0, unassigned: 5 }],
    // Stopped while it waited for a free solver: no score, nothing placed.
    ['Готов, с неразпределени занятия', { feasible: false, unassigned: 5 }],
    ['Готов, без оценка', { feasible: false }],
  ])('says what is wrong with a solved run: %s for %o', (label, over) => {
    expect(statusLabel(run({ status: 'SOLVED', ...over }))).toBe(label);
  });

  it('keeps only the view filters that are set for the export', () => {
    expect(exportQuery({})).toEqual({});
    expect(exportQuery({ specialty: 'СИТ', course: 3, q: '' })).toEqual({ specialty: 'СИТ', course: 3 });
  });
});

describe('timetableLabel', () => {
  const CREATED = '2026-12-01T10:00:00Z';
  const PUBLISHED = '2026-12-02T11:30:00Z';
  const at = (iso: string) => new Date(iso).toLocaleString('bg-BG');
  const solved: TimetableStatus = {
    id: 'r',
    datasetId: 'd',
    status: 'SOLVED',
    lessons: 10,
    createdAt: CREATED,
    score: '-9hard/-2056soft',
    publication: 'PUBLISHED',
    publishedAt: PUBLISHED,
  };
  const datasets = [{ id: 'other', name: 'летен.json' }, { id: 'd', name: 'зимен.json' }];

  it('tells a visitor only when the timetable was published', () => {
    expect(timetableLabel(solved, false)).toBe(`Публикуван на ${at(PUBLISHED)}`);
    // Without a time of publishing there is still no score.
    expect(timetableLabel({ ...solved, publishedAt: undefined }, false)).toBe(`Създаден на ${at(CREATED)}`);
  });

  it('tells staff the data, creation time, score and state', () => {
    expect(timetableLabel(solved, true, datasets)).toBe(`зимен.json — ${at(CREATED)} — -9hard/-2056soft (Публикуван)`);
  });

  it.each([
    ['not in the list', [datasets[0]]],
    ['not loaded', undefined],
    ['named with blanks only', [{ id: 'd', name: '  ' }]],
  ])('starts with the creation time when the data is %s', (_, known) => {
    expect(timetableLabel(solved, true, known)).toBe(`${at(CREATED)} — -9hard/-2056soft (Публикуван)`);
  });

  it.each([undefined, '-9hard/-2056soft'])('says that a timetable is being generated, with the score %s so far', (score) => {
    const running = { ...solved, status: 'SOLVING', score, publication: undefined } as TimetableStatus;
    expect(timetableLabel(running, true, datasets)).toBe(`зимен.json — ${at(CREATED)} — генерира се`);
  });

  it('does not call an ended run without a score a running one', () => {
    expect(timetableLabel({ ...solved, score: undefined, publication: 'DRAFT' }, true, datasets)).toBe(
      `зимен.json — ${at(CREATED)} — без оценка (Чернова)`,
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
  it('writes the day of a moment, with a zero before one digit', () => {
    expect(formatDay('2026-03-05T10:00:00Z')).toBe('05.03.2026 г.');
  });

  it('shows an ISO date as ДД.ММ.ГГГГ г.', () => {
    expect(formatDate('2027-01-25')).toBe('25.01.2027 г.');
  });

  it('writes the ISO dates inside a sentence of the server in the Bulgarian form', () => {
    expect(withReadableDates('Преподавател Г ↔ 2027-02-05 ↔ 2')).toBe('Преподавател Г ↔ 05.02.2027 г. ↔ 2');
    expect(withReadableDates('от 2026-12-21 до 2027-01-03')).toBe('от 21.12.2026 г. до 03.01.2027 г.');
    expect(withReadableDates('зала 114 М')).toBe('зала 114 М');
  });

  it('adds the missing "г." to the Bulgarian dates inside a sentence of the server, once', () => {
    expect(withReadableDates('не може 03.02.2027, 04.02.2027 08:00–12:00')).toBe('не може 03.02.2027 г., 04.02.2027 г. 08:00–12:00');
    expect(withReadableDates('25.01.2027 г.–12.02.2027 г.')).toBe('25.01.2027 г.–12.02.2027 г.');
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
