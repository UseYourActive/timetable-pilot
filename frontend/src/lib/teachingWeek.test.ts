import { describe, expect, it } from 'vitest';
import type { SheetEntry } from '../api/client';
import { cancelledText, holidayOn, localDate, parityOf, startWeek, teachingWeek, weekDates, weekLabel, weekOf } from './teachingWeek';

const START = '2026-09-14';

describe('weekOf', () => {
  it.each([
    ['2026-09-14', 1],
    ['2026-09-20', 1],
    ['2026-09-21', 2],
    ['2026-09-13', 0],
    // Over the change from summer to winter time (25.10.2026) and over New Year.
    ['2026-10-25', 6],
    ['2026-10-26', 7],
    ['2026-12-31', 16],
    ['2027-01-03', 16],
    ['2027-01-04', 17],
  ])('puts %s into week %i of a term that starts on a Monday', (date, week) => {
    expect(weekOf(START, date)).toBe(week);
  });

  it.each([
    ['2026-09-14', 0],
    ['2026-09-15', 0],
    ['2026-09-16', 1],
    ['2026-09-20', 1],
    ['2026-09-21', 2],
  ])('puts %s into week %i of a term that starts on a Wednesday', (date, week) => {
    expect(weekOf('2026-09-16', date)).toBe(week);
  });

  it('keeps the Sunday of a term start in week 1', () => {
    expect(weekOf('2026-09-20', '2026-09-20')).toBe(1);
    expect(weekOf('2026-09-20', '2026-09-21')).toBe(2);
  });
});

describe('weekDates', () => {
  it('runs from Monday to Sunday', () => {
    expect(weekDates(START, 5)).toEqual({
      MONDAY: '2026-10-12',
      TUESDAY: '2026-10-13',
      WEDNESDAY: '2026-10-14',
      THURSDAY: '2026-10-15',
      FRIDAY: '2026-10-16',
      SATURDAY: '2026-10-17',
      SUNDAY: '2026-10-18',
    });
  });

  it('starts on the Monday before a term start in the middle of a week', () => {
    expect(weekDates('2026-09-16', 1).MONDAY).toBe('2026-09-14');
  });

  it('runs into January in week 16', () => {
    const dates = weekDates(START, 16);
    expect([dates.MONDAY, dates.FRIDAY, dates.SUNDAY]).toEqual(['2026-12-28', '2027-01-01', '2027-01-03']);
  });
});

describe('weekLabel', () => {
  it('names the week, its parity and its dates', () => {
    expect(weekLabel(START, 5)).toBe('Седмица 5 (нечетна) · 12.10–18.10.2026');
  });

  it('gives both years over New Year', () => {
    expect(weekLabel(START, 16)).toBe('Седмица 16 (четна) · 28.12.2026–03.01.2027');
  });
});

it('tells odd from even weeks', () => {
  expect([1, 2, 15].map(parityOf)).toEqual(['нечетна', 'четна', 'нечетна']);
});

describe('holidayOn', () => {
  const days = [
    { name: 'Съединение', firstDay: '2026-09-06' },
    { name: 'Коледа', firstDay: '2026-12-24', lastDay: '2027-01-01' },
  ];

  it.each([
    ['2026-12-23', undefined],
    ['2026-12-24', 'Коледа'],
    ['2026-12-28', 'Коледа'],
    ['2027-01-01', 'Коледа'],
    ['2027-01-02', undefined],
    ['2026-09-06', 'Съединение'],
    ['2026-09-07', undefined],
  ])('on %s finds %s', (date, name) => {
    expect(holidayOn(days, date)).toBe(name);
  });

  it('takes a last day of null, as the server sends it, for a single day', () => {
    const [single] = JSON.parse('[{"name":"Нова година","firstDay":"2026-01-01","lastDay":null}]') as typeof days;
    expect(holidayOn([single], '2026-01-01')).toBe('Нова година');
    expect(holidayOn([single], '2026-01-02')).toBeUndefined();
  });
});

describe('the term of the server', () => {
  const term = { termStartDate: START, teachingWeeks: 15, nonTeachingDays: [{ name: 'Коледа', firstDay: '2026-12-24', lastDay: '2026-12-26' }] };

  it.each([
    ['2026-09-13', 1],
    ['2026-09-14', 1],
    ['2026-10-14', 5],
    ['2026-12-27', 15],
    ['2026-12-28', 15],
  ])('opens on %s with week %i', (today, week) => {
    expect(startWeek(term, today)).toBe(week);
  });

  it('gives a week its dates and only its own non-teaching days', () => {
    expect(teachingWeek(term, 14).holidays).toEqual({});
    const last = teachingWeek(term, 15);
    expect(last.dates.MONDAY).toBe('2026-12-21');
    expect(last.holidays).toEqual({ THURSDAY: 'Коледа', FRIDAY: 'Коледа', SATURDAY: 'Коледа' });
  });
});

it('takes the calendar day of the reader, also just after midnight', () => {
  expect(localDate(new Date(2026, 8, 5, 0, 5))).toBe('2026-09-05');
});

describe('cancelledText (#888)', () => {
  const term = { termStartDate: START, teachingWeeks: 15, nonTeachingDays: [] };
  const tuesday = (cancelledDates?: string[] | null) => ({ day: 'TUESDAY', cancelledDates }) as SheetEntry;
  const marked = tuesday(['2026-09-22', '2026-10-06']);

  it.each([
    [1, undefined],
    [2, 'Отпада на 22.09'],
    [3, undefined],
    [4, 'Отпада на 06.10'],
  ])('gives in week %i only the date of that week: %s', (number, text) => {
    expect(cancelledText(marked, teachingWeek(term, number))).toBe(text);
  });

  it('gives all dates in the whole term', () => {
    expect(cancelledText(marked)).toBe('Отпада на 22.09, 06.10');
  });

  it.each([[undefined], [null], [[]]])('gives nothing for the dates %s', (dates) => {
    expect(cancelledText(tuesday(dates))).toBeUndefined();
    expect(cancelledText(tuesday(dates), teachingWeek(term, 2))).toBeUndefined();
  });
});
