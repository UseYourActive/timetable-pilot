import type { Sheet, SheetEntry, TimeGrid, TimetableStatus } from '../api/client';
import { counted, formatDate, hourParts, hoursOf } from './format';
import { localDate } from './teachingWeek';

/** What a published timetable changed against the one published before it (F2, #895). */

/**
 * "променено: беше понеделник, 9:15, зала 202 ТВ" for a class that moved, or undefined. A part-time class (R9) has
 * its earlier date instead of the weekday, and its hour from the part-time grid.
 */
export function earlierText({ earlier }: SheetEntry, grid: TimeGrid): string | undefined {
  // The server may write a missing value as null, whatever the contract says.
  if (!earlier) return undefined;
  const { day, date, startHour, room } = earlier;
  const start = hoursOf(grid, !!date).find((h) => h.index === startHour)?.start;
  const { hour, minutes } = hourParts(start ?? '');
  // The grid names Monday to Friday; the only other day of the contract is Saturday.
  return [
    `променено: беше ${date ? formatDate(date) : (grid.days.find((d) => d.day === day)?.label ?? 'събота')}`,
    start ? `${hour}:${minutes}` : `${startHour} час`,
    `зала ${room}`,
  ].join(', ');
}

/** How many classes of the sheets have moved; a class of several groups is on several sheets and counts once. */
export function movedCount(sheets: readonly Sheet[]): number {
  return new Set(sheets.flatMap((sheet) => sheet.entries.filter((e) => e.earlier).map((e) => e.lessonId))).size;
}

/**
 * "Публикуван на 12.10.2026 г. 2 преместени занятия спрямо предишния публикуван разпис."; only the date when there is
 * no timetable to compare with, and undefined when the date is not known.
 */
export function publishedLine(run: TimetableStatus | undefined, moved: number): string | undefined {
  if (!run?.publishedAt) return undefined;
  const published = `Публикуван на ${formatDate(localDate(new Date(run.publishedAt)))}`;
  if (!run.replacedTimetableId) return published;
  const classes = moved === 0 ? 'Няма преместени занятия' : counted(moved, 'преместено занятие', 'преместени занятия');
  return `${published} ${classes} спрямо предишния публикуван разпис.`;
}
