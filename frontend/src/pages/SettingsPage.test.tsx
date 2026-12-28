import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { addMissing } from '../components/NonTeachingDays';
import { SettingsPage } from './SettingsPage';

const settings = {
  termStartDate: '2026-09-14',
  termStartDefault: '2026-09-14',
  partTimeStartDate: '2026-08-31',
  partTimeEndDate: '2026-09-19',
  partTimeHolidays: ['2026-09-07'],
  nonTeachingDates: ['2026-09-07', '2026-09-22'],
};

const days = [
  { name: 'Почивен ден за Ден на Съединението', firstDay: '2026-09-07' },
  { name: 'Ден на Независимостта', firstDay: '2026-09-22' },
];

function answer(data: unknown) {
  return Promise.resolve({
    data,
    error: undefined,
    response: new Response(),
  }) as never;
}

function mockGet() {
  return vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
    answer(
      path === '/api/settings'
        ? settings
        : path === '/api/non-teaching-days'
          ? days
          : path === '/api/constraints'
            ? []
            : [
              { name: 'Великден', firstDay: '2027-05-02' },
              { name: 'Ден на Независимостта', firstDay: '2026-09-22' },
            ],
    )) as never);
}

describe('SettingsPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a progress bar while the settings load and keeps the fields in place', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined) as never);
    render(<SettingsPage />);

    expect(screen.getByRole('progressbar', { name: 'Зареждане на настройките' })).toBeInTheDocument();
    expect(screen.getByLabelText('Първи учебен ден на семестъра')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Запази' })).toBeDisabled();
  });

  it('says in Bulgarian when the settings cannot be loaded and loads them again on request', async () => {
    const get = vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
      path === '/api/settings' ? Promise.reject(new TypeError('Failed to fetch')) : answer([])) as never);
    render(<SettingsPage />);

    const alert = await screen.findByText(/Настройките не могат да бъдат заредени\. Няма връзка със сървъра/);
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Запази' })).toBeDisabled();

    get.mockImplementation(((path: string) => answer(path === '/api/settings' ? settings : [])) as never);
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    await waitFor(() => expect(screen.getByLabelText('Първи учебен ден на семестъра')).toHaveValue('14.09.2026'));
    expect(screen.queryByText(/Настройките не могат да бъдат заредени/)).not.toBeInTheDocument();
  });

  it('shows the dates as ДД.ММ.ГГГГ and keeps Запази off while a date is wrong', async () => {
    mockGet();
    render(<SettingsPage />);

    const term = await screen.findByLabelText('Първи учебен ден на семестъра');
    await waitFor(() => expect(term).toHaveValue('14.09.2026'));
    expect(screen.getByText(/по подразбиране 14\.09\.2026 г\./)).toBeInTheDocument();

    fireEvent.change(term, { target: { value: '31.02' } });
    expect(screen.getByText(/Датата не е разпозната/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Запази' })).toBeDisabled();
  });

  it('shows the part-time period with the free days of the calendar and saves a new one', async () => {
    mockGet();
    const put = vi.spyOn(api, 'PUT').mockReturnValue(answer(settings));
    render(<SettingsPage />);

    const from = await screen.findByLabelText('Задочно обучение: от');
    await waitFor(() => expect(from).toHaveValue('31.08.2026'));
    expect(screen.getByLabelText('до')).toHaveValue('19.09.2026');
    expect(screen.getByText(/в задочния период: 07\.09\.2026 г\./)).toBeInTheDocument();

    fireEvent.change(from, { target: { value: '01.09.2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

    expect(await screen.findByText('Записано.')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/settings', {
      body: {
        termStartDate: '2026-09-14',
        partTimeStartDate: '2026-09-01',
        partTimeEndDate: '2026-09-19',
      },
    });
  });

  it('does not save, and says why, when only one date of the period is given', async () => {
    mockGet();
    const put = vi.spyOn(api, 'PUT').mockReturnValue(answer(settings));
    render(<SettingsPage />);

    const to = await screen.findByLabelText('до');
    await waitFor(() => expect(to).toHaveValue('19.09.2026'));
    fireEvent.change(to, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

    expect(await screen.findByText(/Въведете и двете дати/)).toBeInTheDocument();
    expect(to).toBeInvalid();
    expect(screen.getByRole('button', { name: 'Запази' })).toBeDisabled();
    expect(screen.queryByText('Записано.')).not.toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('lets staff enter a range, add the public holidays of a year and save the list', async () => {
    const get = mockGet();
    const put = vi
      .spyOn(api, 'PUT')
      .mockImplementation(((path: string, init: { body: unknown }) =>
        answer(path === '/api/non-teaching-days' ? init.body : settings)) as never);
    render(<SettingsPage />);

    expect(await screen.findByLabelText('Име 2')).toHaveValue('Ден на Независимостта');
    fireEvent.click(screen.getByRole('button', { name: 'Добави ден' }));
    fireEvent.change(screen.getByLabelText('Име 3'), {
      target: { value: 'Коледна ваканция' },
    });
    fireEvent.change(screen.getByLabelText('От 3'), {
      target: { value: '21.12.2026' },
    });
    fireEvent.change(screen.getByLabelText('До 3'), {
      target: { value: '03.01.2027' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Премахни Почивен ден за Ден на Съединението',
      }),
    );

    fireEvent.change(screen.getByLabelText('Година'), {
      target: { value: '2027' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Добави официалните празници' }));
    expect(await screen.findByText(/официалните празници за 2027/)).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/api/non-teaching-days/public-holidays', {
      params: { query: { year: 2027 } },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Запази неучебните дни' }));
    expect(await screen.findByText('Неучебните дни са записани.')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/non-teaching-days', {
      body: [
        {
          name: 'Ден на Независимостта',
          firstDay: '2026-09-22',
          lastDay: undefined,
        },
        {
          name: 'Коледна ваканция',
          firstDay: '2026-12-21',
          lastDay: '2027-01-03',
        },
        { name: 'Великден', firstDay: '2027-05-02', lastDay: undefined },
      ],
    });
  });

  it('shows why the server refused the list', async () => {
    mockGet();
    vi.spyOn(api, 'PUT').mockReturnValue(
      Promise.resolve({
        data: undefined,
        error: { detail: '„Ваканция“ и „Коледа“ се застъпват: 2026-12-25' },
        response: new Response(null, { status: 400 }),
      }) as never,
    );
    render(<SettingsPage />);
    await screen.findByLabelText('Име 1');
    fireEvent.click(screen.getByRole('button', { name: 'Запази неучебните дни' }));
    const refused = await screen.findByText(/се застъпват/);
    expect(refused.closest('[role="alert"]')).not.toBeNull();
  });

  it('adds only the suggested days that are not in the list yet', () => {
    expect(
      addMissing(days, [
        { name: 'Друго', firstDay: '2026-09-22' },
        { name: 'Коледа', firstDay: '2026-12-25' },
      ]),
    ).toEqual([...days, { name: 'Коледа', firstDay: '2026-12-25' }]);
  });
});
