import type { Schemas, Sheet, SheetEntry, Term } from '../api/client';

/**
 * The teaching weeks of the full-time term in the client (F4, F6). Every date is an ISO string
 * (YYYY-MM-DD). It is counted in whole days of UTC, so the time zone of the reader never shifts it.
 */

const DAY_MS = 86_400_000;

/** The day keys of a sheet, Monday first. */
export const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const;

type DayKey = (typeof DAYS)[number];

/** One teaching week as a sheet shows it: the date and the holiday name are found by the day key. */
export interface TeachingWeek {
  number: number;
  dates: Record<string, string>;
  /** Only the non-teaching days of the week. */
  holidays: Record<string, string>;
}

/** Whole days since 1970-01-01, which was a Thursday. */
function dayNumber(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function isoDate(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of the week that holds the date, as a day number. */
function mondayOf(iso: string): number {
  const day = dayNumber(iso);
  return day - ((day + 3) % 7);
}

/**
 * The teaching week of a date, as `TermCalendar.week` of the server: week 1 is the
 * Monday-to-Sunday week that holds the term start; 0 for a date before the term start.
 * Non-teaching days do not shift the numbers.
 */
export function weekOf(termStart: string, date: string): number {
  if (dayNumber(date) < dayNumber(termStart)) return 0;
  return Math.floor((dayNumber(date) - mondayOf(termStart)) / 7) + 1;
}

/** The dates of a teaching week by day key, from Monday to Sunday. */
export function weekDates(termStart: string, week: number): Record<DayKey, string> {
  const monday = mondayOf(termStart) + (week - 1) * 7;
  return Object.fromEntries(DAYS.map((day, i) => [day, isoDate(monday + i)])) as Record<DayKey, string>;
}

export function parityOf(week: number): 'нечетна' | 'четна' {
  return week % 2 === 0 ? 'четна' : 'нечетна';
}

/** The name of the non-teaching day or range that covers the date (both ends included). */
export function holidayOn(days: readonly Schemas['NonTeachingDay'][], date: string): string | undefined {
  // ISO dates sort as text.
  return days.find((day) => day.firstDay <= date && date <= (day.lastDay ?? day.firstDay))?.name;
}

/** The calendar day of the reader as an ISO date; `toISOString` would give the day before shortly after midnight. */
export function localDate(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** The week to open on a day: its teaching week, the first one before the term and the last one after it. */
export function startWeek(term: Term, today: string): number {
  return Math.max(1, Math.min(weekOf(term.termStartDate, today), term.teachingWeeks));
}

/** One week of the term with its dates and non-teaching days, as the sheets take it. */
export function teachingWeek(term: Term, number: number): TeachingWeek {
  const dates = weekDates(term.termStartDate, number);
  const holidays: Record<string, string> = {};
  for (const day of DAYS) {
    const name = holidayOn(term.nonTeachingDays, dates[day]);
    if (name !== undefined) holidays[day] = name;
  }
  return { number, dates, holidays };
}

/** "12.10" for an ISO date, where the year is clear from the week. */
function dayAndMonth(iso: string): string {
  const [, month, day] = iso.split('-');
  return `${day}.${month}`;
}

/** "Седмица 5 (нечетна) · 12.10–18.10.2026"; over New Year the first date has its year too. */
export function weekLabel(termStart: string, week: number): string {
  const { MONDAY: first, SUNDAY: last } = weekDates(termStart, week);
  const year = first.slice(0, 4);
  const lastYear = last.slice(0, 4);
  const from = year === lastYear ? dayAndMonth(first) : `${dayAndMonth(first)}.${year}`;
  return `Седмица ${week} (${parityOf(week)}) · ${from}–${dayAndMonth(last)}.${lastYear}`;
}

/** A part-time sheet (R9) has dated days; it already shows one week, so the week mode leaves it as it is. */
export function isPartTime(sheet: Sheet): boolean {
  return sheet.days.some((day) => day.date);
}

/** Whether a weekly class runs in the week. */
export function runsIn(entry: SheetEntry, week: TeachingWeek): boolean {
  return entry.weekNumbers?.includes(week.number) ?? false;
}

/**
 * "Отпада на 15.09, 22.09" for a weekly class that is not held on these dates (F2), or undefined. With a week
 * only its own date counts; without one, every date of the term in the ascending order of the server.
 */
export function cancelledText(entry: SheetEntry, week?: TeachingWeek): string | undefined {
  // The server may write a missing list as null, whatever the contract says.
  const all = entry.cancelledDates ?? [];
  const dates = week ? all.filter((date) => date === week.dates[entry.day]) : all;
  return dates.length > 0 ? `Отпада на ${dates.map(dayAndMonth).join(', ')}` : undefined;
}

/** "понеделник, 12.10" */
export function datedLabel(label: string, day: string, week: TeachingWeek): string {
  const date = week.dates[day];
  return date ? `${label}, ${dayAndMonth(date)}` : label;
}

/** "Неучебен ден: Коледа", or undefined on a teaching day. */
export function holidayText(day: string, week: TeachingWeek): string | undefined {
  const name = week.holidays[day];
  return name === undefined ? undefined : `Неучебен ден: ${name}`;
}
