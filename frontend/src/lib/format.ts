import type { DatasetSummary, Schemas, SheetEntry, TimeGrid, TimetableStatus } from '../api/client';

/** "7¹⁵" style hour label parts, as on the official sheet. */
export function hourParts(time: string): { hour: string; minutes: string } {
  const [hour, minutes] = time.split(':');
  return { hour: String(Number(hour)), minutes };
}

/** The hours of the weekly or of the part-time grid (R9). */
export function hoursOf(grid: TimeGrid, partTime: boolean): TimeGrid['hours'] {
  return partTime && grid.partTimeHours?.length ? grid.partTimeHours : grid.hours;
}

/** "1 занятие", "2 занятия": a count with the singular or the plural form. */
export function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The days as the user reads them; the time grid of the server names only the teaching ones. */
export const WEEKDAYS: Record<Schemas['Weekday'], string> = {
  MONDAY: 'понеделник',
  TUESDAY: 'вторник',
  WEDNESDAY: 'сряда',
  THURSDAY: 'четвъртък',
  FRIDAY: 'петък',
  SATURDAY: 'събота',
  SUNDAY: 'неделя',
};

/** The room types as the user reads them. */
export const ROOM_TYPES: Record<Schemas['RoomType'], string> = {
  LECTURE_HALL: 'лекционна зала',
  SEMINAR_ROOM: 'семинарна зала',
  COMPUTER_LAB: 'компютърна лаборатория',
  SPORTS_HALL: 'спортна зала',
};

/** "3,1 %": a percentage with one decimal, as written in Bulgarian. */
export function formatPercent(value: number): string {
  return `${value.toFixed(1).replace('.', ',')} %`;
}

/** Text of one class in a cell, following the official sheet; on a room sheet (with `groups`) who is in the room. */
export function entryLines(entry: SheetEntry): string[] {
  const weeks = entry.weeks ? `(${entry.weeks}) ` : '';
  // The room is in the header of its own sheet, so the cell names the groups instead.
  if (entry.groups) return [`${weeks}${entry.typeLabel} ${entry.subjectShort}`, entry.teacher, entry.groups];
  if (entry.type === 'LECTURE') {
    return [`${weeks}${entry.typeLabel} ${entry.subjectShort}`, entry.teacher, entry.room];
  }
  const prefix = entry.subgroup === '*' ? '' : `${entry.subgroup}) `;
  return [`${weeks}${prefix}${entry.typeLabel} ${entry.subjectShort} - ${entry.room}`];
}

/** Progress of a run in percent, from its start time and time limit. */
export function progress(run: Pick<TimetableStatus, 'status' | 'timeLimitSeconds' | 'createdAt'>, now: number = Date.now()): number {
  if (run.status !== 'SOLVING') return 100;
  const limit = (run.timeLimitSeconds ?? 60) * 1000;
  const elapsed = now - new Date(run.createdAt).getTime();
  return Math.max(0, Math.min(99, Math.round((elapsed / limit) * 100)));
}

/**
 * What is wrong with a solved run: broken hard rules, classes or exams without a time or room, or
 * both. A run stopped before it had a score has no `hardScore`.
 */
export function solvedLabel(
  run: Pick<TimetableStatus, 'feasible' | 'hardScore' | 'unassigned'>,
  items: 'занятия' | 'изпити',
): string {
  if (run.feasible) return 'Готов, без нарушения на твърдите правила';
  const broken = (run.hardScore ?? 0) < 0;
  const unplaced = (run.unassigned ?? 0) > 0;
  if (broken && unplaced) return `Готов, с нарушения и неразпределени ${items}`;
  if (broken) return 'Готов, с нарушения';
  if (unplaced) return `Готов, с неразпределени ${items}`;
  return 'Готов, без оценка';
}

export function statusLabel(run: TimetableStatus): string {
  switch (run.status) {
    case 'SOLVING':
      return 'Генерира се';
    case 'SOLVED':
      return solvedLabel(run, 'занятия');
    default:
      return 'Грешка';
  }
}

/** State of a solved timetable as the planner reads it (draft, published, cancelled). */
export function publicationLabel(run: Pick<TimetableStatus, 'publication'>): string | undefined {
  switch (run.publication) {
    case 'DRAFT':
      return 'Чернова';
    case 'PUBLISHED':
      return 'Публикуван';
    case 'CANCELLED':
      return 'Отменен';
    default:
      return undefined;
  }
}

/** "25.01.2027 г." for an ISO date (design D7.4); the user never reads the ISO form. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y} г.`;
}

/** "20.12.2026 г.": the day of a moment in the time zone of the user. */
export function formatDay(moment: string): string {
  const date = new Date(moment);
  const iso = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  return formatDate(iso);
}

/** A sentence of the server with its dates, ISO or "25.01.2027", written as "25.01.2027 г." (design D7.4). */
export function withReadableDates(text: string): string {
  return text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, formatDate).replace(/\b\d{2}\.\d{2}\.\d{4}\b(?!\s*г\.)/g, '$& г.');
}

/** The ISO date of one typed date (25.01.2027, 25.01.2027 г. or 2027-01-25), or undefined. */
export function parseDate(text: string): string | undefined {
  if (/[,;]/.test(text)) return undefined;
  const { dates, invalid } = parseDates(text);
  return dates.length === 1 && invalid.length === 0 ? dates[0] : undefined;
}

export function formatDateTime(iso?: string): string {
  return iso ? new Date(iso).toLocaleString('bg-BG') : '';
}

/**
 * Name of a timetable in a list. Visitors read when it was published, never the score; staff read the
 * name of its data (left out when the data is not in `datasets`), the creation time, score and state.
 */
export function timetableLabel(
  run: Pick<TimetableStatus, 'datasetId' | 'status' | 'score' | 'createdAt' | 'publication' | 'publishedAt'>,
  staff: boolean,
  datasets: Pick<DatasetSummary, 'id' | 'name'>[] = [],
): string {
  if (!staff) {
    return run.publishedAt
      ? `Публикуван на ${formatDateTime(run.publishedAt)}`
      : `Създаден на ${formatDateTime(run.createdAt)}`;
  }
  const name = datasets.find((d) => d.id === run.datasetId)?.name.trim();
  return [name, runLabel(run)].filter(Boolean).join(' — ');
}

/** "30.12.2026 г., 11:20:05 ч. — 0hard/-182soft (Публикуван)": what tells the runs of the same data or session apart. */
export function runLabel(run: Pick<TimetableStatus, 'status' | 'score' | 'createdAt' | 'publication'>): string {
  const score = run.status === 'SOLVING' ? 'генерира се' : (run.score ?? 'без оценка');
  const state = publicationLabel(run);
  const parts = `${formatDateTime(run.createdAt)} — ${score}`;
  return state ? `${parts} (${state})` : parts;
}

/** The fallback grid used before /api/time-grid answers (matches the backend). */
export const DEFAULT_GRID: TimeGrid = {
  days: [
    { day: 'MONDAY', label: 'понеделник' },
    { day: 'TUESDAY', label: 'вторник' },
    { day: 'WEDNESDAY', label: 'сряда' },
    { day: 'THURSDAY', label: 'четвъртък' },
    { day: 'FRIDAY', label: 'петък' },
  ],
  hours: [
    ['07:15', '08:00', 1], ['08:15', '09:00', 1], ['09:15', '10:00', 2], ['10:15', '11:00', 2],
    ['11:15', '12:00', 3], ['12:00', '12:45', 3], ['13:30', '14:15', 4], ['14:15', '15:00', 4],
    ['15:15', '16:00', 5], ['16:15', '17:00', 5], ['17:15', '18:00', 6], ['18:15', '19:00', 6],
    ['19:15', '20:00', 7],
  ].map(([start, end, period], i) => ({
    index: i + 1,
    start: start as string,
    end: end as string,
    period: period as number,
    lunchAfter: i === 5,
  })),
  // The starts a weekly class may use (R1): 2-hour classes on every period, 3-hour ones also 8:15 and 14:15.
  classStartHours: [1, 3, 5, 7, 9, 11],
  longClassStartHours: [1, 2, 3, 7, 8, 9, 11],
};

/** The column labels of a part-time sheet (R9): 12:15–13:00 and the break 13:15–14:00. */
DEFAULT_GRID.partTimeHours = DEFAULT_GRID.hours.map((h) =>
  h.index === 6
    ? { ...h, start: '12:15', end: '13:00' }
    : h.index === 7
      ? { ...h, start: '13:15', end: '14:00' }
      : h,
);

/**
 * A list of dates typed by staff, separated by "," or ";" (the days without exams), as ISO dates.
 * Accepts 2026-09-07 and the usual Bulgarian 07.09.2026 (also "07.09.2026 г."); anything else, or a
 * day that does not exist, is returned as invalid.
 */
export function parseDates(text: string): { dates: string[]; invalid: string[] } {
  const dates: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[,;]/).map((d) => d.trim()).filter((d) => d.length > 0)) {
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    const bg = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(\s*г\.?)?$/.exec(raw);
    const [y, m, d] = iso
      ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
      : bg
        ? [Number(bg[3]), Number(bg[2]), Number(bg[1])]
        : [Number.NaN, Number.NaN, Number.NaN];
    const date = new Date(Date.UTC(y, m - 1, d));
    if (Number.isNaN(date.getTime()) || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
      invalid.push(raw);
    } else {
      dates.push(date.toISOString().slice(0, 10));
    }
  }
  return { dates, invalid };
}
