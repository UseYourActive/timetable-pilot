import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CalendarLink, StudentExam } from '../api/client';
import { dateLabel, KIND_LABEL, type ScheduledExam } from '../lib/exams';
import { StudentExamList } from './StudentExamList';

const TODAY = '2027-01-20';

const exam = (fields: Partial<ScheduledExam>, examScheduleId = 'a'): StudentExam => ({
  examScheduleId,
  studyForm: 'FULL_TIME',
  exam: {
    id: '1', discipline: 'Физика', kind: 'REGULAR', examiners: ['Иванов', 'Петров'], groups: ['СИТ 2 к. гр. 1'],
    students: 30, durationHours: 3, date: '2027-01-25', start: '08:00', room: '201', ...fields,
  },
});
const calendars: CalendarLink[] = [
  { key: 'g1', name: 'СИТ, 2 курс, група 1', kind: 'GROUP', url: '/api/exam-calendars/g1' },
  { key: 'g2', name: 'СИТ, 2 курс', kind: 'GROUP', url: '/api/exam-calendars/g2' },
];
const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const day = (name: string) => within(screen.getByRole('region', { name }));

describe('StudentExamList', () => {
  it('shows the exams from today on under their date and leaves out the past ones', () => {
    render(
      <StudentExamList
        today={TODAY}
        calendars={[]}
        exams={[
          exam({ id: '1', discipline: 'Физика' }),
          exam({ id: '2', discipline: 'Химия', date: '2027-01-19' }),
          exam({ id: '3', discipline: 'Днешен', date: TODAY }),
        ]}
      />,
    );
    expect(headings()).toEqual([dateLabel(TODAY), dateLabel('2027-01-25')]);
    const row = day(dateLabel('2027-01-25'));
    expect(row.getByText('Физика')).toBeInTheDocument();
    expect(row.getByText('08:00')).toBeInTheDocument();
    expect(row.getByText('зала 201')).toBeInTheDocument();
    expect(row.getByText('Иванов, Петров')).toBeInTheDocument();
    // Only staff move an exam (#870).
    expect(screen.queryByRole('button', { name: /^Премести/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Химия')).not.toBeInTheDocument();
  });

  it('groups the exams of one day in time order, also when two schedules use the same id', () => {
    render(
      <StudentExamList
        today={TODAY}
        calendars={[]}
        exams={[exam({ discipline: 'Физика', start: '13:30' }), exam({ discipline: 'Химия', start: '08:00' }, 'b')]}
      />,
    );
    expect(headings()).toEqual([dateLabel('2027-01-25')]);
    expect(screen.getAllByText(/^(Физика|Химия)$/).map((e) => e.textContent)).toEqual(['Химия', 'Физика']);
  });

  it('marks regular and resit exams', () => {
    render(
      <StudentExamList
        today={TODAY}
        calendars={[]}
        exams={[exam({ id: '1' }), exam({ id: '2', kind: 'RESIT', date: '2027-02-08' })]}
      />,
    );
    expect(day(dateLabel('2027-01-25')).getByText(KIND_LABEL.REGULAR)).toBeInTheDocument();
    expect(day(dateLabel('2027-02-08')).getByText(KIND_LABEL.RESIT)).toBeInTheDocument();
  });

  it('lists an exam without date last and says when the start and the room are missing', () => {
    render(
      <StudentExamList
        today={TODAY}
        calendars={[]}
        exams={[exam({ id: '1', discipline: 'Химия', date: undefined, start: undefined, room: undefined }), exam({ id: '2' })]}
      />,
    );
    expect(headings()).toEqual([dateLabel('2027-01-25'), 'без дата']);
    const row = day('без дата');
    expect(row.getByText('Химия')).toBeInTheDocument();
    expect(row.getByText('—')).toBeInTheDocument();
    expect(row.getByText('без зала')).toBeInTheDocument();
  });

  it('says that no exam is coming and still gives every calendar', () => {
    render(<StudentExamList today={TODAY} calendars={calendars} exams={[exam({ date: '2027-01-19' })]} />);
    expect(screen.getByText('Няма предстоящи изпити.')).toBeInTheDocument();
    expect(screen.queryByText('Физика')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Календар СИТ, 2 курс, група 1' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Календар СИТ, 2 курс' })).toBeInTheDocument();
  });
});
