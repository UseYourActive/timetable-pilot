import type { ExamProposal, Schemas } from '../api/client';
import { formatDate, formatDay, parseDate, solvedLabel } from './format';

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

const WEEKDAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
/** The server plans no longer session (`PeriodLimit.MAX_DAYS`) and refuses it with a reason of its own. */
const MAX_SESSION_DAYS = 366;

/**
 * Why no day is left for an exam, at the field that has to change: the session lies only on weekdays
 * without exams, or the days without exams cover the rest. Without weekdays in the document exams are
 * held from Monday to Saturday, as on the server (`ExamProblemBuilder`).
 */
export function noExamDay(
  fields: SessionFields,
  nonExamDays: string[],
  weekdays?: readonly string[] | null,
): { lastDay?: string; nonExamDays?: string } | undefined {
  const first = parseDate(fields.firstDay);
  const last = parseDate(fields.lastDay);
  if (!first || !last || last < first) return undefined;
  const length = (utc(last) - utc(first)) / DAY + 1;
  if (length > MAX_SESSION_DAYS) return undefined;
  const held = weekdays?.length ? weekdays : WEEKDAY_NAMES.slice(1);
  const open = Array.from({ length }, (_, i) => new Date(utc(first) + i * DAY)).filter((d) =>
    held.includes(WEEKDAY_NAMES[d.getUTCDay()]),
  );
  if (open.length === 0) {
    return {
      lastDay: weekdays?.length
        ? 'В този период няма ден за изпити според дните от седмицата във файла. Изберете по-късна дата.'
        : 'В този период няма ден за изпити: в неделя не се провеждат. Изберете по-късна дата.',
    };
  }
  return open.every((d) => nonExamDays.includes(d.toISOString().slice(0, 10)))
    ? { nonExamDays: 'Не остава нито един ден за изпити. Махнете дата оттук или удължете сесията.' }
    : undefined;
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

/** An existing day in the form of the file, "2027-01-25". */
const isIsoDay = (value: unknown) => typeof value === 'string' && parseDate(value) === value;

/**
 * What is wrong with the fields the form uses, one sentence per field with its name in the file. The
 * dates, the gap and the non-exam days may be missing (the form or the server's default fills them);
 * the kind and the study form may not, since the form cannot change them. The server checks the exams.
 */
function fieldProblems(session: Record<string, unknown>, nonExamDays: unknown): string[] {
  const problems: string[] = [];
  if (!Object.keys(KIND_LABEL).includes(session.kind as string)) {
    problems.push('Полето „kind“ (вид на сесията) трябва да е "REGULAR" или "RESIT".');
  }
  if (!Object.keys(FORM_LABEL).includes(session.studyForm as string)) {
    problems.push('Полето „studyForm“ (форма на обучение) трябва да е "FULL_TIME" или "PART_TIME".');
  }
  if (session.firstDay != null && !isIsoDay(session.firstDay)) {
    problems.push('Полето „firstDay“ (първи ден) трябва да е съществуваща дата в кавички, например "2027-01-25".');
  }
  if (session.lastDay != null && !isIsoDay(session.lastDay)) {
    problems.push('Полето „lastDay“ (последен ден) трябва да е съществуваща дата в кавички, например "2027-02-12".');
  }
  if (session.minDaysBetween != null && typeof session.minDaysBetween !== 'number') {
    problems.push('Полето „minDaysBetween“ (най-малко дни между изпитите) трябва да е число без кавички, например 3.');
  }
  if (nonExamDays != null && !(Array.isArray(nonExamDays) && nonExamDays.every(isIsoDay))) {
    problems.push('Полето „nonExamDays“ (дни без изпити) трябва да е списък от дати, например ["2027-02-01"].');
  }
  return problems;
}

/** Reads a session document; the error is a text for the user that names each wrong field. */
export function parseSessionDocument(text: string): { doc?: ExamSessionInput; error?: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: 'Файлът не е във формат JSON. Изберете файла на сесията (.json) и опитайте отново.' };
  }
  const doc = value as Partial<Record<keyof ExamSessionInput, unknown>> | null;
  if (!doc?.session || typeof doc.session !== 'object' || !Array.isArray(doc.exams)) {
    return { error: 'Във файла липсват настройките на сесията или изпитите. Допълнете го или изберете друг файл.' };
  }
  const problems = fieldProblems(doc.session as Record<string, unknown>, doc.nonExamDays);
  if (problems.length > 0) {
    return { error: `${problems.join(' ')} Поправете файла и го изберете отново.` };
  }
  return { doc: value as ExamSessionInput };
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
      return solvedLabel(run, 'изпити');
    default:
      return 'Грешка';
  }
}

/**
 * The schedules a new run of the session can start from (F2): the published one first, then the solved
 * drafts, the newest first.
 */
export function startSchedules(runs: ExamScheduleStatus[], sessionId: string): ExamScheduleStatus[] {
  const published = (r: ExamScheduleStatus) => Number(r.publication === 'PUBLISHED');
  return runs
    .filter(
      (r) =>
        r.sessionId === sessionId &&
        r.status === 'SOLVED' &&
        (r.publication === 'PUBLISHED' || r.publication === 'DRAFT'),
    )
    .sort(
      (a, b) =>
        published(b) - published(a) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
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
  return `Публикуван на ${formatDay(run.publishedAt)}`;
}

export type ProposedExam = Schemas['ExamInput'];

/** What staff typed for one exam; a field that was not touched is missing. */
export interface ExamEdit {
  /** Names separated by commas. */
  examiners?: string;
  students?: string;
}

/**
 * The proposal of the server with the choice of the staff. Ticks and edits are kept by exam id, so a
 * filter that hides a row never loses them.
 */
export interface ProposalChoice {
  proposal: ExamProposal;
  ticked: ReadonlySet<string>;
  edits: Readonly<Record<string, ExamEdit>>;
}

/** A new proposal: nothing is ticked, because the perfokarta does not say which disciplines have an exam. */
export function newChoice(proposal: ExamProposal): ProposalChoice {
  return { proposal, ticked: new Set(), edits: {} };
}

/** The choice with these exams ticked or not; all others stay as they are. */
export function withTicks(choice: ProposalChoice, ids: readonly string[], on: boolean): ProposalChoice {
  const ticked = new Set(choice.ticked);
  for (const id of ids) {
    if (on) ticked.add(id);
    else ticked.delete(id);
  }
  return { ...choice, ticked };
}

export function withEdit(choice: ProposalChoice, id: string, edit: ExamEdit): ProposalChoice {
  return { ...choice, edits: { ...choice.edits, [id]: { ...choice.edits[id], ...edit } } };
}

/** The different names in a text such as "Иван Иванов, Петър Петров". */
function names(text: string): string[] {
  return [...new Set(text.split(',').map((n) => n.trim()).filter((n) => n.length > 0))];
}

/** The text of the two fields of a row: what was typed, else what the server proposed. */
export function editedText(exam: ProposedExam, edit: ExamEdit | undefined): Required<ExamEdit> {
  return {
    examiners: edit?.examiners ?? exam.examiners.join(', '),
    students: edit?.students ?? String(exam.students),
  };
}

/** The largest number the server can read (a Java int). */
const MAX_STUDENTS = 2_147_483_647;

/** Why a ticked exam cannot be sent, per field. */
export function validateExam(exam: ProposedExam, edit: ExamEdit | undefined): ExamEdit {
  const text = editedText(exam, edit);
  const errors: ExamEdit = {};
  if (names(text.examiners).length === 0) errors.examiners = 'Въведете поне един изпитващ.';
  if (!/^\d+$/.test(text.students.trim()) || Number(text.students) < 1) {
    errors.students = 'Въведете цяло число, поне 1.';
  } else if (Number(text.students) > MAX_STUDENTS) {
    errors.students = 'Числото е твърде голямо. Въведете броя на студентите.';
  }
  return errors;
}

/** The ticked exams that cannot be sent, in the order of the list. */
export function invalidExams({ proposal, ticked, edits }: ProposalChoice): ProposedExam[] {
  return proposal.exams.filter((e) => ticked.has(e.id) && Object.keys(validateExam(e, edits[e.id])).length > 0);
}

/**
 * The full-time regular session of the ticked exams with their edits, or undefined when nothing is
 * ticked. The days are empty until `withSettings` puts in what staff type.
 */
export function sessionFromChoice({ proposal, ticked, edits }: ProposalChoice): ExamSessionInput | undefined {
  const exams = proposal.exams
    .filter((e) => ticked.has(e.id))
    .map((e) => {
      const edit = edits[e.id];
      return {
        ...e,
        ...(edit?.examiners === undefined ? {} : { examiners: names(edit.examiners) }),
        ...(edit?.students === undefined ? {} : { students: Number(edit.students) }),
      };
    });
  if (exams.length === 0) return undefined;
  return {
    session: {
      kind: 'REGULAR',
      studyForm: 'FULL_TIME',
      semester: proposal.semester,
      ...(proposal.academicYear === undefined ? {} : { academicYear: proposal.academicYear }),
      firstDay: '',
      lastDay: '',
    },
    exams,
  };
}

const LANGUAGE: Record<string, string> = { BULGARIAN: 'български', ENGLISH: 'английски' };

const distinct = <T>(values: T[]) => [...new Set(values)];

/** "1 (български)": the groups of an exam with their language of teaching. */
export function groupLabel(exam: ProposedExam): string {
  return distinct(
    (exam.groups ?? []).map((g) => (g.language ? `${g.group} (${LANGUAGE[g.language] ?? g.language})` : g.group)),
  ).join(', ');
}

export const specialtiesOf = (exam: ProposedExam) => distinct((exam.groups ?? []).map((g) => g.specialty));
export const coursesOf = (exam: ProposedExam) => distinct((exam.groups ?? []).map((g) => g.course));

/** "Бази от данни, Софтуерни и интернет технологии, 2 курс, група 1 (български)": tells the exams apart. */
export function examName(exam: ProposedExam): string {
  return `${exam.discipline}, ${specialtiesOf(exam).join(', ')}, ${coursesOf(exam).join(', ')} курс, група ${groupLabel(exam)}`;
}

export interface ProposalFilter {
  specialty?: string;
  course?: number;
}

export function filterProposal(exams: ProposedExam[], { specialty, course }: ProposalFilter): ProposedExam[] {
  return exams.filter((e) =>
    (e.groups ?? []).some(
      (g) => (specialty === undefined || g.specialty === specialty) && (course === undefined || g.course === course),
    ),
  );
}

/** The specialties and courses that occur in the proposal, sorted, for the filters. */
export function proposalOptions(exams: ProposedExam[]): { specialties: string[]; courses: number[] } {
  return {
    specialties: distinct(exams.flatMap(specialtiesOf)).sort((a, b) => a.localeCompare(b, 'bg')),
    courses: distinct(exams.flatMap(coursesOf)).sort((a, b) => a - b),
  };
}
