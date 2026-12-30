import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SubstitutionsTable } from './SubstitutionsTable';

describe('SubstitutionsTable', () => {
  it('lists classes that need a substitute', () => {
    render(
      <SubstitutionsTable
        needs={[
          {
            date: '2026-09-15', dayLabel: 'вторник', week: 1, teacherId: 't', teacherName: 'М. Тодорова',
            reason: 'ДЗ', from: '09:00', to: '17:00', status: 'NEEDED', subject: 'ИКТ', typeLabel: 'л.',
            start: '09:15', end: '11:00', room: '212 Е', groups: ['Агрономство 1к. 1а'],
          },
          {
            date: '2026-09-09', dayLabel: 'сряда', week: 0, teacherId: 't', teacherName: 'М. Тодорова',
            reason: 'ДЗ', from: '09:00', to: '17:00', status: 'OUTSIDE_TERM', groups: [],
          },
        ]}
      />,
    );
    expect(screen.getByText('нужен заместник')).toBeInTheDocument();
    expect(screen.getByText('л. ИКТ')).toBeInTheDocument();
    expect(screen.getByText('15.09.2026 г. (вторник)')).toBeInTheDocument();
    expect(screen.getByText('извън семестъра')).toBeInTheDocument();
  });

  it('marks a class that is recorded as not held with „отпада“, because nobody has to cover it (#889)', () => {
    const need = {
      date: '2026-09-15', dayLabel: 'вторник', week: 1, teacherId: 't', teacherName: 'М. Тодорова', reason: 'ДЗ',
      from: '09:00', to: '17:00', status: 'NEEDED' as const, subject: 'ИКТ', typeLabel: 'л.', start: '09:15', end: '11:00',
      room: '212 Е', groups: ['Агрономство 1к. 1а'],
    };
    const { rerender } = render(<SubstitutionsTable needs={[{ ...need, cancelled: true }]} />);
    expect(screen.getByText('отпада')).toBeInTheDocument();
    expect(screen.queryByText('нужен заместник')).not.toBeInTheDocument();

    rerender(<SubstitutionsTable needs={[{ ...need, cancelled: false }]} />);
    expect(screen.getByText('нужен заместник')).toBeInTheDocument();
    expect(screen.queryByText('отпада')).not.toBeInTheDocument();
  });

  it('says when there is nothing to cover', () => {
    render(<SubstitutionsTable needs={[]} />);
    expect(screen.getByText('Няма отсъствия с дати.')).toBeInTheDocument();
  });
});
