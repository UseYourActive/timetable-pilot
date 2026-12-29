import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api/client';
import { NO_CONNECTION } from '../lib/errors';
import { calendarError, incomplete, NonTeachingDays, rowErrors, toDays } from './NonTeachingDays';

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

describe('NonTeachingDays', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a progress bar and allows no save while the list loads', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    vi.spyOn(api, 'GET').mockReturnValue(new Promise((r) => (resolve = r)));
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
    vi.spyOn(api, 'GET').mockReturnValue(Promise.reject(new TypeError('Failed to fetch')));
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

  it('marks a row without a name or first day at its fields and does not send it', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ name: 'Коледа', firstDay: '2026-12-25' }]));
    const put = vi.spyOn(api, 'PUT');
    render(<NonTeachingDays />);
    await screen.findByLabelText('Име 1');
    fireEvent.click(screen.getByRole('button', { name: 'Добави ден' }));

    expect(screen.getByLabelText('Име 1')).toBeValid();
    expect(screen.getByLabelText('Име 2')).toBeInvalid();
    expect(screen.getByLabelText('Име 2')).toHaveAccessibleDescription('Въведете име.');
    expect(screen.getByLabelText('От 2')).toBeInvalid();
    expect(screen.getByLabelText('От 2')).toHaveAccessibleDescription('Въведете начална дата.');
    const save = screen.getByRole('button', { name: 'Запази неучебните дни' });
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest('form')!);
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
      'Не е записано. „А“ и „Б“ се застъпват: 25.12.2026 г.',
    );
    expect(calendarError('Не е записано.', new ApiError('HTTP 400', 400))).toMatch(
      /^Не е записано\. Заявката не беше приета/,
    );
    expect(incomplete([{ name: 'Коледа', firstDay: '2026-12-25' }])).toBeUndefined();
    expect(incomplete([{ name: ' ', firstDay: '2026-12-25' }])).toMatch(/^Ред 1/);
  });

  it('shows the dates as ДД.ММ.ГГГГ and sends them as days of the calendar', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ name: 'Ваканция', firstDay: '2026-12-21', lastDay: '2027-01-03' }]));
    const put = vi
      .spyOn(api, 'PUT')
      .mockImplementation(((_: string, init: { body: unknown }) => answer(init.body)));
    render(<NonTeachingDays />);
    expect(await screen.findByLabelText('От 1')).toHaveValue('21.12.2026');
    expect(screen.getByLabelText('До 1')).toHaveValue('03.01.2027');
    fireEvent.change(screen.getByLabelText('До 1'), { target: { value: '4.1.2027' } });
    fireEvent.click(screen.getByRole('button', { name: 'Запази неучебните дни' }));
    expect(await screen.findByText('Неучебните дни са записани.')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/non-teaching-days', {
      body: [{ name: 'Ваканция', firstDay: '2026-12-21', lastDay: '2027-01-04' }],
    });
    expect(screen.getByLabelText('До 1')).toHaveValue('04.01.2027');
  });

  it('marks a date that is not a day at its field and keeps the save off until it is right', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ name: 'Коледа', firstDay: '2026-12-25' }]));
    const put = vi.spyOn(api, 'PUT');
    render(<NonTeachingDays />);
    const from = await screen.findByLabelText('От 1');
    const save = screen.getByRole('button', { name: 'Запази неучебните дни' });
    expect(from).toHaveAccessibleDescription(/ДД\.ММ\.ГГГГ, например 25\.12\.2026/);

    fireEvent.change(from, { target: { value: '31.02.2027' } });
    expect(from).toBeInvalid();
    expect(from).toHaveAccessibleDescription('Датата не е разпозната. Въведете я като 25.12.2026.');
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest('form')!);
    expect(put).not.toHaveBeenCalled();

    fireEvent.change(from, { target: { value: '28.02.2027' } });
    expect(from).toBeValid();
    expect(save).toBeEnabled();
  });

  it('marks an end before the start', () => {
    expect(rowErrors({ name: 'Ваканция', from: '21.12.2026', to: '20.12.2026' })).toEqual({
      to: 'Краят е преди началото. Въведете по-късна дата.',
    });
    expect(rowErrors({ name: 'Ваканция', from: '21.12.2026', to: '21.12.2026' })).toEqual({});
    expect(rowErrors({ name: 'Ваканция', from: '21.12.2026', to: 'утре' }).to).toMatch(/^Датата не е разпозната/);
  });

  it('shows a spinner in the save button and sends the list once while it is saved', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ name: 'Коледа', firstDay: '2026-12-25' }]));
    const put = vi.spyOn(api, 'PUT').mockReturnValue(new Promise(() => undefined) as never);
    render(<NonTeachingDays />);
    await screen.findByLabelText('Име 1');
    const save = screen.getByRole('button', { name: 'Запази неучебните дни' });
    fireEvent.click(save);
    expect(within(save).getByRole('progressbar', { name: 'Записване' })).toBeInTheDocument();
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest('form')!);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('loads the list again on request after a failure', async () => {
    vi.spyOn(api, 'GET')
      .mockReturnValueOnce(Promise.reject(new TypeError('Failed to fetch')))
      .mockReturnValueOnce(answer([{ name: 'Коледа', firstDay: '2026-12-25' }]));
    render(<NonTeachingDays />);
    fireEvent.click(await screen.findByRole('button', { name: 'Опитай отново' }));
    expect(await screen.findByLabelText('Име 1')).toHaveValue('Коледа');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the progress bar instead of the error while the list is loaded again', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    vi.spyOn(api, 'GET')
      .mockReturnValueOnce(Promise.reject(new TypeError('Failed to fetch')))
      .mockReturnValueOnce(new Promise((r) => (resolve = r)));
    render(<NonTeachingDays />);
    fireEvent.click(await screen.findByRole('button', { name: 'Опитай отново' }));
    expect(screen.getByRole('progressbar', { name: 'Зареждане на неучебните дни' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    resolve({ data: [{ name: 'Коледа', firstDay: '2026-12-25' }], error: undefined, response: new Response() });
    expect(await screen.findByLabelText('Име 1')).toHaveValue('Коледа');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('asks for the holidays with Enter in the year, and not for a year that is wrong', async () => {
    const get = vi.spyOn(api, 'GET').mockReturnValue(answer([]));
    render(<NonTeachingDays />);
    await screen.findByText(/Няма въведени неучебни дни/);
    const year = screen.getByLabelText('Година');
    fireEvent.change(year, { target: { value: '27' } });
    expect(year).toBeInvalid();
    expect(screen.getByRole('button', { name: 'Добави официалните празници' })).toBeDisabled();
    fireEvent.keyDown(year, { key: 'Enter' });
    expect(get).toHaveBeenCalledTimes(1);
    fireEvent.change(year, { target: { value: '2027' } });
    fireEvent.keyDown(year, { key: 'Enter' });
    expect(await screen.findByText(/официалните празници за 2027/)).toBeInTheDocument();
  });

  it('reads the typed rows into days or a reason', () => {
    expect(toDays([{ name: 'Коледа', from: '25.12.2026 г.', to: '' }])).toEqual({
      days: [{ name: 'Коледа', firstDay: '2026-12-25', lastDay: undefined }],
    });
    expect(toDays([{ name: 'Коледа', from: '25.12.2026', to: 'утре' }])).toEqual({
      error: expect.stringMatching(/^Ред 1 има дата/) as unknown,
    });
    expect(toDays([{ name: '', from: '25.12.2026', to: '' }])).toEqual({ error: expect.stringMatching(/^Ред 1 няма име/) as unknown });
  });
});
