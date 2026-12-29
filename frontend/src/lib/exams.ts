import type { Schemas } from '../api/client';
import { formatDate, parseDate } from './format';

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

/** "25.01.2027 г., понеделник" for an ISO date; the user never reads the ISO form (design D7.4). */
export function dateLabel(iso: string): string {
  return `${formatDate(iso)}, ${WEEKDAYS[new Date(utc(iso)).getUTCDay()]}`;
}

/** "25.01.2027 г." for an ISO date. */
export const shortDate = formatDate;

/** "25.01.2027", the form in which a date is typed into a field. */
export function typedDate(iso?: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * The settings the staff can change before a session is imported. The days are typed as
 * ДД.ММ.ГГГГ; an empty gap leaves the server's configured default for the session's kind.
 */
export interface SessionFields {
  firstDay: string;
  lastDay: string;
  minDaysBetween: string;
}

/** The server's default gap when a session sets none (docs/specs/exams/exam-planning.md). */
export const DEFAULT_GAP: Record<Schemas['ExamKind'], number> = { REGULAR: 4, RESIT: 1 };

export type SessionErrors = Partial<Record<keyof SessionFields, string>>;

/**
 * Why the dates or the gap cannot be used, per field. The gap is the smallest number of days
 * between two exams of the same group, so it must be a whole number of at least 1 and fit into the
 * session.
 */
export function validateSession(fields: SessionFields): SessionErrors {
  const errors: SessionErrors = {};
  const first = parseDate(fields.firstDay);
  const last = parseDate(fields.lastDay);
  if (!fields.firstDay.trim()) errors.firstDay = 'Въведете първия ден на сесията, например 25.01.2027.';
  else if (!first) errors.firstDay = 'Неразпозната дата. Въведете я като ДД.ММ.ГГГГ, например 25.01.2027.';
  if (!fields.lastDay.trim()) errors.lastDay = 'Въведете последния ден на сесията, например 12.02.2027.';
  else if (!last) errors.lastDay = 'Неразпозната дата. Въведете я като ДД.ММ.ГГГГ, например 12.02.2027.';
  const length = first && last ? (utc(last) - utc(first)) / DAY : undefined;
  if (length !== undefined && length < 0) {
    errors.lastDay = 'Последният ден е преди първия. Изберете по-късна дата.';
  }
  const gap = fields.minDaysBetween.trim();
  if (gap === '') {
    // empty: the server's default for the session's kind applies
  } else if (!/^\d+$/.test(gap) || Number(gap) < 1) {
    errors.minDaysBetween = 'Въведете цяло число дни, поне 1.';
  } else if (length !== undefined && length >= 0 && Number(gap) > length) {
    errors.minDaysBetween = `Сесията е ${length + 1} дни; между два изпита не може да има повече от ${length} дни.`;
  }
  return errors;
}

/**
 * The document with the changed settings and non-exam days, for valid fields. An empty gap is left
 * out, so the server uses its configured default instead of a value the user never chose.
 */
export function withSettings(doc: ExamSessionInput, fields: SessionFields, nonExamDays: string[]): ExamSessionInput {
  const session: ExamSessionSettings = {
    ...doc.session,
    firstDay: parseDate(fields.firstDay) ?? fields.firstDay,
    lastDay: parseDate(fields.lastDay) ?? fields.lastDay,
  };
  const gap = fields.minDaysBetween.trim();
  if (gap === '') delete session.minDaysBetween;
  else session.minDaysBetween = Number(gap);
  return { ...doc, session, nonExamDays };
}

/** Reads a session document; the error is a sentence for the user. */
export function parseSessionDocument(text: string): { doc?: ExamSessionInput; error?: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: 'Файлът не е във формат JSON. Изберете файла на сесията (.json) и опитайте отново.' };
  }
  const doc = value as Partial<ExamSessionInput> | null;
  if (!doc || typeof doc !== 'object' || !doc.session || !Array.isArray(doc.exams)) {
    return { error: 'Във файла липсват настройките на сесията или изпитите. Допълнете го или изберете друг файл.' };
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

const SESSION_LABEL: Record<Schemas['ExamKind'], string> = { REGULAR: 'Редовна сесия', RESIT: 'Поправителна сесия' };

/**
 * "Редовна сесия, редовно обучение, 25.01.2027 г.–12.02.2027 г.": what tells sessions apart. The
 * server gives a session without a name the same text (`ExamScheduleService.defaultName`).
 */
export function sessionLabel(s: Pick<ExamScheduleStatus, 'kind' | 'studyForm' | 'firstDay' | 'lastDay'>): string {
  return `${SESSION_LABEL[s.kind]}, ${FORM_LABEL[s.studyForm]}, ${shortDate(s.firstDay)}–${shortDate(s.lastDay)}`;
}

/** The state a visitor reads: "Публикуван на 20.12.2026 г.", without a word about rules. */
export function publishedLabel(run: Pick<ExamScheduleStatus, 'publishedAt'>): string {
  if (!run.publishedAt) return 'Публикуван';
  const date = new Date(run.publishedAt);
  const iso = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  return `Публикуван на ${formatDate(iso)}`;
}
