import type { SheetEntry, TimeGrid, TimetableStatus } from '../api/client';

/** "7¹⁵" style hour label parts, as on the official sheet. */
export function hourParts(time: string): { hour: string; minutes: string } {
  const [hour, minutes] = time.split(':');
  return { hour: String(Number(hour)), minutes };
}

/** Text of one class in a cell, following the official sheet. */
export function entryLines(entry: SheetEntry): string[] {
  const weeks = entry.weeks ? `(${entry.weeks}) ` : '';
  if (entry.type === 'LECTURE') {
    return [`${weeks}${entry.typeLabel} ${entry.subjectShort}`, entry.teacher, entry.room];
  }
  const prefix = entry.subgroup === '*' ? '' : `${entry.subgroup}) `;
  return [`${weeks}${prefix}${entry.typeLabel} ${entry.subjectShort} - ${entry.room}`];
}

/** Progress of a run in percent, from its start time and time limit. */
export function progress(run: TimetableStatus, now: number = Date.now()): number {
  if (run.status !== 'SOLVING') return 100;
  const limit = (run.timeLimitSeconds ?? 60) * 1000;
  const elapsed = now - new Date(run.createdAt).getTime();
  return Math.max(0, Math.min(99, Math.round((elapsed / limit) * 100)));
}

export function statusLabel(run: TimetableStatus): string {
  switch (run.status) {
    case 'SOLVING':
      return 'Генерира се';
    case 'SOLVED':
      return run.feasible ? 'Готов, без нарушения на твърдите правила' : 'Готов, с нарушения';
    default:
      return 'Грешка';
  }
}

export function formatDateTime(iso?: string): string {
  return iso ? new Date(iso).toLocaleString('bg-BG') : '';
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
};
