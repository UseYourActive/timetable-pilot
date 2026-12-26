import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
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
});
