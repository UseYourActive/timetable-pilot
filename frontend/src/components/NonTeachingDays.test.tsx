import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api/client';
import { NO_CONNECTION } from '../lib/errors';
import { calendarError, incomplete, NonTeachingDays } from './NonTeachingDays';

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

describe('NonTeachingDays', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a progress bar and allows no save while the list loads', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    vi.spyOn(api, 'GET').mockReturnValue(new Promise((r) => (resolve = r)) as never);
    render(<NonTeachingDays />);

    expect(screen.getByRole('progressbar', { name: 'Зареждане на неучебните дни' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Запази неучебните дни' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Добави ден' })).toBeDisabled();

    resolve({ data: [{ name: 'Коледа', firstDay: '2026-12-25' }], error: undefined, response: new Response() });
    expect(await screen.findByLabelText('Име 1')).toHaveValue('Коледа');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Запази неучебните дни' })).toBeEnabled();
  });

  it('after a failed load says so in Bulgarian and never saves an empty list', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(Promise.reject(new TypeError('Failed to fetch')) as never);
    const put = vi.spyOn(api, 'PUT');
    render(<NonTeachingDays />);

    expect(await screen.findByText(`Неучебните дни не са заредени. ${NO_CONNECTION}`)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Запази неучебните дни' });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(put).not.toHaveBeenCalled();
    expect(screen.queryByText(/Няма въведени неучебни дни/)).not.toBeInTheDocument();
  });

  it('says what to do when the list is empty', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([]));
    render(<NonTeachingDays />);
    expect(await screen.findByText(/Няма въведени неучебни дни\. Натиснете „Добави ден“/)).toBeInTheDocument();
  });

  it('does not send a row without a name or first day and says which one', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ name: 'Коледа', firstDay: '2026-12-25' }]));
    const put = vi.spyOn(api, 'PUT');
    render(<NonTeachingDays />);
    await screen.findByLabelText('Име 1');
    fireEvent.click(screen.getByRole('button', { name: 'Добави ден' }));
    fireEvent.click(screen.getByRole('button', { name: 'Запази неучебните дни' }));

    expect(await screen.findByText(/Ред 2 няма име или начална дата/)).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('shows a failed save in Bulgarian', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ name: 'Коледа', firstDay: '2026-12-25' }]));
    vi.spyOn(api, 'PUT').mockReturnValue(
      Promise.resolve({ data: undefined, error: {}, response: new Response(null, { status: 500 }) }) as never,
    );
    render(<NonTeachingDays />);
    await screen.findByLabelText('Име 1');
    fireEvent.click(screen.getByRole('button', { name: 'Запази неучебните дни' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/^Не е записано\. Сървърът не успя/));
  });

  it('keeps the Bulgarian detail of a refused list and replaces a bare status', () => {
    expect(calendarError('Не е записано.', new ApiError('„А“ и „Б“ се застъпват: 2026-12-25', 400))).toBe(
      'Не е записано. „А“ и „Б“ се застъпват: 2026-12-25',
    );
    expect(calendarError('Не е записано.', new ApiError('HTTP 400', 400))).toMatch(
      /^Не е записано\. Заявката не беше приета/,
    );
    expect(incomplete([{ name: 'Коледа', firstDay: '2026-12-25' }])).toBeUndefined();
    expect(incomplete([{ name: ' ', firstDay: '2026-12-25' }])).toMatch(/^Ред 1/);
  });
});
