import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ExamWeeklyCheck } from '../api/client';
import { WeeklyCheck } from './WeeklyCheck';

const checked: ExamWeeklyCheck = {
  state: 'CHECKED',
  timetableId: 't1',
  timetableName: 'ai-sit.json',
  publishedAt: '2026-12-20T10:00:00Z',
  classes: 12,
  uncheckedExaminers: [],
};
const without = (state: ExamWeeklyCheck['state']): ExamWeeklyCheck => ({ state, classes: 0, uncheckedExaminers: [] });
const examiners = (reason: 'NOT_FOUND' | 'AMBIGUOUS', count: number) =>
  Array.from({ length: count }, (_, i) => ({ name: `${reason} ${i + 1}`, reason }));
const names = () => screen.queryAllByRole('listitem').map((e) => e.textContent);

describe('WeeklyCheck', () => {
  it.each<[string, ExamWeeklyCheck, string, string]>([
    ['several classes', checked, 'Info', 'Съобразен с разписа „ai-sit.json“, публикуван на 20.12.2026 г.: 12 занятия в дните на сесията.'],
    ['one class', { ...checked, classes: 1 }, 'Info', 'Съобразен с разписа „ai-sit.json“, публикуван на 20.12.2026 г.: 1 занятие в дните на сесията.'],
    ['no classes', { ...checked, state: 'NO_CLASSES', classes: 0 }, 'Info', 'В дните на сесията няма занятия от разписа „ai-sit.json“, публикуван на 20.12.2026 г.'],
    ['no timetable', without('NO_TIMETABLE'), 'Warning', 'Няма публикуван седмичен разпис. Изпитите не са сравнени със занятията.'],
    ['a run without a record', without('NOT_RECORDED'), 'Info', 'Графикът е създаден преди сравнението със седмичния разпис. Генерирайте нов, за да бъдат взети предвид занятията.'],
  ])('has one sentence for %s', (_, check, severity, text) => {
    render(<WeeklyCheck check={check} />);
    expect(screen.getByRole('heading', { name: 'Седмичен разпис' })).toBeInTheDocument();
    // The only message: nothing warns when every examiner was checked.
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(text);
    expect(alert).toHaveClass(`MuiAlert-color${severity}`);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('warns how many examiners were not checked, and shows and hides their names by reason', () => {
    const uncheckedExaminers: ExamWeeklyCheck['uncheckedExaminers'] = [
      { name: 'гл.ас. А. Иванов', reason: 'NOT_FOUND' },
      { name: 'доц. Б. Петров', reason: 'AMBIGUOUS' },
      { name: 'проф. В. Димов', reason: 'NOT_FOUND' },
    ];
    render(<WeeklyCheck check={{ ...checked, uncheckedExaminers }} />);
    const warning = screen.getByText(/^3 изпитващи не са сравнени със седмичния разпис\./).closest('[role="alert"]');
    expect(warning).toHaveClass('MuiAlert-colorWarning');
    const button = screen.getByRole('button', { name: 'Покажи имената' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(names()).toEqual([]);

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAccessibleName('Скрий имената');
    const several = screen.getByRole('list', { name: 'Името съвпада с няколко преподаватели в разписа (1):' });
    expect(within(several).getAllByRole('listitem').map((e) => e.textContent)).toEqual(['доц. Б. Петров']);
    const missing = screen.getByRole('list', { name: 'Името не е намерено в разписа (2):' });
    expect(within(missing).getAllByRole('listitem').map((e) => e.textContent)).toEqual(['гл.ас. А. Иванов', 'проф. В. Димов']);

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(names()).toEqual([]);
  });

  it('speaks of one examiner in the singular and leaves out the reason that nobody has', () => {
    render(<WeeklyCheck check={{ ...checked, uncheckedExaminers: examiners('NOT_FOUND', 1) }} />);
    expect(screen.getByText(/^1 изпитващ не е сравнен със седмичния разпис\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Покажи имената' }));
    expect(screen.getAllByRole('list')).toHaveLength(1);
  });

  it.each([
    ['one reason', examiners('NOT_FOUND', 51)],
    ['both reasons together', [...examiners('AMBIGUOUS', 30), ...examiners('NOT_FOUND', 21)]],
  ])('shows 50 of 51 names with %s, and the last on request', (_, uncheckedExaminers) => {
    render(<WeeklyCheck check={{ ...checked, uncheckedExaminers }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Покажи имената' }));
    expect(names()).toEqual(uncheckedExaminers.slice(0, 50).map((e) => e.name));
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (1 оставащи)' }));
    expect(names()).toEqual(uncheckedExaminers.map((e) => e.name));
    expect(screen.queryByRole('button', { name: /^Покажи още/ })).not.toBeInTheDocument();
  });

  it('shows a labelled loading bar until the answer or its error is there', () => {
    const { rerender } = render(<WeeklyCheck />);
    expect(screen.getByRole('progressbar', { name: 'Зареждане на сравнението със седмичния разпис' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    rerender(<WeeklyCheck error="Сравнението не може да бъде заредено." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Сравнението не може да бъде заредено.');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
