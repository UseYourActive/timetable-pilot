import { describe, expect, it } from 'vitest';
import { examStatusLabel, type ExamScheduleStatus } from './exams';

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
