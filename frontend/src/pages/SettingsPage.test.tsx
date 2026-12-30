import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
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
    expect(screen.getByLabelText('Задочно обучение: от')).toHaveValue('31.08.2026');
    expect(screen.getByLabelText('до')).toHaveValue('19.09.2026');
    expect(screen.queryByText(/Настройките не могат да бъдат заредени/)).not.toBeInTheDocument();
  });

  it('shows the progress bar instead of the error while the settings are loaded again', async () => {
    const BAR = { name: 'Зареждане на настройките' };
    const get = vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
      path === '/api/settings' ? Promise.reject(new TypeError('Failed to fetch')) : answer([])) as never);
    render(<SettingsPage />);
    await screen.findByText(/Настройките не могат да бъдат заредени/);
    expect(screen.queryByRole('progressbar', BAR)).not.toBeInTheDocument();

    let reply: (v: unknown) => void = () => undefined;
    get.mockImplementation(((path: string) =>
      path === '/api/settings' ? new Promise((r) => (reply = r)) : answer([])) as never);
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    expect(screen.getByRole('progressbar', BAR)).toBeInTheDocument();
    expect(screen.queryByText(/Настройките не могат да бъдат заредени/)).not.toBeInTheDocument();
    reply({ data: settings, error: undefined, response: new Response() });
    await waitFor(() => expect(screen.getByLabelText('Първи учебен ден на семестъра')).toHaveValue('14.09.2026'));
    expect(screen.queryByRole('progressbar', BAR)).not.toBeInTheDocument();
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

  it.each([
    ['both dates', ['Задочно обучение: от', 'до']],
    ['only the first date', ['Задочно обучение: от']],
    ['only the last date', ['до']],
  ])('asks for each missing date and does not save when %s of the period are empty', async (_, emptied) => {
    mockGet();
    const put = vi.spyOn(api, 'PUT').mockReturnValue(answer(settings));
    render(<SettingsPage />);
    await waitFor(() => expect(screen.getByLabelText('до')).toHaveValue('19.09.2026'));

    // Spaces count as empty.
    for (const label of emptied) fireEvent.change(screen.getByLabelText(label), { target: { value: ' ' } });

    const hints = [
      ['Задочно обучение: от', 'Въведете началото на задочния период.'],
      ['до', 'Въведете края на задочния период.'],
    ];
    for (const [label, hint] of hints) {
      const field = screen.getByLabelText(label);
      if (emptied.includes(label)) {
        expect(field).toBeInvalid();
        expect(field).toHaveAccessibleDescription(hint);
      } else {
        expect(field).toBeValid();
        expect(screen.queryByText(hint)).not.toBeInTheDocument();
      }
    }
    expect(screen.getByRole('button', { name: 'Запази' })).toBeDisabled();
    expect(screen.queryByText(/изтрийте/i)).not.toBeInTheDocument();

    // Enter in a field submits the form without the button.
    const form = screen.getByLabelText('до').closest('form');
    if (!form) throw new Error('The fields are not in a form');
    fireEvent.submit(form);
    expect(put).not.toHaveBeenCalled();
    expect(screen.queryByText('Записано.')).not.toBeInTheDocument();
  });

  it('sends all three dates, keeps the fields read-only meanwhile and then shows the dates of the answer', async () => {
    mockGet();
    let reply: (v: unknown) => void = () => undefined;
    const put = vi.spyOn(api, 'PUT').mockReturnValue(new Promise((r) => (reply = r)) as never);
    render(<SettingsPage />);
    const labels = ['Първи учебен ден на семестъра', 'Задочно обучение: от', 'до'];
    await waitFor(() => expect(screen.getByLabelText('до')).toHaveValue('19.09.2026'));

    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));
    expect(put).toHaveBeenCalledWith('/api/settings', {
      body: { termStartDate: '2026-09-14', partTimeStartDate: '2026-08-31', partTimeEndDate: '2026-09-19' },
    });
    for (const label of labels) expect(screen.getByLabelText(label)).toHaveAttribute('readonly');

    const stored = {
      ...settings,
      termStartDate: '2026-09-21',
      partTimeStartDate: '2026-09-02',
      partTimeEndDate: '2026-09-26',
    };
    reply({ data: stored, error: undefined, response: new Response() });
    expect(await screen.findByText('Записано.')).toBeInTheDocument();
    expect(labels.map((l) => screen.getByLabelText<HTMLInputElement>(l).value)).toEqual([
      '21.09.2026',
      '02.09.2026',
      '26.09.2026',
    ]);
    for (const label of labels) expect(screen.getByLabelText(label)).not.toHaveAttribute('readonly');
  });

  it('lets staff enter a range, add the public holidays of a year and save the list', async () => {
    const get = mockGet();
    const put = vi
      .spyOn(api, 'PUT')
      .mockImplementation(((path: string, init: { body: unknown }) =>
        answer(path === '/api/non-teaching-days' ? init.body : settings)));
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

  describe('after the non-teaching days are saved', () => {
    const fields = [
      ['Първи учебен ден на семестъра', '14.09.2026', '21.09.2026'],
      ['Задочно обучение: от', '31.08.2026', '01.09.2026'],
      ['до', '19.09.2026', 'утре'],
    ];

    /** The page with its settings loaded; the saved days are answered as they were sent. */
    async function openPage() {
      const get = mockGet();
      vi.spyOn(api, 'PUT').mockImplementation(((_: string, init: { body: unknown }) => answer(init.body)));
      render(<SettingsPage />);
      await screen.findByLabelText('Име 1');
      for (const [label, stored] of fields) {
        await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue(stored));
      }
      return get;
    }

    /** From now on /api/settings gives this answer, everything else an empty list. */
    function answerSettings(get: ReturnType<typeof mockGet>, reply: () => unknown) {
      get.mockImplementation(((path: string) => (path === '/api/settings' ? reply() : answer([]))) as never);
    }

    const typeDates = () => {
      for (const [label, , typed] of fields) {
        fireEvent.change(screen.getByLabelText(label), { target: { value: typed } });
      }
    };
    const expectTyped = () => {
      for (const [label, , typed] of fields) expect(screen.getByLabelText(label)).toHaveValue(typed);
    };
    const saveDays = () => fireEvent.click(screen.getByRole('button', { name: 'Запази неучебните дни' }));

    it('keeps the unsaved text of all three date fields and shows the new free days', async () => {
      const get = await openPage();
      answerSettings(get, () => answer({ ...settings, partTimeHolidays: ['2026-09-08'] }));
      typeDates();
      saveDays();

      expect(await screen.findByText(/в задочния период: 08\.09\.2026 г\./)).toBeInTheDocument();
      expect(screen.queryByText(/07\.09\.2026 г\./)).not.toBeInTheDocument();
      expectTyped();
    });

    it('keeps the fields and the success message when the free days cannot be read, and reads them on request', async () => {
      const get = await openPage();
      answerSettings(get, () => Promise.reject(new TypeError('Failed to fetch')));
      typeDates();
      saveDays();

      const warning = await screen.findByText(/Свободните дни в задочния период не са обновени\. Няма връзка/);
      expect(warning.closest('[role="alert"]')).not.toBeNull();
      expect(screen.getByText('Неучебните дни са записани.')).toBeInTheDocument();
      expect(screen.queryByText(/Настройките не могат да бъдат заредени/)).not.toBeInTheDocument();
      expectTyped();
      for (const [label] of fields) expect(screen.getByLabelText(label)).toBeEnabled();

      answerSettings(get, () => answer({ ...settings, partTimeHolidays: ['2026-09-08'] }));
      fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
      expect(await screen.findByText(/в задочния период: 08\.09\.2026 г\./)).toBeInTheDocument();
      expect(screen.queryByText(/не са обновени/)).not.toBeInTheDocument();
      expectTyped();
    });

    it('shows a loading bar while the free days are read after the save', async () => {
      const get = await openPage();
      let reply: (v: unknown) => void = () => undefined;
      answerSettings(get, () => new Promise((r) => (reply = r)));
      typeDates();
      saveDays();

      expect(await screen.findByRole('progressbar', { name: 'Обновяване на свободните дни' })).toBeInTheDocument();
      expect(screen.queryByRole('progressbar', { name: 'Зареждане на настройките' })).not.toBeInTheDocument();
      for (const [label] of fields) expect(screen.getByLabelText(label)).toBeEnabled();
      reply({ data: { ...settings, partTimeHolidays: ['2026-09-08'] }, error: undefined, response: new Response() });
      expect(await screen.findByText(/в задочния период: 08\.09\.2026 г\./)).toBeInTheDocument();
      expect(screen.queryByRole('progressbar', { name: 'Обновяване на свободните дни' })).not.toBeInTheDocument();
      expectTyped();
    });

    it('keeps the warning with a disabled, spinning button until the retry is answered', async () => {
      const get = await openPage();
      answerSettings(get, () => Promise.reject(new TypeError('Failed to fetch')));
      saveDays();
      await screen.findByText(/не са обновени/);
      const retry = () => screen.getByRole('button', { name: /Опитай отново/ });

      // The first retry fails: the warning and the focus stay, and the button can be pressed again.
      let fail: (e: unknown) => void = () => undefined;
      answerSettings(get, () => new Promise((_, reject) => (fail = reject)));
      act(() => retry().focus());
      fireEvent.click(retry());
      expect(retry()).toBeDisabled();
      expect(screen.getByRole('progressbar', { name: 'Обновяване на свободните дни' })).toBeInTheDocument();
      expect(screen.getByText(/не са обновени/)).toBeInTheDocument();
      fail(new TypeError('Failed to fetch'));
      await waitFor(() => expect(retry()).toBeEnabled());
      expect(screen.getByText(/не са обновени/)).toBeInTheDocument();
      await waitFor(() => expect(retry()).toHaveFocus());

      // The second one succeeds: the warning goes and the focus moves to the new free days.
      let reply: (v: unknown) => void = () => undefined;
      answerSettings(get, () => new Promise((r) => (reply = r)));
      fireEvent.click(retry());
      expect(retry()).toBeDisabled();
      reply({ data: { ...settings, partTimeHolidays: ['2026-09-08'] }, error: undefined, response: new Response() });
      const text = await screen.findByText(/в задочния период: 08\.09\.2026 г\./);
      expect(screen.queryByText(/не са обновени/)).not.toBeInTheDocument();
      await waitFor(() => expect(text).toHaveFocus());
    });

    it('fills the fields when the first load had failed', async () => {
      const get = mockGet();
      answerSettings(get, () => Promise.reject(new TypeError('Failed to fetch')));
      vi.spyOn(api, 'PUT').mockReturnValue(answer([]));
      render(<SettingsPage />);
      await screen.findByText(/Настройките не могат да бъдат заредени/);
      await screen.findByText(/Няма въведени неучебни дни/);

      answerSettings(get, () => answer(settings));
      saveDays();
      for (const [label, stored] of fields) {
        await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue(stored));
      }
      expect(screen.queryByText(/Настройките не могат да бъдат заредени/)).not.toBeInTheDocument();
    });

    it('ignores the older answer when the first load ends after the refresh', async () => {
      const get = mockGet();
      let first: (v: unknown) => void = () => undefined;
      answerSettings(get, () => new Promise((r) => (first = r)));
      vi.spyOn(api, 'PUT').mockReturnValue(answer([]));
      render(<SettingsPage />);
      await screen.findByText(/Няма въведени неучебни дни/);
      const answerFirst = first;

      answerSettings(get, () => answer({ ...settings, partTimeHolidays: ['2026-09-08'] }));
      saveDays();
      await screen.findByText(/в задочния период: 08\.09\.2026 г\./);
      typeDates();
      await act(async () => {
        answerFirst({ data: settings, error: undefined, response: new Response() });
        await Promise.resolve();
      });
      expect(screen.getByText(/в задочния период: 08\.09\.2026 г\./)).toBeInTheDocument();
      expectTyped();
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

  // The whole way from `fetch`: the client keeps the header of the answer, the page shows it.
  it.each([
    ['the dates, server error', 'Запази', 500, {}, 'Не е записано. Сървърът не успя да изпълни заявката. Опитайте отново по-късно.'],
    ['the free days, reason of the server', 'Запази неучебните дни', 400, { detail: 'Дните се застъпват' }, 'Не е записано. Дните се застъпват.'],
  ])('shows the request number of a failed save: %s (#383)', async (_, button, status, body, text) => {
    mockGet();
    const put = api.PUT as unknown as (path: string, init: object) => Promise<unknown>;
    const headers = { 'X-Request-Id': '3f2b8c1e-0000-4000-8000-000000000001' };
    const fetch = () => Promise.resolve(new Response(JSON.stringify(body), { status, headers }));
    vi.spyOn(api, 'PUT').mockImplementation(((path: string, init: object) =>
      put(path, { ...init, baseUrl: 'http://localhost', fetch })) as never);
    render(<SettingsPage />);
    await screen.findByLabelText('Име 1');
    fireEvent.click(screen.getByRole('button', { name: button }));
    const message = await screen.findByText(`${text} Номер на заявката: 3f2b8c1e-0000-4000-8000-000000000001.`);
    expect(message.closest('[role="alert"]')).not.toBeNull();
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
