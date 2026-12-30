import type { Sheet } from '../api/client';
import { formatDate } from './format';
import { isPartTime } from './teachingWeek';

/**
 * The name of a sheet for a screen reader (F14). A part-time group has one sheet per week (R9), so its name ends
 * with the first and the last day of that week: „Разпис … 3 курс група 1, 31.08.2026 г. – 05.09.2026 г.“ (#935).
 */
export function sheetName(sheet: Sheet): string {
  if (sheet.room) return `Разпис на зала ${sheet.room.id}`;
  const language = sheet.language === 'BULGARIAN' ? '' : ` (${sheet.language})`;
  const name = `Разпис ${sheet.specialty} ${sheet.course} курс група ${sheet.group}${language}`;
  if (!isPartTime(sheet)) return name;
  const dates = sheet.days.flatMap((day) => (day.date ? [formatDate(day.date)] : []));
  // A week with a single day is named by that day alone.
  return `${name}, ${[...new Set([dates[0], dates[dates.length - 1]])].join(' – ')}`;
}
