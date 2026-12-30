import { describe, expect, it } from 'vitest';
import {
  examName,
  examStatusLabel,
  filterProposal,
  groupLabel,
  invalidExams,
  newChoice,
  noExamDay,
  parseSessionDocument,
  proposalOptions,
  sessionFromChoice,
  startSchedules,
  validateExam,
  withEdit,
  withTicks,
  type ExamScheduleStatus,
  type ProposedExam,
} from './exams';
import { formatDateTime, runLabel } from './format';

const run = (over: Partial<ExamScheduleStatus>): ExamScheduleStatus => ({
  id: 'r',
  sessionId: 's',
  sessionName: 'Зимна сесия 2027',
  kind: 'REGULAR',
  studyForm: 'FULL_TIME',
  firstDay: '2027-01-25',
  lastDay: '2027-02-12',
  status: 'SOLVED',
  exams: 10,
  createdAt: '2026-12-01T10:00:00Z',
  ...over,
});

describe('examStatusLabel', () => {
  it.each<[string, Partial<ExamScheduleStatus>]>([
    ['Готов, без нарушения на твърдите правила', { feasible: true, hardScore: 0, unassigned: 0 }],
    ['Готов, с нарушения и неразпределени изпити', { feasible: false, hardScore: -6, unassigned: 5 }],
    ['Готов, с нарушения', { feasible: false, hardScore: -6, unassigned: 0 }],
    ['Готов, с неразпределени изпити', { feasible: false, hardScore: 0, unassigned: 5 }],
    ['Готов, с неразпределени изпити', { feasible: false, unassigned: 5 }],
    ['Готов, без оценка', { feasible: false }],
  ])('says what is wrong with a solved run: %s for %o', (label, over) => {
    expect(examStatusLabel(run(over))).toBe(label);
  });

  it('labels a run that is not solved', () => {
    expect(examStatusLabel(run({ status: 'SOLVING' }))).toBe('Генерира се');
    expect(examStatusLabel(run({ status: 'FAILED' }))).toBe('Грешка');
  });
});

describe('startSchedules', () => {
  const at = (id: string, day: string, over: Partial<ExamScheduleStatus> = {}) =>
    run({ id, createdAt: `2026-12-${day}T10:00:00Z`, publication: 'DRAFT', ...over });
  const offered = (runs: ExamScheduleStatus[]) => startSchedules(runs, 's').map((r) => r.id);

  it('offers the published schedule first, then the solved drafts, the newest first', () => {
    const runs = [at('old', '01'), at('new', '09'), at('published', '02', { publication: 'PUBLISHED' }), at('middle', '05')];
    expect(offered(runs)).toEqual(['published', 'new', 'middle', 'old']);
    expect(offered([...runs].reverse())).toEqual(['published', 'new', 'middle', 'old']);
  });

  it('leaves out solving, failed and cancelled runs and those of another session', () => {
    expect(
      offered([
        at('solving', '04', { status: 'SOLVING', publication: undefined }),
        at('failed', '03', { status: 'FAILED', publication: undefined }),
        at('cancelled', '02', { publication: 'CANCELLED' }),
        at('other', '01', { sessionId: 'other' }),
      ]),
    ).toEqual([]);
  });

  it('names each by creation time, score and state', () => {
    const published = at('p', '02', { publication: 'PUBLISHED', score: '0hard/-182soft' });
    expect(runLabel(published)).toBe(`${formatDateTime(published.createdAt)} — 0hard/-182soft (Публикуван)`);
    expect(runLabel(at('d', '03'))).toBe(`${formatDateTime('2026-12-03T10:00:00Z')} — без оценка (Чернова)`);
  });
});

describe('parseSessionDocument', () => {
  const session = { kind: 'REGULAR', studyForm: 'FULL_TIME', firstDay: '2027-01-25', lastDay: '2027-02-12', minDaysBetween: 3 };
  const valid = { session, nonExamDays: ['2027-02-01'], exams: [] };
  const withSession = (over: object) => ({ ...valid, session: { ...session, ...over } });

  it.each<[string, unknown]>([
    ['kind', withSession({ kind: 'WINTER' })],
    ['kind', withSession({ kind: undefined })],
    ['kind', withSession({ kind: 'toString' })],
    ['studyForm', withSession({ studyForm: 'EVENING' })],
    ['studyForm', withSession({ studyForm: 1 })],
    ['firstDay', withSession({ firstDay: 20270125 })],
    ['firstDay', withSession({ firstDay: '25.01.2027' })],
    ['lastDay', withSession({ lastDay: ['2027-02-12'] })],
    ['lastDay', withSession({ lastDay: '2027-02-30' })],
    ['minDaysBetween', withSession({ minDaysBetween: '3' })],
    ['nonExamDays', { ...valid, nonExamDays: '2027-02-01' }],
    ['nonExamDays', { ...valid, nonExamDays: [20270201] }],
  ])('names the wrong field %s and gives no document for %j', (field, value) => {
    const { doc, error } = parseSessionDocument(JSON.stringify(value));
    expect(doc).toBeUndefined();
    expect(error?.match(/„\w+“/g)).toEqual([`„${field}“`]);
    expect(error).toContain('Поправете файла и го изберете отново.');
  });

  it('names every wrong field at once', () => {
    const { error } = parseSessionDocument(JSON.stringify({ ...withSession({ kind: 'X', firstDay: 1 }), nonExamDays: {} }));
    expect(error?.match(/„\w+“/g)).toEqual(['„kind“', '„firstDay“', '„nonExamDays“']);
  });

  it.each<[string, unknown]>([
    ['every field', valid],
    ['no dates, gap or non-exam days, which the form or the server fills', { session: { kind: 'RESIT', studyForm: 'PART_TIME' }, exams: [] }],
    ['a gap the form explains at its field', withSession({ minDaysBetween: 0 })],
  ])('accepts a document with %s', (_, value) => {
    expect(parseSessionDocument(JSON.stringify(value))).toEqual({ doc: value });
  });

  it.each(['null', '3', '{}', '{"session": "x", "exams": []}', '{"session": {}, "exams": 1}'])(
    'says that the settings or the exams are missing in %s',
    (text) => {
      expect(parseSessionDocument(text)).toEqual({
        error: 'Във файла липсват настройките на сесията или изпитите. Допълнете го или изберете друг файл.',
      });
    },
  );
});

describe('an exam session from a proposal', () => {
  const exam = (id: string, specialty: string, course: number, language = 'BULGARIAN'): ProposedExam => ({
    id,
    discipline: `Дисциплина ${id}`,
    examiners: ['Иван Иванов'],
    students: 30,
    groups: [{ specialty, course, group: '1', language }],
  });
  const a = exam('a', 'СИТ', 2);
  const b = exam('b', 'КСТ', 10);
  const c = exam('c', 'СИТ', 3, 'ENGLISH');
  const choice = newChoice({ semester: 'LETEN', academicYear: 2026, exams: [a, b, c] });

  it('starts without a tick and then gives no session', () => {
    expect(choice.ticked.size).toBe(0);
    expect(sessionFromChoice(choice)).toBeUndefined();
  });

  it('takes the ticked exams with their edits, in the order of the list', () => {
    const edited = withEdit(
      withEdit(withEdit(withTicks(choice, ['c', 'a'], true), 'a', { students: ' 45 ' }), 'a', {
        examiners: 'Петър Петров, , Анна Ананиева,Петър Петров',
      }),
      'b',
      { students: '7' },
    );
    expect(sessionFromChoice(edited)).toEqual({
      session: { kind: 'REGULAR', studyForm: 'FULL_TIME', semester: 'LETEN', academicYear: 2026, firstDay: '', lastDay: '' },
      exams: [{ ...a, students: 45, examiners: ['Петър Петров', 'Анна Ананиева'] }, c],
    });
  });

  it('leaves out an academic year the proposal does not name', () => {
    const doc = sessionFromChoice(withTicks(newChoice({ semester: 'ZIMEN', exams: [a] }), ['a'], true));
    expect(doc?.session).not.toHaveProperty('academicYear');
  });

  it('unticks only the given exams and does not change the choice before', () => {
    const all = withTicks(choice, ['a', 'b', 'c'], true);
    expect([...withTicks(all, ['b'], false).ticked]).toEqual(['a', 'c']);
    expect(all.ticked.size).toBe(3);
  });

  it.each(['', '0', '-3', '2.5', '2,5', 'много'])('refuses "%s" students', (students) => {
    expect(validateExam(a, { students })).toEqual({ students: 'Въведете цяло число, поне 1.' });
  });

  it('refuses more students than the server can read', () => {
    expect(validateExam(a, { students: '2147483647' })).toEqual({});
    expect(validateExam(a, { students: '2147483648' })).toEqual({
      students: 'Числото е твърде голямо. Въведете броя на студентите.',
    });
  });

  it.each(['', ' ', ', ,'])('refuses the examiners "%s"', (examiners) => {
    expect(validateExam(a, { examiners })).toEqual({ examiners: 'Въведете поне един изпитващ.' });
  });

  it('finds the wrong exams only among the ticked ones', () => {
    const wrong = withEdit(withEdit(choice, 'a', { students: '0' }), 'b', { examiners: '' });
    expect(invalidExams(wrong)).toEqual([]);
    expect(invalidExams(withTicks(wrong, ['b', 'c'], true))).toEqual([b]);
  });

  it('filters by specialty and course and offers their values in order', () => {
    expect(filterProposal([a, b, c], {})).toEqual([a, b, c]);
    expect(filterProposal([a, b, c], { specialty: 'СИТ' })).toEqual([a, c]);
    expect(filterProposal([a, b, c], { specialty: 'СИТ', course: 3 })).toEqual([c]);
    expect(proposalOptions([a, b, c])).toEqual({ specialties: ['КСТ', 'СИТ'], courses: [2, 3, 10] });
  });

  it('names the group with its language', () => {
    expect(groupLabel(c)).toBe('1 (английски)');
    expect(examName(a)).toBe('Дисциплина a, СИТ, 2 курс, група 1 (български)');
  });
});

describe('noExamDay', () => {
  const period = (firstDay: string, lastDay: string) => ({ firstDay, lastDay, minDaysBetween: '' });

  it('accepts a session with an exam day and leaves other mistakes to their own checks', () => {
    expect(noExamDay(period('16.01.2027', '17.01.2027'), [])).toBeUndefined();
    expect(noExamDay(period('', '17.01.2027'), [])).toBeUndefined();
    expect(noExamDay(period('18.01.2027', '17.01.2027'), [])).toBeUndefined();
    expect(noExamDay(period('17.01.2027', '17.01.2030'), [])).toBeUndefined();
  });

  it('blames the last day when the session has only a Sunday', () => {
    expect(noExamDay(period('17.01.2027', '17.01.2027'), [])).toEqual({
      lastDay: 'В този период няма ден за изпити: в неделя не се провеждат. Изберете по-късна дата.',
    });
  });

  it('blames the days without exams when they cover all others', () => {
    const covered = { nonExamDays: 'Не остава нито един ден за изпити. Махнете дата оттук или удължете сесията.' };
    expect(noExamDay(period('16.01.2027', '18.01.2027'), ['2027-01-16', '2027-01-18'])).toEqual(covered);
    expect(noExamDay(period('16.01.2027', '18.01.2027'), ['2027-01-16'])).toBeUndefined();
  });

  it('follows the weekdays of a session file', () => {
    expect(noExamDay(period('17.01.2027', '17.01.2027'), [], ['SUNDAY'])).toBeUndefined();
    expect(noExamDay(period('18.01.2027', '18.01.2027'), [], ['SUNDAY'])?.lastDay).toContain('във файла');
  });
});
