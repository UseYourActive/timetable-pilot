import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type DatasetSummary, type TimetableStatus } from '../api/client';
import { timetableLabel } from '../lib/format';
import { GeneratePage } from './GeneratePage';

const dataset = { id: 'd1', name: 'АИ СИТ', lessons: 251 } as DatasetSummary;

function solved(id: string, createdAt: string): TimetableStatus {
  return { id, datasetId: 'd1', status: 'SOLVED', score: '0hard/0soft', createdAt } as TimetableStatus;
}

const OLD = solved('11111111-1111-1111-1111-111111111111', '2026-12-01T10:00:00Z');
const NEW = solved('22222222-2222-2222-2222-222222222222', '2026-12-02T10:00:00Z');

function show(props: Partial<Parameters<typeof GeneratePage>[0]> = {}) {
  const onSelectRun = vi.fn();
  render(
    <GeneratePage datasets={[dataset]} runs={[]} onSelectRun={onSelectRun} onChanged={() => undefined} {...props} />,
  );
  return onSelectRun;
}

afterEach(() => vi.restoreAllMocks());

describe('GeneratePage', () => {
  it('shows a loading bar, not the hint to import, while the datasets are still coming', () => {
    show({ datasets: [], loaded: false });
    expect(screen.getByRole('progressbar', { name: 'Зареждане на данните' })).toBeInTheDocument();
    expect(screen.queryByText('Първо импортирайте перфокарти.')).not.toBeInTheDocument();
  });

  it('keeps the row of fields in place, disabled, while the datasets load, so the page does not jump', () => {
    show({ datasets: [], loaded: false });
    expect(screen.getByRole('button', { name: 'Генерирай' })).toBeDisabled();
    expect(screen.getByRole('spinbutton', { name: 'Време (секунди)' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Данни' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('enables the fields once the datasets have come', () => {
    show();
    expect(screen.getByRole('button', { name: 'Генерирай' })).toBeEnabled();
    expect(screen.queryByRole('progressbar', { name: 'Зареждане на данните' })).not.toBeInTheDocument();
  });

  it('sends 60 seconds when the time is not changed', () => {
    const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    show();
    expect(screen.getByRole('spinbutton', { name: 'Време (секунди)' })).toHaveValue(60);
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(post).toHaveBeenCalledWith('/api/timetables', { body: { datasetId: 'd1', timeLimitSeconds: 60 } });
  });

  const university = { id: 'd2', name: 'Целият университет', lessons: 2437 } as DatasetSummary;
  const timeField = () => screen.getByRole('spinbutton', { name: 'Време (секунди)' });
  function choose(name: RegExp) {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Данни' }));
    fireEvent.click(screen.getByRole('option', { name }));
  }

  it('suggests a time for the chosen data, follows a change of the data and sends the suggestion (#600)', () => {
    const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    show({ datasets: [dataset, university] });
    expect(timeField()).toHaveValue(60);
    expect(timeField()).toHaveAccessibleDescription('Предложено за 251 занятия: 1 мин');
    choose(/Целият университет/);
    expect(timeField()).toHaveValue(600);
    expect(timeField()).toHaveAccessibleDescription('Предложено за 2437 занятия: 10 мин');
    choose(/АИ СИТ/);
    expect(timeField()).toHaveValue(60);
    choose(/Целият университет/);
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(post).toHaveBeenCalledWith('/api/timetables', { body: { datasetId: 'd2', timeLimitSeconds: 600 } });
  });

  it('keeps the typed time when other data is chosen, and sends it (#600)', () => {
    const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    show({ datasets: [dataset, university] });
    fireEvent.change(timeField(), { target: { value: '30' } });
    choose(/Целият университет/);
    expect(timeField()).toHaveValue(30);
    expect(timeField()).toHaveAccessibleDescription('Предложено за 2437 занятия: 10 мин');
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(post).toHaveBeenCalledWith('/api/timetables', { body: { datasetId: 'd2', timeLimitSeconds: 30 } });
  });

  it('leaves an emptied time empty when other data is chosen, and the error replaces the hint (#600)', () => {
    show({ datasets: [dataset, university] });
    fireEvent.change(timeField(), { target: { value: '' } });
    choose(/Целият университет/);
    expect(timeField()).toHaveValue(null);
    expect(timeField()).toHaveAccessibleDescription('Въведете цяло число от 1 до 3600.');
    expect(screen.queryByText(/^Предложено/)).not.toBeInTheDocument();
  });

  it('suggests nothing while the data loads, then takes the suggestion of the data that came (#600)', () => {
    const page = (datasets: DatasetSummary[], loaded: boolean) => (
      <GeneratePage
        datasets={datasets}
        loaded={loaded}
        runs={[]}
        onSelectRun={() => undefined}
        onChanged={() => undefined}
      />
    );
    const { rerender } = render(page([], false));
    expect(timeField()).toHaveValue(60);
    expect(timeField()).toBeDisabled();
    expect(screen.queryByText(/Предложено/)).not.toBeInTheDocument();
    rerender(page([university], true));
    expect(timeField()).toHaveValue(600);
    rerender(page([], true));
    expect(screen.getByText('Първо импортирайте перфокарти.')).toBeInTheDocument();
    expect(screen.queryByText(/Предложено/)).not.toBeInTheDocument();
  });

  it('sends the time typed after the field was emptied', () => {
    const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    show();
    const time = screen.getByRole('spinbutton', { name: 'Време (секунди)' });
    fireEvent.change(time, { target: { value: '' } });
    expect(time).toHaveValue(null);
    fireEvent.change(time, { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(post).toHaveBeenCalledWith('/api/timetables', { body: { datasetId: 'd1', timeLimitSeconds: 30 } });
  });

  it.each(['', '0', '3601', '1.5'])('explains the time "%s" at its field and sends nothing', (text) => {
    const post = vi.spyOn(api, 'POST');
    show();
    const time = screen.getByRole('spinbutton', { name: 'Време (секунди)' });
    fireEvent.change(time, { target: { value: text } });
    expect(time).toHaveAccessibleDescription('Въведете цяло число от 1 до 3600.');
    expect(screen.getByRole('button', { name: 'Генерирай' })).toBeDisabled();
    fireEvent.submit(time.closest('form')!);
    expect(post).not.toHaveBeenCalled();
  });

  it('says in Bulgarian why a run could not be started when the server fails', async () => {
    vi.spyOn(api, 'POST').mockResolvedValue({
      error: { detail: 'Internal Server Error' },
      response: new Response(null, { status: 500 }),
    });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Разписът не беше стартиран. Сървърът не успя да изпълни заявката. Опитайте отново по-късно.',
    );
    expect(screen.queryByText(/HTTP 500|Internal Server Error/)).not.toBeInTheDocument();
  });

  it('shows the request number of a start that failed (#383)', async () => {
    vi.spyOn(api, 'POST').mockResolvedValue({
      error: {},
      response: new Response(null, { status: 500, headers: { 'X-Request-Id': '3f2b8c1e-0000-4000-8000-000000000001' } }),
    });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Разписът не беше стартиран\. .* Номер на заявката: 3f2b8c1e-0000-4000-8000-000000000001\.$/,
    );
  });

  it('says in Bulgarian that there is no connection when starting a run cannot reach the server', async () => {
    vi.spyOn(api, 'POST').mockRejectedValue(new TypeError('Failed to fetch'));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Разписът не беше стартиран. Няма връзка със сървъра. Проверете мрежата и опитайте отново.',
    );
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
  });

  it.each([
    ['Cannot invoke "Object.toString()" because "x" is null', /^Генерирането не успя заради грешка в сървъра\. Стартирайте го отново/],
    ['Прекъснато от рестарт', /^Генерирането беше прекъснато от рестарт на сървъра\. Стартирайте го отново\.$/],
  ])('says what to do after a failed run, without the text of the exception: %s', (error, sentence) => {
    show({ runs: [{ ...NEW, status: 'FAILED', error }], selectedRun: NEW.id });
    expect(screen.getByRole('alert')).toHaveTextContent(sentence);
    expect(screen.queryByText(/Cannot invoke/)).not.toBeInTheDocument();
  });

  it('says in Bulgarian why a run could not be stopped', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
    vi.spyOn(api, 'POST').mockResolvedValue({
      error: { detail: 'Not Found' },
      response: new Response(null, { status: 404 }),
    });
    const onChanged = vi.fn();
    const solving = { ...NEW, status: 'SOLVING', score: undefined } as TimetableStatus;
    show({ runs: [solving], selectedRun: solving.id, onChanged });
    fireEvent.click(screen.getByRole('button', { name: 'Спри' }));
    const message = await screen.findByText('Разписът не беше спрян. Не е намерено. Обновете страницата.');
    const button = screen.getByRole('button', { name: 'Спри' });
    // In the card of the runs, under the button that caused it (design D8.1).
    expect(screen.getByText('Генерирани разписи').closest('.MuiPaper-root')).toContainElement(message);
    expect(button.compareDocumentPosition(message)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('says in Bulgarian that the data could not be loaded, not that it is missing', () => {
    show({ datasets: [], loaded: false, loadError: 'Сървърът не успя да изпълни заявката.' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Данните не могат да бъдат заредени. Сървърът не успя да изпълни заявката.',
    );
    expect(screen.queryByText('Първо импортирайте перфокарти.')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('asks for an import once the server answered with no datasets', () => {
    show({ datasets: [], loaded: true });
    expect(screen.getByText('Първо импортирайте перфокарти.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('keeps the form when a later refresh fails but the datasets are known', () => {
    show({ loadError: 'Няма връзка със сървъра.' });
    expect(screen.getByRole('button', { name: 'Генерирай' })).toBeInTheDocument();
  });

  it('warns above the table that a running timetable is no longer followed, and keeps the table (#570)', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
    const solving = { ...NEW, status: 'SOLVING' } as TimetableStatus;
    show({ runs: [solving], loadError: 'Няма връзка със сървъра.' });
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent(
      'Състоянието не може да бъде обновено; показано е последното известно. Няма връзка със сървъра.',
    );
    expect(warning).toHaveClass('MuiAlert-colorWarning');
    expect(warning.compareDocumentPosition(screen.getByRole('table'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole('button', { name: 'Спри' })).toBeEnabled();
  });

  it('says at the form that only the datasets are old, not that the runs are (#570)', () => {
    show({ runs: [NEW], loadError: 'Няма връзка.', datasetsError: 'Няма връзка.' });
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent(
      'Списъкът с данни не може да бъде обновен; показан е последният известен. Няма връзка.',
    );
    expect(screen.getByRole('button', { name: 'Генерирай' })).toBeEnabled();
  });

  it('shows only the present error when there are runs but no datasets (#570)', () => {
    show({ datasets: [], loaded: false, runs: [NEW], loadError: 'Няма връзка със сървъра.' });
    expect(screen.getByRole('alert')).toHaveTextContent('Данните не могат да бъдат заредени. Няма връзка със сървъра.');
  });

  it('offers every run as a radio that the keyboard reaches and that chooses the run once', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
    const onSelectRun = show({ runs: [NEW, OLD], selectedRun: NEW.id });
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios.map((r) => (r as HTMLInputElement).checked)).toEqual([true, false]);
    for (const radio of radios) {
      expect(radio).toHaveAccessibleName(/^Разпис от /);
      expect(radio.tabIndex).not.toBe(-1);
      expect(radio).toHaveAttribute('name', 'run');
    }
    fireEvent.click(radios[1]);
    expect(onSelectRun).toHaveBeenCalledTimes(1);
    expect(onSelectRun).toHaveBeenCalledWith(OLD.id);
  });

  it('still chooses a run by a click on its row', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
    const onSelectRun = show({ runs: [NEW, OLD], selectedRun: NEW.id });
    fireEvent.click(screen.getAllByRole('row')[2]);
    expect(onSelectRun).toHaveBeenCalledWith(OLD.id);
  });

  it('says that classes are unplaced, not that rules are broken, when only classes are missing', () => {
    show({ runs: [{ ...NEW, hardScore: 0, unassigned: 5, feasible: false }] });
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getByRole('cell', { name: 'Готов, с неразпределени занятия' })).toBeInTheDocument();
    expect(within(row).getByRole('cell', { name: '5' })).toBeInTheDocument();
  });

  it('shows a loading bar in the explanation while it comes', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
    show({ runs: [NEW], selectedRun: NEW.id });
    expect(screen.getByRole('progressbar', { name: 'Зареждане на обяснението' })).toBeInTheDocument();
  });

  it('says in Bulgarian when the explanation could not be loaded', async () => {
    vi.spyOn(api, 'GET').mockRejectedValue(new TypeError('Failed to fetch'));
    show({ runs: [NEW], selectedRun: NEW.id });
    expect(await screen.findByText(/^Обяснението не може да бъде заредено\./)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Зареждане на обяснението' })).not.toBeInTheDocument();
  });

  it('says in Bulgarian when only the substitutions could not be loaded, in their own card', async () => {
    vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
      Promise.resolve(
        path.endsWith('/substitutions')
          ? { data: undefined, error: {}, response: new Response(null, { status: 500 }) }
          : { data: [], error: undefined, response: new Response() },
      )) as never);
    show({ runs: [NEW], selectedRun: NEW.id });
    const message = await screen.findByText(/^Заместванията не могат да бъдат заредени\. Сървърът не успя/);
    const card = screen.getByText('Замествания (отсъствия с дати)').closest('.MuiPaper-root');
    expect(card).toContainElement(message);
    expect(screen.queryByText('Няма отсъствия с дати.')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Зареждане на заместванията' })).not.toBeInTheDocument();
  });

  it('shows the card of the substitutions with a loading bar, then that there are none', async () => {
    let release: (v: unknown) => void = () => undefined;
    vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
      new Promise((resolve) => path.endsWith('/substitutions') && (release = resolve))) as never);
    show({ runs: [NEW], selectedRun: NEW.id });
    expect(screen.getByRole('progressbar', { name: 'Зареждане на заместванията' })).toBeInTheDocument();
    release({ data: [], error: undefined, response: new Response() });
    expect(await screen.findByText('Няма отсъствия с дати.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Зареждане на заместванията' })).not.toBeInTheDocument();
  });

  it('shows the substitutions of the chosen run in their card', async () => {
    const need = {
      date: '2026-09-15', dayLabel: 'вторник', week: 1, teacherId: 't', teacherName: 'М. Тодорова',
      reason: 'ДЗ', from: '09:00', to: '17:00', status: 'NEEDED', subject: 'ИКТ', typeLabel: 'л.',
      start: '09:15', end: '11:00', room: '212 Е', groups: ['Агрономство 1к. 1а'],
    };
    const get = vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
      Promise.resolve({ data: path.endsWith('/substitutions') ? [need] : [], error: undefined, response: new Response() })) as never);
    show({ runs: [NEW, OLD], selectedRun: OLD.id });

    const row = (await screen.findByText('М. Тодорова')).closest('tr')!;
    for (const text of ['15.09.2026 г. (вторник)', 'л. ИКТ', '09:15–11:00', '212 Е', 'нужен заместник']) {
      expect(within(row).getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText('Замествания (отсъствия с дати)').closest('.MuiPaper-root')).toContainElement(row);
    expect(screen.queryByText('Няма отсъствия с дати.')).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/api/timetables/{timetableId}/substitutions', {
      params: { path: { timetableId: OLD.id } },
    });
  });

  it('shows no table of substitutions for a run without any', async () => {
    vi.spyOn(api, 'GET').mockResolvedValue({ data: [], error: undefined, response: new Response() });
    show({ runs: [NEW], selectedRun: NEW.id });
    const message = await screen.findByText('Няма отсъствия с дати.');
    const card = screen.getByText('Замествания (отсъствия с дати)').closest<HTMLElement>('.MuiPaper-root')!;
    expect(card).toContainElement(message);
    expect(within(card).queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a spinner in Генерирай and starts one run while the answer is on its way', () => {
    const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    show();
    const button = screen.getByRole('button', { name: 'Генерирай' });
    fireEvent.click(button);
    expect(within(button).getByRole('progressbar', { name: 'Стартиране' })).toBeInTheDocument();
    expect(button).toBeDisabled();
    fireEvent.submit(button.closest('form')!);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('shows a spinner in Спри while the run is stopped', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
    vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    show({ runs: [{ ...NEW, status: 'SOLVING' }] });
    const button = screen.getByRole('button', { name: 'Спри' });
    fireEvent.click(button);
    expect(within(button).getByRole('progressbar', { name: 'Спиране' })).toBeInTheDocument();
    expect(button).toBeDisabled();
  });

  it('keeps the broken rules and the substitutions during a run until the answer for a new score comes', async () => {
    const rule = { rule: 'H1', constraint: 'Заета зала', hard: true, matches: 9, score: '-9hard', examples: ['зала 201'] };
    const release: ((matches: number) => void)[] = [];
    vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
      path.endsWith('/substitutions')
        ? Promise.resolve({ data: [], error: undefined, response: new Response() })
        : new Promise((resolve) =>
            release.push((matches) => resolve({ data: [{ ...rule, matches }], error: undefined, response: new Response() })),
          )) as never);
    const page = (run: TimetableStatus) => (
      <GeneratePage
        datasets={[dataset]}
        runs={[run, OLD]}
        selectedRun={run.id}
        onSelectRun={() => undefined}
        onChanged={() => undefined}
      />
    );
    const solving = { ...NEW, status: 'SOLVING', score: '-9hard/0soft' } as TimetableStatus;
    const { rerender } = render(page(solving));
    release[0](9);
    const accordion = await screen.findByRole('button', { name: /Заета зала — 9 пъти/ });
    await screen.findByText('Няма отсъствия с дати.');
    fireEvent.click(accordion);

    rerender(page({ ...solving, score: '-4hard/0soft' }));
    expect(release).toHaveLength(2);
    expect(accordion).toBeInTheDocument();
    expect(accordion).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Няма отсъствия с дати.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: /^Зареждане/ })).not.toBeInTheDocument();

    release[1](4);
    expect(await screen.findByRole('button', { name: /Заета зала — 4 пъти/ })).toHaveAttribute('aria-expanded', 'true');

    rerender(page(OLD));
    expect(screen.queryByRole('button', { name: /Заета зала/ })).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Зареждане на обяснението' })).toBeInTheDocument();
  });

  it('never shows the late answers of one run under another', async () => {
    const release: Record<string, () => void> = {};
    const rule = { rule: 'H1', hard: true, matches: 1, score: '-1hard', examples: [] };
    const need = {
      date: '2026-09-15', dayLabel: 'вторник', week: 1, teacherId: 't', reason: 'ДЗ', from: '09:00', to: '17:00',
      status: 'NEEDED', subject: 'ИКТ', typeLabel: 'л.', start: '09:15', end: '11:00', room: '212 Е', groups: [],
    };
    vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { path: { timetableId: string } } }) => {
      const id = init.params.path.timetableId;
      const name = id === OLD.id ? 'първия' : 'втория';
      const substitutions = path.endsWith('/substitutions');
      const data = substitutions
        ? [{ ...need, teacherName: `Преподавател на ${name}` }]
        : [{ ...rule, constraint: `Правило на ${name}` }];
      return new Promise((resolve) => {
        release[`${id} ${substitutions ? 'substitutions' : 'violations'}`] = () =>
          resolve({ data, error: undefined, response: new Response() });
      });
    }) as never);
    const page = (run: TimetableStatus) => (
      <GeneratePage
        datasets={[dataset]}
        runs={[NEW, OLD]}
        selectedRun={run.id}
        onSelectRun={() => undefined}
        onChanged={() => undefined}
      />
    );
    const answerFor = (run: TimetableStatus) =>
      act(async () => {
        release[`${run.id} violations`]();
        release[`${run.id} substitutions`]();
        await new Promise((r) => setTimeout(r));
      });
    const { rerender } = render(page(OLD));
    rerender(page(NEW));
    await answerFor(NEW);
    await answerFor(OLD);

    expect(screen.getByText(/Правило на втория — /)).toBeInTheDocument();
    expect(screen.getByText('Преподавател на втория')).toBeInTheDocument();
    expect(screen.queryByText(/на първия/)).not.toBeInTheDocument();
  });
});

/** „Започни от“ (F2, #897): continue from the timetable of an older import. */
describe('GeneratePage, the field „Започни от“', () => {
  const data = (id: string, name: string, day: number, partTimeRows = 0) =>
    ({ id, name, lessons: 250, partTimeRows, importedAt: `2026-12-0${day}T10:00:00Z` }) as DatasetSummary;
  const corrected = data('d3', 'Поправени', 3, 40);
  const older = data('d2', 'Есенни', 2);
  const oldest = data('d1', 'Първи', 1);
  const datasets = [corrected, older, oldest];
  const run = (id: string, datasetId: string, more: Partial<TimetableStatus> = {}) =>
    ({ ...solved(id, '2026-12-05T10:00:00Z'), datasetId, publication: 'DRAFT', ...more }) as TimetableStatus;
  const published = run('r-published', 'd2', { publication: 'PUBLISHED' });
  const draft = run('r-draft', 'd1');
  const runs = [
    run('r-own', 'd3'),
    run('r-solving', 'd2', { status: 'SOLVING', publication: undefined }),
    run('r-failed', 'd1', { status: 'FAILED', publication: undefined }),
    run('r-newer-draft', 'd2', { createdAt: '2026-12-06T10:00:00Z' }),
    published,
    draft,
  ];
  const SENTENCE = '249 занятия са разпознати, 1 е ново, 2 отпадат.';
  const LOADING = 'Преброяване на разпознатите занятия';
  const FAILED = 'Разпознатите занятия не можаха да бъдат преброени. Генерирането остава възможно.';

  const field = () => screen.getByRole('combobox', { name: 'Започни от' });
  const nameOf = (r: TimetableStatus) => timetableLabel(r, true, datasets);
  function pick(label: string, option: string | RegExp) {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
    fireEvent.click(screen.getByRole('option', { name: option }));
  }
  const page = (props: Partial<Parameters<typeof GeneratePage>[0]> = {}) => (
    <GeneratePage datasets={datasets} runs={runs} onSelectRun={() => undefined} onChanged={() => undefined} {...props} />
  );
  const ok = (matches: object) => ({ data: matches, error: undefined, response: new Response() });
  const COUNTS = { recognised: 249, added: 1, removed: 2 };
  /** Answers every count at once. */
  const answer = (matches: object = COUNTS) => vi.spyOn(api, 'GET').mockResolvedValue(ok(matches));
  /** Keeps every count open until the test releases it, by the id of the timetable. */
  function hold() {
    const release: Record<string, (recognised: number) => void> = {};
    vi.spyOn(api, 'GET').mockImplementation(((_: string, init: { params: { path: { timetableId: string } } }) =>
      new Promise((resolve) => {
        release[init.params.path.timetableId] = (recognised) => resolve(ok({ ...COUNTS, recognised }));
      })) as never);
    return release;
  }

  it('offers „Празен разпис“, chosen at first, and one timetable for each older import by its name', () => {
    render(page());
    expect(field()).toHaveTextContent('Празен разпис');
    fireEvent.mouseDown(field());
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Празен разпис',
      nameOf(published),
      nameOf(draft),
    ]);
  });

  it('is disabled with „Празен разпис“ when nothing is offered and while the data loads', () => {
    const { rerender } = render(page({ datasets: [], runs: [], loaded: false }));
    const expectDisabled = () => {
      expect(field()).toHaveAttribute('aria-disabled', 'true');
      expect(field()).toHaveTextContent('Празен разпис');
    };
    expectDisabled();
    rerender(page({ runs: [run('r-own', 'd3')] }));
    expectDisabled();
    rerender(page());
    expect(field()).not.toHaveAttribute('aria-disabled');
  });

  it('returns to „Празен разпис“ after other data is chosen, also when that data is left again', async () => {
    answer();
    render(page());
    pick('Започни от', nameOf(draft));
    await screen.findByText(/разпознати/);
    pick('Данни', /^Есенни/);
    expect(field()).toHaveTextContent('Празен разпис');
    expect(screen.queryByText(/разпознати/)).not.toBeInTheDocument();
    pick('Данни', /^Поправени/);
    expect(field()).toHaveTextContent('Празен разпис');
  });

  it('drops a chosen timetable that a refresh no longer lists, for good', async () => {
    answer();
    const { rerender } = render(page());
    pick('Започни от', nameOf(draft));
    await screen.findByText(/разпознати/);
    rerender(page({ runs: [published] }));
    expect(field()).toHaveTextContent('Празен разпис');
    expect(screen.queryByText(/разпознати/)).not.toBeInTheDocument();
    rerender(page());
    expect(field()).toHaveTextContent('Празен разпис');
  });

  it('counts the classes of the chosen timetable; for „Празен разпис“ there is no line and no call', async () => {
    const get = answer();
    render(page());
    expect(get).not.toHaveBeenCalled();
    pick('Започни от', nameOf(published));
    expect(screen.getByRole('progressbar', { name: LOADING })).toBeInTheDocument();
    expect(await screen.findByText(`${SENTENCE} Задочните занятия се планират отначало.`)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: LOADING })).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/timetables/{timetableId}/class-matches', {
      params: { path: { timetableId: 'r-published' }, query: { datasetId: 'd3' } },
    });
    pick('Започни от', 'Празен разпис');
    expect(screen.queryByText(/разпознати/)).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledOnce();
  });

  it('says nothing about part-time classes when the data has none', async () => {
    answer();
    render(page());
    pick('Данни', /^Есенни/);
    pick('Започни от', nameOf(draft));
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
  });

  it('never shows the late answer of a former choice', async () => {
    const release = hold();
    render(page());
    pick('Започни от', nameOf(published));
    pick('Започни от', nameOf(draft));
    await act(() => Promise.resolve(release['r-published'](111)));
    expect(screen.queryByText(/111/)).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: LOADING })).toBeInTheDocument();
    await act(() => Promise.resolve(release['r-draft'](222)));
    expect(screen.getByText(/^222 занятия са разпознати/)).toBeInTheDocument();
  });

  it('warns when the classes cannot be counted, and still starts from the timetable', async () => {
    vi.spyOn(api, 'GET').mockRejectedValue(new TypeError('Failed to fetch'));
    const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    render(page());
    pick('Започни от', nameOf(published));
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED);
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(post).toHaveBeenCalledWith('/api/timetables', {
      body: { datasetId: 'd3', timeLimitSeconds: 60, fromTimetableId: 'r-published' },
    });
  });

  it('sends no fromTimetableId with „Празен разпис“, also after another choice', async () => {
    answer();
    const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    render(page());
    pick('Започни от', nameOf(published));
    await screen.findByText(/разпознати/);
    pick('Започни от', 'Празен разпис');
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(post.mock.calls[0][1]).toStrictEqual({ body: { datasetId: 'd3', timeLimitSeconds: 60 } });
  });

  it('shows the reason of a refused start and keeps the choice', async () => {
    answer();
    vi.spyOn(api, 'POST').mockResolvedValue({
      error: { detail: 'Повторно планиране е възможно само от успешно завършен разпис' },
      response: new Response(null, { status: 409 }),
    });
    render(page());
    pick('Започни от', nameOf(published));
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Разписът не беше стартиран. Повторно планиране е възможно само от успешно завършен разпис',
    );
    expect(field()).toHaveTextContent(nameOf(published));
    expect(await screen.findByText(/разпознати/)).toBeInTheDocument();
  });
});
