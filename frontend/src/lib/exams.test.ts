import { describe, expect, it } from 'vitest';
import { examStatusLabel, parseSessionDocument, type ExamScheduleStatus } from './exams';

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
