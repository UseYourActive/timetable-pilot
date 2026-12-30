import { ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScheduledExam } from '../lib/exams';
import { theme } from '../theme';
import { ExamScheduleView } from './ExamScheduleView';

const exams: ScheduledExam[] = [
  { id: '1', discipline: 'Математика 2', kind: 'REGULAR', examiners: ['Иванов'], groups: ['СИТ 2 к. гр. 1'], students: 30, durationHours: 3, date: '2027-01-25', start: '08:00', room: '201' },
  { id: '2', discipline: 'Физика', kind: 'REGULAR', examiners: ['Петров'], groups: ['СИТ 2 к. гр. 2'], students: 28, durationHours: 2, date: '2027-01-25', start: '13:30', room: '305' },
  { id: '3', discipline: 'Програмиране', kind: 'RESIT', examiners: ['Иванов'], groups: ['СИТ 2 к. гр. 2'], students: 5, durationHours: 2, date: '2027-01-28', start: '08:00', room: '401' },
  { id: '4', discipline: 'Химия', kind: 'REGULAR', examiners: ['Петров'], groups: ['СИТ 2 к. гр. 1'], students: 30, durationHours: 2 },
];

function choose(label: string, option: string) {
  const input = screen.getByLabelText(label);
  fireEvent.mouseDown(input);
  fireEvent.change(input, { target: { value: option } });
  fireEvent.click(screen.getByRole('option', { name: option }));
}

describe('ExamScheduleView', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lists the exams by date in time order, unplaced ones last, with regular and resit apart', () => {
    render(<ExamScheduleView exams={exams} />);
    const days = screen.getAllByRole('region');
    expect(days.map((d) => d.getAttribute('aria-label'))).toEqual([
      '25.01.2027 г., понеделник',
      '28.01.2027 г., четвъртък',
      'Неразпределени',
    ]);
    const first = within(days[0]).getAllByText(/^(Математика 2|Физика)$/).map((e) => e.textContent);
    expect(first).toEqual(['Математика 2', 'Физика']);
    expect(within(days[1]).getByText('поправителна')).toBeInTheDocument();
    expect(within(days[0]).getAllByText('редовна')).toHaveLength(2);
    expect(within(days[2]).getByText('Химия')).toBeInTheDocument();
  });

  it('shows the exams of one group', () => {
    render(<ExamScheduleView exams={exams} />);
    choose('Група', 'СИТ 2 к. гр. 2');
    expect(screen.getByText('Физика')).toBeInTheDocument();
    expect(screen.getByText('Програмиране')).toBeInTheDocument();
    expect(screen.queryByText('Математика 2')).not.toBeInTheDocument();
    expect(screen.queryByText('Химия')).not.toBeInTheDocument();
  });

  it('shows the exams of one teacher, and both filters together', () => {
    render(<ExamScheduleView exams={exams} />);
    choose('Преподавател', 'Иванов');
    expect(screen.getByText('Математика 2')).toBeInTheDocument();
    expect(screen.getByText('Програмиране')).toBeInTheDocument();
    expect(screen.queryByText('Физика')).not.toBeInTheDocument();
    choose('Група', 'СИТ 2 к. гр. 1');
    expect(screen.getByText('Математика 2')).toBeInTheDocument();
    expect(screen.queryByText('Програмиране')).not.toBeInTheDocument();
  });

  it('says in Bulgarian that no group or teacher matches the typed text', () => {
    render(
      <ThemeProvider theme={theme}>
        <ExamScheduleView exams={exams} />
      </ThemeProvider>,
    );
    for (const label of ['Група', 'Преподавател']) {
      const input = screen.getByLabelText(label);
      act(() => input.focus());
      fireEvent.change(input, { target: { value: 'zzz' } });
      expect(screen.getByText('Няма съвпадения')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Затвори' })).toBeInTheDocument();
      act(() => input.blur());
      expect(screen.queryByText('Няма съвпадения')).not.toBeInTheDocument();
    }
  });

  it('says when the filters leave nothing and when there are no exams', () => {
    const { unmount } = render(<ExamScheduleView exams={exams.slice(0, 2)} />);
    choose('Група', 'СИТ 2 к. гр. 1');
    choose('Преподавател', 'Петров');
    expect(screen.getByText('Няма изпити за избраната група и преподавател. Махнете някой от двата филтъра.')).toBeInTheDocument();
    unmount();
    render(<ExamScheduleView exams={[]} />);
    expect(screen.getByText('В този график няма изпити. Изберете друг график от списъка.')).toBeInTheDocument();
  });

  it('shows many exams 50 at a time and starts again with a new filter', () => {
    const many = Array.from({ length: 70 }, (_, i) => ({
      ...exams[0], id: `m${i}`, discipline: `Изпит ${i + 1}`, examiners: [i < 60 ? 'Иванов' : 'Петров'],
    }));
    render(<ExamScheduleView exams={many} />);
    expect(screen.getAllByText(/^Изпит /)).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (20 оставащи)' }));
    expect(screen.getAllByText(/^Изпит /)).toHaveLength(70);
    choose('Преподавател', 'Иванов');
    expect(screen.getAllByText(/^Изпит /)).toHaveLength(50);
    expect(screen.getByRole('button', { name: 'Покажи още (10 оставащи)' })).toBeInTheDocument();
  });

  it('keeps the rows already opened when only the exams are loaded again', () => {
    const many = (start: string) => Array.from({ length: 120 }, (_, i) => ({ ...exams[0], id: `m${i}`, discipline: `Изпит ${i + 1}`, start }));
    const { rerender } = render(<ExamScheduleView exams={many('08:00')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (70 оставащи)' }));
    expect(screen.getAllByText(/^Изпит /)).toHaveLength(100);
    rerender(<ExamScheduleView exams={many('14:00')} />);
    expect(screen.getAllByText('14:00').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^Изпит /)).toHaveLength(100);
    expect(screen.getByRole('button', { name: 'Покажи още (20 оставащи)' })).toBeInTheDocument();
  });

  it('gives every exam its action, also an unplaced one, and none without it', () => {
    const { rerender } = render(<ExamScheduleView exams={exams} />);
    expect(screen.queryByRole('button', { name: /^Премести/ })).not.toBeInTheDocument();
    rerender(<ExamScheduleView exams={exams} action={(e) => <button type="button">Премести {e.discipline}</button>} />);
    expect(screen.getAllByRole('button', { name: /^Премести/ }).map((b) => b.textContent)).toEqual([
      'Премести Математика 2', 'Премести Физика', 'Премести Програмиране', 'Премести Химия',
    ]);
    const unplaced = screen.getByRole('region', { name: 'Неразпределени' });
    expect(within(unplaced).getByRole('button', { name: 'Премести Химия' })).toBeInTheDocument();
  });

  it('gives the export the present filters', async () => {
    vi.spyOn(globalThis, 'open').mockReturnValue(null);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/export-1');
    const loadExport = vi.fn(() => Promise.resolve(new Blob()));
    render(<ExamScheduleView exams={exams} loadExport={loadExport} />);
    const button = screen.getByRole('button', { name: 'HTML експорт' });
    const press = async () => {
      fireEvent.click(button);
      await waitFor(() => expect(button).toBeEnabled());
    };
    await press();
    expect(loadExport).toHaveBeenLastCalledWith({ group: undefined, teacher: undefined });
    choose('Група', 'СИТ 2 к. гр. 1');
    await press();
    expect(loadExport).toHaveBeenLastCalledWith({ group: 'СИТ 2 к. гр. 1', teacher: undefined });
    choose('Преподавател', 'Иванов');
    await press();
    expect(loadExport).toHaveBeenLastCalledWith({ group: 'СИТ 2 к. гр. 1', teacher: 'Иванов' });
    expect(loadExport).toHaveBeenCalledTimes(3);
  });

  it('has no export button without the callback or without exams', () => {
    const { rerender } = render(<ExamScheduleView exams={exams} />);
    expect(screen.queryByRole('button', { name: /HTML експорт/ })).not.toBeInTheDocument();
    rerender(<ExamScheduleView exams={[]} loadExport={() => Promise.resolve(new Blob())} />);
    expect(screen.queryByRole('button', { name: /HTML експорт/ })).not.toBeInTheDocument();
  });
});
