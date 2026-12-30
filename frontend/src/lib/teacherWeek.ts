import type { Sheet, SheetEntry } from '../api/client';
import { DAYS, datedLabel, holidayText, runsIn, type TeachingWeek } from './teachingWeek';

/** One class of a teacher, with everybody who attends it. */
export interface TeacherClass {
  entry: SheetEntry;
  /**
   * One text per specialty, course and language: "СИТ, 2 курс: група 1, група 2 (подгрупа а)".
   * Specialties with the same abbreviation are written with their full names.
   */
  groups: string[];
}

export interface TeacherDay {
  key: string;
  label: string;
  /** Only for part-time classes (R9), whose hours differ from the weekly ones. */
  date?: string;
  /** Text shown instead of the classes on a non-teaching day of the week. */
  holiday?: string;
  classes: TeacherClass[];
}

/** A class while the sheets are joined: the subgroups by sheet, because one sheet is one group. */
interface Joined {
  entry: SheetEntry;
  label: string;
  attending: Map<Sheet, Set<string>>;
  /** The dates of all sheets: the sheet of a group with a shorter term can lack one. */
  cancelled: Set<string>;
}

const ALL_SUBGROUPS = '*';

/** The abbreviations that stand for more than one specialty in these sheets, such as "ЕЕЗ" in the sample. */
function sharedAbbreviations(sheets: readonly Sheet[]): Set<string> {
  const names = new Map<string, string>();
  const shared = new Set<string>();
  for (const { specialty, specialtyShort } of sheets) {
    if ((names.get(specialtyShort) ?? specialty) !== specialty) shared.add(specialtyShort);
    names.set(specialtyShort, specialty);
  }
  return shared;
}

function groupLabels(attending: Joined['attending'], shared: ReadonlySet<string>): string[] {
  const byCourse = new Map<string, string[]>();
  for (const [sheet, subgroups] of attending) {
    // As in DayView: the Bulgarian and the English group of a specialty must be told apart.
    const language = sheet.language === 'BULGARIAN' ? '' : ` (${sheet.language})`;
    const specialty = shared.has(sheet.specialtyShort) ? sheet.specialty : sheet.specialtyShort;
    const course = `${specialty}${language}, ${sheet.course} курс`;
    const names = [...subgroups].sort((a, b) => a.localeCompare(b, 'bg'));
    const only = subgroups.has(ALL_SUBGROUPS)
      ? ''
      : ` (${names.length === 1 ? 'подгрупа' : 'подгрупи'} ${names.join(', ')})`;
    byCourse.set(course, [...(byCourse.get(course) ?? []), `група ${sheet.group}${only}`]);
  }
  return [...byCourse].map(([course, groups]) => `${course}: ${groups.join(', ')}`);
}

/** The class with the dates of all its sheets on which it is not held; the entry itself when there is none. */
function withCancelled(entry: SheetEntry, cancelled: ReadonlySet<string>): SheetEntry {
  if (cancelled.size === 0) return entry;
  return { ...entry, cancelledDates: [...cancelled].sort((a, b) => a.localeCompare(b)) };
}

/** Weekly classes by weekday, then dated ones by date; within a day by first hour, then by first week. */
function inOrder({ entry: a }: Joined, { entry: b }: Joined): number {
  return (
    // ISO dates sort as text, and the empty text of a weekly class comes first.
    (a.date ?? '').localeCompare(b.date ?? '') ||
    DAYS.findIndex((d) => d === a.day) - DAYS.findIndex((d) => d === b.day) ||
    a.startHour - b.startHour ||
    (a.weekNumbers?.[0] ?? 0) - (b.weekNumbers?.[0] ?? 0) ||
    a.subject.localeCompare(b.subject, 'bg')
  );
}

/**
 * Joins the sheets of one teacher, one per group, into the days with classes: each class once
 * (by its `lessonId`) with all the groups of these sheets that attend it (F11). With a teaching
 * week, only the weekly classes of that week stay, under dated days; part-time classes (R9) all stay.
 */
export function teacherDays(sheets: readonly Sheet[], week?: TeachingWeek): TeacherDay[] {
  const lessons = new Map<string, Joined>();
  for (const sheet of sheets) {
    for (const entry of sheet.entries) {
      if (week && !entry.date && !runsIn(entry, week)) continue;
      let joined = lessons.get(entry.lessonId);
      if (!joined) {
        const day = sheet.days.find((d) => d.day === entry.day && (d.date ?? '') === (entry.date ?? ''));
        joined = { entry, label: day?.label ?? '', attending: new Map(), cancelled: new Set() };
        lessons.set(entry.lessonId, joined);
      }
      for (const date of entry.cancelledDates ?? []) joined.cancelled.add(date);
      const subgroups = joined.attending.get(sheet) ?? new Set();
      joined.attending.set(sheet, subgroups.add(entry.subgroup));
    }
  }
  const shared = sharedAbbreviations(sheets);
  const days = new Map<string, TeacherDay>();
  for (const { entry, label, attending, cancelled } of [...lessons.values()].sort(inOrder)) {
    const key = entry.date ?? entry.day;
    // The server writes a missing date as null, whatever the contract says.
    const day = days.get(key) ?? {
      key,
      label: week && !entry.date ? datedLabel(label, entry.day, week) : label,
      date: entry.date ?? undefined,
      holiday: week && !entry.date ? holidayText(entry.day, week) : undefined,
      classes: [],
    };
    day.classes.push({ entry: withCancelled(entry, cancelled), groups: groupLabels(attending, shared) });
    days.set(key, day);
  }
  return [...days.values()];
}

/** The weekly classes of a teacher on a weekday of a teaching week, each once (F2); part-time classes are left out. */
export function weeklyClassesOn(sheets: readonly Sheet[], week: TeachingWeek, date: string): TeacherClass[] {
  return teacherDays(sheets, week)
    .filter((day) => !day.date && week.dates[day.key] === date)
    .flatMap((day) => day.classes);
}
