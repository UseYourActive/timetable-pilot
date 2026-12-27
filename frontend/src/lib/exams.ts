import type { Schemas } from '../api/client';

export type ExamSessionInput = Schemas['ExamSessionInput'];
export type ExamSessionSettings = Schemas['ExamSessionSettings'];
export type ScheduledExam = Schemas['ScheduledExam'];
export type ExamScheduleStatus = Schemas['ExamScheduleStatus'];

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];

function utc(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** "25.01.2027, понеделник" for an ISO date; the user never reads the ISO form. */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}, ${WEEKDAYS[new Date(utc(iso)).getUTCDay()]}`;
}

/** "25.01.2027" for an ISO date. */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/** The settings the staff can change before a session is imported. */
export interface SessionFields {
  firstDay: string;
  lastDay: string;
  minDaysBetween: string;
}

export type SessionErrors = Partial<Record<keyof SessionFields, string>>;

/**
 * Why the dates or the gap cannot be used, per field. The gap is the smallest number of days
 * between two exams of the same group, so it must be a whole number of at least 1 and fit into the
 * session.
 */
export function validateSession(fields: SessionFields): SessionErrors {
  const errors: SessionErrors = {};
  if (!fields.firstDay) errors.firstDay = 'Изберете първия ден на сесията.';
  if (!fields.lastDay) errors.lastDay = 'Изберете последния ден на сесията.';
  const length = fields.firstDay && fields.lastDay ? (utc(fields.lastDay) - utc(fields.firstDay)) / DAY : undefined;
  if (length !== undefined && length < 0) {
    errors.lastDay = 'Последният ден е преди първия. Изберете по-късна дата.';
  }
  const gap = fields.minDaysBetween.trim();
  if (gap === '') {
    errors.minDaysBetween = 'Въведете най-малкия брой дни между два изпита.';
  } else if (!/^\d+$/.test(gap) || Number(gap) < 1) {
    errors.minDaysBetween = 'Въведете цяло число дни, поне 1.';
  } else if (length !== undefined && length >= 0 && Number(gap) > length) {
    errors.minDaysBetween = `Сесията е ${length + 1} дни; между два изпита не може да има повече от ${length} дни.`;
  }
  return errors;
}

/** The document with the changed settings and non-exam days. */
export function withSettings(doc: ExamSessionInput, fields: SessionFields, nonExamDays: string[]): ExamSessionInput {
  return {
    ...doc,
    session: {
      ...doc.session,
      firstDay: fields.firstDay,
      lastDay: fields.lastDay,
      minDaysBetween: Number(fields.minDaysBetween),
    },
    nonExamDays,
  };
}

/** Reads a session document; the error is a sentence for the user. */
export function parseSessionDocument(text: string): { doc?: ExamSessionInput; error?: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: 'Файлът не е във формат JSON.' };
  }
  const doc = value as Partial<ExamSessionInput> | null;
  if (!doc || typeof doc !== 'object' || !doc.session || !Array.isArray(doc.exams)) {
    return { error: 'Във файла липсват настройките на сесията или изпитите.' };
  }
  return { doc: doc as ExamSessionInput };
}

export interface ExamFilter {
  group?: string;
  teacher?: string;
}

/** The groups and teachers that occur in the exams, sorted, for the filters. */
export function filterOptions(exams: ScheduledExam[]): { groups: string[]; teachers: string[] } {
  const groups = new Set<string>();
  const teachers = new Set<string>();
  for (const exam of exams) {
    exam.groups.forEach((g) => groups.add(g));
    exam.examiners.forEach((t) => teachers.add(t));
  }
  const sort = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b, 'bg'));
  return { groups: sort(groups), teachers: sort(teachers) };
}

export function filterExams(exams: ScheduledExam[], filter: ExamFilter): ScheduledExam[] {
  return exams.filter(
    (e) =>
      (!filter.group || e.groups.includes(filter.group)) && (!filter.teacher || e.examiners.includes(filter.teacher)),
  );
}

/** Exams by date in time order; unplaced exams come last under an empty date. */
export function byDate(exams: ScheduledExam[]): { date?: string; exams: ScheduledExam[] }[] {
  const days = new Map<string, ScheduledExam[]>();
  const unplaced: ScheduledExam[] = [];
  for (const exam of exams) {
    if (!exam.date) unplaced.push(exam);
    else days.set(exam.date, [...(days.get(exam.date) ?? []), exam]);
  }
  const result: { date?: string; exams: ScheduledExam[] }[] = [...days.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((date) => ({
      date,
      exams: days.get(date)!.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')),
    }));
  if (unplaced.length > 0) result.push({ exams: unplaced });
  return result;
}

export function examStatusLabel(run: ExamScheduleStatus): string {
  switch (run.status) {
    case 'SOLVING':
      return 'Генерира се';
    case 'SOLVED':
      return run.feasible ? 'Готов, без нарушения на твърдите правила' : 'Готов, с нарушения';
    default:
      return 'Грешка';
  }
}

export const KIND_LABEL: Record<Schemas['ExamKind'], string> = { REGULAR: 'редовна', RESIT: 'поправителна' };
export const FORM_LABEL: Record<ExamSessionSettings['studyForm'], string> = {
  FULL_TIME: 'редовно обучение',
  PART_TIME: 'задочно обучение',
};
