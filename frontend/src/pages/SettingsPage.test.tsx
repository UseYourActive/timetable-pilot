import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { parseHolidays } from '../lib/format';
import { SettingsPage } from './SettingsPage';

const settings = {
  termStartDate: '2026-09-14',
  termStartDefault: '2026-09-14',
  partTimeStartDate: '2026-08-31',
  partTimeEndDate: '2026-09-19',
  partTimeHolidays: ['2026-09-07'],
};

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

describe('SettingsPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the part-time period and saves a new one with its holidays', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer(settings));
    const put = vi.spyOn(api, 'PUT').mockReturnValue(answer(settings));
    render(<SettingsPage />);

    const from = await screen.findByLabelText('Задочно обучение: от');
    await waitFor(() => expect(from).toHaveValue('2026-08-31'));
    expect(screen.getByLabelText('до')).toHaveValue('2026-09-19');
    const holidays = screen.getByLabelText('Празници в задочния период');
    expect(holidays).toHaveValue('2026-09-07');

    fireEvent.change(holidays, { target: { value: '2026-09-07, 2026-09-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

    expect(await screen.findByText('Записано.')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/settings', {
      body: {
        termStartDate: '2026-09-14',
        partTimeStartDate: '2026-08-31',
        partTimeEndDate: '2026-09-19',
        partTimeHolidays: ['2026-09-07', '2026-09-22'],
      },
    });
  });

  it('does not save, and says why, when only one date of the period is given', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer(settings));
    const put = vi.spyOn(api, 'PUT').mockReturnValue(answer(settings));
    render(<SettingsPage />);

    const to = await screen.findByLabelText('до');
    await waitFor(() => expect(to).toHaveValue('2026-09-19'));
    fireEvent.change(to, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

    expect(await screen.findByText(/Въведете и двете дати/)).toBeInTheDocument();
    expect(screen.queryByText('Записано.')).not.toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('accepts a Bulgarian holiday date and rejects a wrong one with a reason', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer(settings));
    const put = vi.spyOn(api, 'PUT').mockReturnValue(answer(settings));
    render(<SettingsPage />);

    const holidays = await screen.findByLabelText('Празници в задочния период');
    await waitFor(() => expect(holidays).toHaveValue('2026-09-07'));
    fireEvent.change(holidays, { target: { value: '07.09.2026, 31.09.2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));
    expect(await screen.findByText(/Невалидна дата на празник: 31\.09\.2026/)).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();

    fireEvent.change(holidays, { target: { value: '07.09.2026 г.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));
    expect(await screen.findByText('Записано.')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/settings', {
      body: expect.objectContaining({ partTimeHolidays: ['2026-09-07'] }),
    });
  });

  it('parses ISO and Bulgarian holiday dates', () => {
    expect(parseHolidays('2026-09-07; 22.9.2026, 2026-02-30, x')).toEqual({
      dates: ['2026-09-07', '2026-09-22'],
      invalid: ['2026-02-30', 'x'],
    });
    expect(parseHolidays('  ')).toEqual({ dates: [], invalid: [] });
  });
});
