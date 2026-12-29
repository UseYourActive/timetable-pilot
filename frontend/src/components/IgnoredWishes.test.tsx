import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { IgnoredWish } from '../api/client';
import { IgnoredWishes } from './IgnoredWishes';

const EMPTY = 'Всички желания на преподавателите са спазени.';
/** The texts as the server writes them (`TeacherPreference`, `ExamExplainer.describeFact`, `PreferenceExplainer`). */
const missed: IgnoredWish = {
  teacher: 'Иванов',
  kind: 'UNAVAILABLE',
  wish: 'Иванов: не може 03.02.2027',
  exam: 'Математика 2 (sit2-math) – 03.02.2027 09:00, 201 [СИТ, 2 курс, 1 група]',
  reason: 'Би нарушило твърдо правило: 04.02.2027 09:00 – E3 Дни между изпитите',
};
const withoutExam = (teacher: string, wish: string): IgnoredWish => ({
  teacher,
  kind: 'PREFERRED',
  wish: `${teacher}: ${wish}`,
  reason: 'Преподавателят няма изпит в тази сесия',
});

describe('IgnoredWishes', () => {
  it('shows each wish with its exam and reason, the dates as ДД.ММ.ГГГГ г.', () => {
    render(<IgnoredWishes wishes={[missed, { ...missed, teacher: 'Петров', wish: 'Петров: предпочита петък' }]} />);
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Желание', 'Изпит', 'Причина']);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'Иванов: не може 03.02.2027 г.',
      'Математика 2 (sit2-math) – 03.02.2027 г. 09:00, 201 [СИТ, 2 курс, 1 група]',
      'Би нарушило твърдо правило: 04.02.2027 г. 09:00 – E3 Дни между изпитите',
    ]);
    expect(rows[1]).toHaveTextContent('Петров: предпочита петък');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names a teacher without an exam once in a warning above the table, not in it', () => {
    render(
      <IgnoredWishes
        wishes={[missed, withoutExam('Ивнов', 'петък'), withoutExam('Ивнов', 'сряда'), withoutExam('Петрв', 'петък')]}
      />,
    );
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent('Тези преподаватели нямат изпит в сесията. Проверете имената: Ивнов, Петрв.');
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(table).not.toHaveTextContent('Ивнов');
    expect(warning.compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('shows only the warning when no exam misses a wish', () => {
    render(<IgnoredWishes wishes={[withoutExam('Ивнов', 'петък')]} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Ивнов');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it('confirms an empty list without a table', () => {
    render(<IgnoredWishes wishes={[]} />);
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows 50 of 60 wishes, and the rest on request', () => {
    render(<IgnoredWishes wishes={Array.from({ length: 60 }, (_, i) => ({ ...missed, wish: `Желание ${i + 1}` }))} />);
    expect(screen.getAllByRole('row')).toHaveLength(51);
    expect(screen.queryByText('Желание 51')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Покажи още/ }));
    expect(screen.getAllByRole('row')).toHaveLength(61);
    expect(screen.getByText('Желание 60')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Покажи още/ })).not.toBeInTheDocument();
  });
});
