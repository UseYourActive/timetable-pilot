import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { ExamsPage } from './ExamsPage';

const session = {
  id: 's1', name: 'Зимна сесия 2027', importedAt: '2026-12-01T10:00:00Z', kind: 'REGULAR',
  studyForm: 'FULL_TIME', firstDay: '2027-01-25', lastDay: '2027-02-12', exams: 2,
};
const draft = {
  id: 'r1', sessionId: 's1', sessionName: 'Зимна сесия 2027', kind: 'REGULAR', studyForm: 'FULL_TIME',
  firstDay: '2027-01-25', lastDay: '2027-02-12', status: 'SOLVED', exams: 2, unassigned: 0, createdAt: '2026-12-01T10:00:00Z',
  score: '-1hard/-5soft', hardScore: -1, feasible: false, publication: 'DRAFT',
};
const regular = { ...draft, publication: 'PUBLISHED', publishedAt: '2026-12-20T10:00:00Z', hardScore: 0, feasible: true };
const resit = {
  ...regular, id: 'r2', sessionId: 's2', sessionName: 'Поправки', kind: 'RESIT', studyForm: 'PART_TIME',
  firstDay: '2027-02-15', lastDay: '2027-02-19', publishedAt: '2026-12-21T10:00:00Z',
};
const REGULAR_LABEL = 'Редовна сесия, редовно обучение, 25.01.2027 г.–12.02.2027 г.';
const RESIT_LABEL = 'Поправителна сесия, задочно обучение, 15.02.2027 г.–19.02.2027 г.';
const exams = [
  { id: 'e1', discipline: 'Математика 2', kind: 'REGULAR', examiners: ['Иванов'], groups: ['СИТ 2 к. гр. 1'], students: 30, durationHours: 3, date: '2027-01-25', start: '08:00', room: '201' },
];
const violations = [
  { rule: 'E3', constraint: 'Дни между изпитите на група', hard: true, matches: 1, score: '-1hard', examples: ['СИТ 2 к. гр. 1: Математика 2 и Физика са през 1 ден'] },
  { rule: 'E12', constraint: 'Нежелано време на преподавател', hard: false, matches: 1, score: '-5soft', examples: ['Иванов: 25.01.2027 08:00'], causes: ['Желанието е пренебрегнато: няма друга свободна зала.'] },
];
const weeklyCheck = { state: 'NO_TIMETABLE', classes: 0, uncheckedExaminers: [] };

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

/** The runs may be a function, so that the list can change between two calls. */
function mockGet(runs: unknown[] | (() => unknown[]), sessions: unknown[] = [session]) {
  return vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
    answer(
      path === '/api/exam-sessions'
        ? sessions
        : path === '/api/exam-schedules'
          ? typeof runs === 'function'
            ? runs()
            : runs
          : path.endsWith('/exams')
            ? exams
            : path.endsWith('/ignored-wishes')
              ? []
              : path.endsWith('/weekly-check')
                ? weeklyCheck
                : violations,
    )) as never);
}

describe('ExamsPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('explains the broken rules of a run to staff', async () => {
    mockGet([draft]);
    render(<ExamsPage staff />);
    expect(await screen.findByText(/Нарушени твърди правила: E3 Дни между изпитите на група \(1\)/)).toBeInTheDocument();
    expect(screen.getByText('Нарушени правила')).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Нежелано време на преподавател/));
    expect(await screen.findByText('Желанието е пренебрегнато: няма друга свободна зала.')).toBeInTheDocument();
    expect(screen.getAllByText('Математика 2').length).toBeGreaterThan(0);
  });

  it('starts a run of the chosen session', async () => {
    mockGet([]);
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer({ ...draft, status: 'SOLVING' }));
    render(<ExamsPage staff />);
    expect(await screen.findByText('Още няма изпитни графици. Импортирайте или съставете сесия и я генерирайте.')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Генерирай' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/exam-schedules', { body: { sessionId: 's1', timeLimitSeconds: 60 } }),
    );
  });

  it('sends the time typed after the field was emptied', async () => {
    mockGet([]);
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer({ ...draft, status: 'SOLVING' }));
    render(<ExamsPage staff />);
    const time = await screen.findByRole('spinbutton', { name: 'Време (секунди)' });
    await waitFor(() => expect(time).toBeEnabled());
    expect(time).toHaveValue(60);
    fireEvent.change(time, { target: { value: '' } });
    expect(time).toHaveValue(null);
    fireEvent.change(time, { target: { value: '30' } });
    const button = screen.getByRole('button', { name: 'Генерирай' });
    fireEvent.click(button);
    expect(post).toHaveBeenCalledWith('/api/exam-schedules', { body: { sessionId: 's1', timeLimitSeconds: 30 } });
    await waitFor(() => expect(button).toBeEnabled());
  });

  it.each(['', '0', '3601', '1.5'])('explains the time "%s" at its field and sends nothing', async (text) => {
    mockGet([]);
    const post = vi.spyOn(api, 'POST');
    render(<ExamsPage staff />);
    const time = await screen.findByRole('spinbutton', { name: 'Време (секунди)' });
    await waitFor(() => expect(time).toBeEnabled());
    fireEvent.change(time, { target: { value: text } });
    expect(time).toHaveAccessibleDescription('Въведете цяло число от 1 до 3600.');
    expect(screen.getByRole('button', { name: 'Генерирай' })).toBeDisabled();
    fireEvent.submit(time.closest('form')!);
    expect(post).not.toHaveBeenCalled();
  });

  it('says under the list of schedules, not in the card above, why a run could not be stopped', async () => {
    // A promise, as newer browsers return it: an effect that passes it on breaks the page.
    const scroll = vi.fn<() => unknown>(() => Promise.resolve());
    Element.prototype.scrollIntoView = scroll;
    mockGet([{ ...draft, status: 'SOLVING' }]);
    vi.spyOn(api, 'POST').mockResolvedValue({ data: undefined, error: {}, response: new Response(null, { status: 500 }) });
    render(<ExamsPage staff />);
    const button = await screen.findByRole('button', { name: 'Спри' });
    fireEvent.click(button);
    const message = await screen.findByText(/^Изпитният график не беше спрян\. Сървърът не успя/);
    expect(screen.getByText('Изпитни графици').closest('.MuiPaper-root')).toContainElement(message);
    expect(button.compareDocumentPosition(message)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // The alert scrolls in an effect, which may run after the text is already in the page.
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: 'nearest' }));
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    await waitFor(() => expect(button).toBeEnabled());
  });

  it('stops the run whose button was pressed, once', async () => {
    const first = { ...draft, status: 'SOLVING' };
    const second = { ...first, id: 'r2', sessionId: 's2', sessionName: 'Поправителна сесия 2027' };
    let runs = [first, second];
    mockGet(() => runs, [session, { ...session, id: 's2', name: 'Поправителна сесия 2027' }]);
    const stopped = { ...second, status: 'SOLVED' };
    let finish: () => void = () => undefined;
    const post = vi.spyOn(api, 'POST').mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ data: stopped, error: undefined, response: new Response() });
      }),
    );
    render(<ExamsPage staff />);
    const row = (await screen.findByRole('cell', { name: `Поправителна сесия 2027 ${REGULAR_LABEL}` })).closest('tr')!;
    const button = within(row).getByRole('button', { name: 'Спри' });
    fireEvent.click(button);
    fireEvent.click(button);
    runs = [first, stopped];
    finish();
    await waitFor(() => expect(within(row).queryByRole('button', { name: 'Спри' })).not.toBeInTheDocument());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/api/exam-schedules/{examScheduleId}/stop', {
      params: { path: { examScheduleId: 'r2' } },
    });
  });

  it('reads the list again while a run is solved, and no more after it has ended', async () => {
    vi.useFakeTimers();
    let runs = [{ ...draft, status: 'SOLVING', score: '-9hard/-9soft' }];
    const get = mockGet(() => runs);
    const reads = () => (get.mock.calls as unknown[][]).filter((call) => call[0] === '/api/exam-schedules').length;
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    render(<ExamsPage staff />);
    await pass(0);
    expect(screen.getByRole('cell', { name: '-9hard/-9soft' })).toBeInTheDocument();
    expect(reads()).toBe(1);

    runs = [{ ...runs[0], score: '-4hard/-7soft' }];
    await pass(1999);
    expect(reads()).toBe(1);
    await pass(1);
    expect(reads()).toBe(2);
    expect(screen.getByRole('cell', { name: '-4hard/-7soft' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: /^Генерира се/ })).toBeInTheDocument();

    runs = [{ ...runs[0], status: 'SOLVED', score: '-1hard/-5soft' }];
    await pass(2000);
    expect(reads()).toBe(3);
    expect(screen.getByRole('cell', { name: '-1hard/-5soft' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: /^Готов, с нарушения/ })).toBeInTheDocument();
    await pass(20000);
    expect(reads()).toBe(3);
  });

  it.each([
    [404, 'Изпитният график не беше стартиран. Сесията не е намерена. Обновете страницата.'],
    [500, 'Изпитният график не беше стартиран. Сървърът не успя да изпълни заявката. Опитайте отново по-късно.'],
  ])('says why the server refused the start (%i) and lets staff start again', async (status, message) => {
    mockGet([]);
    const post = vi
      .spyOn(api, 'POST')
      .mockResolvedValue({ data: undefined, error: {}, response: new Response(null, { status }) });
    render(<ExamsPage staff />);
    const button = await screen.findByRole('button', { name: 'Генерирай' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(button).toBeEnabled());
  });

  // The new run is last in the list, so the page cannot show it only because it is the first one.
  it.each([
    ['no run was chosen', false],
    ['another run was chosen', true],
  ])('shows the newly started run when %s before', async (_, choose) => {
    const names = ['Зимна сесия 2027', 'Лятна сесия 2027', 'Поправителна сесия 2027'];
    const all = names.map((sessionName, i) => ({ ...draft, id: `r${i + 1}`, sessionId: `s${i + 1}`, sessionName }));
    let runs = all.slice(0, 2);
    mockGet(() => runs, names.map((name, i) => ({ ...session, id: `s${i + 1}`, name })));
    vi.spyOn(api, 'POST').mockImplementation((() => {
      runs = [...runs, { ...all[2], status: 'SOLVING' }];
      return answer(runs[2]);
    }) as never);
    render(<ExamsPage staff />);
    expect(await screen.findByRole('heading', { name: names[0] })).toBeInTheDocument();
    if (choose) {
      const other = screen.getByRole('cell', { name: `${names[1]} ${REGULAR_LABEL}` }).closest('tr')!;
      fireEvent.click(within(other).getByRole('button', { name: 'Покажи' }));
      expect(await screen.findByRole('heading', { name: names[1] })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(await screen.findByRole('heading', { name: names[2] })).toBeInTheDocument();
    expect(screen.getByText('Графикът се генерира; показан е най-добрият досега.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: names[choose ? 1 : 0] })).not.toBeInTheDocument();
  });

  it('warns staff how many exams are without a place, and only when there are any', async () => {
    mockGet([{ ...draft, unassigned: 3 }]);
    const { unmount } = render(<ExamsPage staff />);
    expect(await screen.findByText('Неразпределени изпити: 3')).toBeInTheDocument();
    unmount();
    vi.restoreAllMocks();
    mockGet([{ ...draft, unassigned: 0 }]);
    render(<ExamsPage staff />);
    expect(await screen.findByText('Математика 2')).toBeInTheDocument();
    expect(screen.queryByText(/Неразпределени изпити/)).not.toBeInTheDocument();
  });

  it('publishes a solved draft after a confirmation', async () => {
    mockGet([draft]);
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer({ ...draft, publication: 'PUBLISHED' }));
    render(<ExamsPage staff />);
    fireEvent.click(await screen.findByRole('button', { name: 'Публикувай' }));
    expect(screen.getByText('Публикуване на изпитния график')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Публикувай' }).at(-1)!);
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/exam-schedules/{examScheduleId}/publish', {
        params: { path: { examScheduleId: 'r1' } },
      }),
    );
  });

  it('shows visitors the published schedule without staff parts', async () => {
    const get = mockGet([{ ...draft, publication: 'PUBLISHED', feasible: true }]);
    render(<ExamsPage staff={false} />);
    expect(await screen.findByText('Математика 2')).toBeInTheDocument();
    expect(screen.queryByText('Нова изпитна сесия')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отмени публикуването' })).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith('/api/exam-sessions');
    expect(get).toHaveBeenCalledWith('/api/exam-schedules', { params: { query: { includeCancelled: false } } });
  });

  it('tells visitors two published schedules apart by session, study form and dates', async () => {
    mockGet([regular, resit]);
    const { container } = render(<ExamsPage staff={false} />);
    expect(await screen.findByRole('cell', { name: REGULAR_LABEL })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: RESIT_LABEL })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Публикуван на 20.12.2026 г.' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Публикуван на 21.12.2026 г.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: REGULAR_LABEL })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Покажи' })[1]);
    expect(await screen.findByRole('heading', { name: RESIT_LABEL })).toBeInTheDocument();
    expect(await screen.findByText('Математика 2')).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/твърдите правила|Изпитен график от/);
  });

  it('shows staff the name of the session first, then its study form and dates', async () => {
    mockGet([regular, { ...resit, sessionName: RESIT_LABEL }]);
    render(<ExamsPage staff />);
    expect(await screen.findByRole('cell', { name: `Зимна сесия 2027 ${REGULAR_LABEL}` })).toBeInTheDocument();
    // A session without a name of its own is called by its settings, which are not repeated.
    expect(screen.getByRole('cell', { name: RESIT_LABEL })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Зимна сесия 2027' })).toBeInTheDocument();
    expect(screen.getAllByRole('cell', { name: 'Готов, без нарушения на твърдите правила, публикуван' })).toHaveLength(2);
  });

  it('wraps the long names in the list of sessions, so a phone shows them to the end', async () => {
    mockGet([]);
    render(<ExamsPage staff />);
    const field = await screen.findByRole('combobox', { name: 'Сесия' });
    await waitFor(() => expect(field).toHaveTextContent('Зимна сесия 2027'));
    expect(field).toHaveStyle({ whiteSpace: 'normal' });
    fireEvent.mouseDown(field);
    expect(await screen.findByRole('option', { name: /12\.02\.2027 г\., 2 изпита/ })).toHaveStyle({ whiteSpace: 'normal' });
  });

  it('says when nothing is published yet and when the server cannot be reached', async () => {
    mockGet([]);
    const { unmount } = render(<ExamsPage staff={false} />);
    expect(await screen.findByText('Още няма публикувани изпитни графици. Проверете отново по-късно.')).toBeInTheDocument();
    unmount();
    vi.restoreAllMocks();
    vi.spyOn(api, 'GET').mockRejectedValue(new TypeError('Failed to fetch'));
    render(<ExamsPage staff={false} />);
    expect(await screen.findByText('Изпитните графици не могат да бъдат заредени. Няма връзка със сървъра. Проверете мрежата и опитайте отново.')).toBeInTheDocument();
  });

  it('shows staff a loading bar, not the hint to import, while the sessions load', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
    render(<ExamsPage staff />);
    expect(screen.getByRole('progressbar', { name: 'Зареждане на изпитните сесии' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Генерирай' })).toBeDisabled();
    expect(screen.queryByText('Първо импортирайте или съставете изпитна сесия.')).not.toBeInTheDocument();
  });

  it('tells staff that the sessions could not be loaded, not to import again, and loads them on request', async () => {
    const get = mockGet([]);
    const working = get.getMockImplementation()!;
    get.mockImplementation(((path: string) =>
      path === '/api/exam-sessions'
        ? Promise.resolve({ data: undefined, error: {}, response: new Response(null, { status: 500 }) })
        : (working as (p: string) => unknown)(path)) as never);
    render(<ExamsPage staff />);
    expect(await screen.findByText(/Изпитните сесии не могат да бъдат заредени\. Сървърът не успя/)).toBeInTheDocument();
    expect(screen.queryByText('Първо импортирайте или съставете изпитна сесия.')).not.toBeInTheDocument();

    get.mockImplementation(working);
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Генерирай' })).toBeEnabled());
  });

  it('asks staff to import once the server answered without sessions', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([]));
    render(<ExamsPage staff />);
    expect(await screen.findByText('Първо импортирайте или съставете изпитна сесия.')).toBeInTheDocument();
  });

  describe('while a run is solved', () => {
    const LOADING = 'Зареждане на изпитите';
    const GROUP = 'СИТ 2 к. гр. 1';
    const first = { ...draft, status: 'SOLVING', score: '-9hard/-9soft' };
    const other = { ...draft, id: 'r2', sessionId: 's2', sessionName: 'Лятна сесия 2027' };
    const otherGroup = { ...exams[0], id: 'e2', discipline: 'Физика', groups: ['КСТ 1 к. гр. 2'] };
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const group = () => screen.getByRole('combobox', { name: 'Група' });
    const accordion = () => screen.getByRole('button', { name: /Дни между изпитите на група/ });

    /** A page whose answers per path can be replaced between two polls. */
    async function open() {
      vi.useFakeTimers();
      const server = {
        runs: [first, other] as unknown[],
        exams: () => answer([...exams, otherGroup]) as unknown,
        violations: () => answer(violations) as unknown,
      };
      vi.spyOn(api, 'GET').mockImplementation(((path: string) => {
        if (path === '/api/exam-sessions') return answer([session]);
        if (path === '/api/exam-schedules') return answer(server.runs);
        if (path.endsWith('/ignored-wishes')) return answer([]);
        if (path.endsWith('/weekly-check')) return answer(weeklyCheck);
        return path.endsWith('/exams') ? server.exams() : server.violations();
      }) as never);
      render(<ExamsPage staff />);
      await pass(0);
      return server;
    }

    function chooseGroup() {
      fireEvent.mouseDown(group());
      fireEvent.click(screen.getByRole('option', { name: GROUP }));
      expect(group()).toHaveValue(GROUP);
      expect(screen.queryByText('Физика')).not.toBeInTheDocument();
    }

    const better = { ...first, score: '-4hard/-7soft' };

    it('keeps the chosen group and shows the new exams with a better score', async () => {
      const server = await open();
      chooseGroup();
      server.runs = [better, other];
      server.exams = () => answer([{ ...exams[0], start: '14:00' }, otherGroup]);
      await pass(2000);
      expect(screen.getByRole('cell', { name: '-4hard/-7soft' })).toBeInTheDocument();
      expect(group()).toHaveValue(GROUP);
      expect(screen.getByText('14:00')).toBeInTheDocument();
      expect(screen.queryByText('08:00')).not.toBeInTheDocument();
      expect(screen.queryByText('Физика')).not.toBeInTheDocument();
    });

    it('keeps the list and the open broken rules until the next answer, and after it', async () => {
      const server = await open();
      fireEvent.click(accordion());
      expect(accordion()).toHaveAttribute('aria-expanded', 'true');
      let release: () => void = () => undefined;
      server.runs = [better, other];
      server.exams = () => new Promise(() => undefined);
      server.violations = () =>
        new Promise((resolve) => {
          release = () => resolve({ data: [{ ...violations[0], matches: 7 }], error: undefined, response: new Response() });
        });
      await pass(2000);
      expect(screen.getByRole('cell', { name: '-4hard/-7soft' })).toBeInTheDocument();
      expect(screen.queryByRole('progressbar', { name: LOADING })).not.toBeInTheDocument();
      expect(screen.getByText('Математика 2')).toBeInTheDocument();
      expect(accordion()).toHaveAttribute('aria-expanded', 'true');
      release();
      await pass(0);
      expect(accordion()).toHaveTextContent('7 пъти');
      expect(accordion()).toHaveAttribute('aria-expanded', 'true');
    });

    it('removes the exams at once and clears the filters when another run is chosen', async () => {
      const server = await open();
      chooseGroup();
      let release: () => void = () => undefined;
      server.exams = () =>
        new Promise((resolve) => {
          release = () => resolve({ data: [exams[0], otherGroup], error: undefined, response: new Response() });
        });
      server.violations = () => new Promise(() => undefined);
      fireEvent.click(screen.getAllByRole('button', { name: 'Покажи' })[1]);
      expect(screen.getByRole('heading', { name: 'Лятна сесия 2027' })).toBeInTheDocument();
      expect(screen.queryByText('Математика 2')).not.toBeInTheDocument();
      expect(screen.queryByText('Нарушени правила')).not.toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: LOADING })).toBeInTheDocument();
      release();
      await pass(0);
      expect(group()).toHaveValue('');
      expect(screen.getByText('Физика')).toBeInTheDocument();
    });

    it('shows the error of a failed refresh and keeps the last exams until the next good answer', async () => {
      const server = await open();
      chooseGroup();
      const working = server.exams;
      server.runs = [better, other];
      server.exams = () => Promise.resolve({ data: undefined, error: {}, response: new Response(null, { status: 500 }) });
      await pass(2000);
      expect(screen.getByText(/^Изпитите не могат да бъдат заредени\. Сървърът не успя/)).toBeInTheDocument();
      expect(screen.getByText('Математика 2')).toBeInTheDocument();
      expect(group()).toHaveValue(GROUP);

      server.runs = [{ ...better, score: '-1hard/-5soft' }, other];
      server.exams = working;
      await pass(2000);
      expect(screen.queryByText(/^Изпитите не могат да бъдат заредени/)).not.toBeInTheDocument();
      expect(group()).toHaveValue(GROUP);
    });

    it('removes the exams when the run fails', async () => {
      const server = await open();
      server.runs = [{ ...first, status: 'FAILED' }, other];
      await pass(2000);
      expect(screen.getByText('Генерирането не успя. Опитайте отново.')).toBeInTheDocument();
      expect(screen.queryByText('Математика 2')).not.toBeInTheDocument();
    });
  });

  it('keeps the exams and broken rules of the chosen run when the run before it answers last', async () => {
    const release: Record<string, () => void> = {};
    vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { path: { examScheduleId: string } } }) => {
      if (path === '/api/exam-sessions') return answer([session]);
      if (path === '/api/exam-schedules') return answer([draft, { ...draft, id: 'r2', sessionName: 'Лятна сесия 2027' }]);
      if (path.endsWith('/ignored-wishes')) return answer([]);
      if (path.endsWith('/weekly-check')) return answer(weeklyCheck);
      const id = init.params.path.examScheduleId;
      const name = id === 'r1' ? 'първия' : 'втория';
      const isExams = path.endsWith('/exams');
      const data = isExams
        ? [{ ...exams[0], discipline: `Изпит на ${name}` }]
        : [{ ...violations[1], constraint: `Правило на ${name}` }];
      return new Promise((resolve) => {
        release[`${id} ${isExams ? 'exams' : 'violations'}`] = () =>
          resolve({ data, error: undefined, response: new Response() });
      });
    }) as never);
    const answerFor = (id: string) =>
      act(async () => {
        release[`${id} exams`]();
        release[`${id} violations`]();
        await new Promise((r) => setTimeout(r));
      });
    render(<ExamsPage staff />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Покажи' }))[1]);
    await answerFor('r2');
    await answerFor('r1');

    expect(screen.getByRole('heading', { name: 'Лятна сесия 2027' })).toBeInTheDocument();
    expect(screen.getByText('Изпит на втория')).toBeInTheDocument();
    expect(screen.getByText(/Правило на втория/)).toBeInTheDocument();
    expect(screen.queryByText(/на първия/)).not.toBeInTheDocument();
  });

  describe('ignored wishes of teachers', () => {
    const PATH = '/api/exam-schedules/{examScheduleId}/ignored-wishes';
    const HEADING = 'Неспазени желания на преподаватели';
    const LOADING = 'Зареждане на неспазените желания';
    const wishOf = (teacher: string) => ({
      teacher, kind: 'UNWANTED', wish: `${teacher}: не желае понеделник`, exam: 'Математика 2 – 25.01.2027 08:00, 201', reason: 'Часът е уговорен предварително (E10)',
    });
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    /** `answers` gives the wishes of a run by its id; the returned function lists the runs asked for. */
    function open(runs: () => unknown[], answers: (id: string) => unknown, staff = true) {
      const get = mockGet(runs);
      const others = get.getMockImplementation() as unknown as (path: string) => unknown;
      const asked: string[] = [];
      get.mockImplementation(((path: string, init?: { params: { path: { examScheduleId: string } } }) => {
        if (path !== PATH) return others(path);
        const id = init!.params.path.examScheduleId;
        asked.push(id);
        return answers(id);
      }) as never);
      render(<ExamsPage staff={staff} />);
      return asked;
    }

    function expectOtherParts() {
      expect(screen.getByText('Математика 2')).toBeInTheDocument();
      expect(screen.getByText('Нарушени правила')).toBeInTheDocument();
      expect(screen.getByText(/Нарушени твърди правила: E3/)).toBeInTheDocument();
    }

    it('shows a loading bar next to the exams and broken rules, then the wishes', async () => {
      vi.useFakeTimers();
      let release: () => void = () => undefined;
      open(
        () => [draft],
        () =>
          new Promise((resolve) => {
            release = () => resolve({ data: [wishOf('Иванов')], error: undefined, response: new Response() });
          }),
      );
      await pass(0);
      expect(screen.getByRole('heading', { name: HEADING })).toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: LOADING })).toBeInTheDocument();
      expectOtherParts();
      release();
      await pass(0);
      expect(screen.queryByRole('progressbar', { name: LOADING })).not.toBeInTheDocument();
      expect(screen.getByRole('cell', { name: 'Иванов: не желае понеделник' })).toBeInTheDocument();
    });

    it('stands below the exams and waits for them, so that its answer moves nothing', async () => {
      vi.useFakeTimers();
      const get = mockGet([draft]);
      const others = get.getMockImplementation() as unknown as (path: string) => unknown;
      let release: () => void = () => undefined;
      get.mockImplementation(((path: string) => {
        if (path === PATH) return answer([wishOf('Иванов')]);
        if (!path.endsWith('/exams')) return others(path);
        return new Promise((resolve) => {
          release = () => resolve(others(path));
        });
      }) as never);
      render(<ExamsPage staff />);
      await pass(0);
      expect(screen.getByText('Нарушени правила')).toBeInTheDocument();
      expect(screen.queryByText(HEADING)).not.toBeInTheDocument();
      release();
      await pass(0);
      const section = screen.getByRole('region', { name: HEADING });
      expect(within(section).getByRole('table')).toBeInTheDocument();
      expect(screen.getByText('Математика 2').compareDocumentPosition(section)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it.each([
      ['the detail of the server', { detail: 'Желанията се проверяват в момента.' }, /заредени\. Желанията се проверяват в момента\.$/],
      ['a general sentence without a detail', {}, /заредени\. Сървърът не успя/],
    ])('shows %s when the list fails, and keeps the rest', async (_, error, text) => {
      vi.useFakeTimers();
      open(
        () => [draft],
        () => Promise.resolve({ data: undefined, error, response: new Response(null, { status: 500 }) }),
      );
      await pass(0);
      const section = screen.getByRole('region', { name: HEADING });
      expect(within(section).getByRole('alert')).toHaveTextContent(text);
      expect(within(section).queryByRole('progressbar')).not.toBeInTheDocument();
      expectOtherParts();
    });

    it.each([
      ['staff with a run being solved', 'SOLVING', true],
      ['staff with a failed run', 'FAILED', true],
      ['visitors', 'SOLVED', false],
    ])('neither asks nor shows the section for %s', async (_, status, staff) => {
      vi.useFakeTimers();
      const asked = open(() => [{ ...regular, status }], () => answer([wishOf('Иванов')]), staff);
      await pass(4000);
      expect(screen.getByRole('button', { name: 'Покажи' })).toBeInTheDocument();
      expect(asked).toEqual([]);
      expect(screen.queryByText(HEADING)).not.toBeInTheDocument();
    });

    it('asks once for a solved run while the page refreshes, and once more when a run becomes solved', async () => {
      vi.useFakeTimers();
      const second = { ...draft, id: 'r2', sessionName: 'Лятна сесия 2027', status: 'SOLVING' };
      let runs = [draft, second];
      const asked = open(() => runs, () => answer([]));
      await pass(0);
      expect(asked).toEqual(['r1']);
      // Even a changed score of the solved run does not ask again.
      runs = [{ ...draft, score: '0hard/-4soft' }, second];
      await pass(6000);
      expect(screen.getByRole('cell', { name: '0hard/-4soft' })).toBeInTheDocument();
      expect(asked).toEqual(['r1']);

      fireEvent.click(screen.getAllByRole('button', { name: 'Покажи' })[1]);
      await pass(2000);
      expect(asked).toEqual(['r1']);
      runs = [draft, { ...second, status: 'SOLVED' }];
      await pass(2000);
      expect(asked).toEqual(['r1', 'r2']);
      expect(screen.getByText('Всички желания на преподавателите са спазени.')).toBeInTheDocument();
    });

    it('never shows the late answer of one run under another', async () => {
      vi.useFakeTimers();
      const release: Record<string, () => void> = {};
      open(
        () => [draft, { ...draft, id: 'r2', sessionName: 'Лятна сесия 2027' }],
        (id) =>
          new Promise((resolve) => {
            const data = [wishOf(id === 'r1' ? 'Иванов' : 'Петров')];
            release[id] = () => resolve({ data, error: undefined, response: new Response() });
          }),
      );
      await pass(0);
      fireEvent.click(screen.getAllByRole('button', { name: 'Покажи' })[1]);
      await pass(0);
      release.r1();
      await pass(0);
      expect(screen.getByRole('heading', { name: 'Лятна сесия 2027' })).toBeInTheDocument();
      expect(screen.queryByText(/^Иванов: не желае/)).not.toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: LOADING })).toBeInTheDocument();
      expectOtherParts();
      release.r2();
      await pass(0);
      expect(screen.getByText(/^Петров: не желае/)).toBeInTheDocument();
      expect(screen.queryByText(/^Иванов: не желае/)).not.toBeInTheDocument();
    });
  });

  describe('comparison with the weekly timetable (#904)', () => {
    const PATH = '/api/exam-schedules/{examScheduleId}/weekly-check';
    const HEADING = 'Седмичен разпис';
    const LOADING = 'Зареждане на сравнението със седмичния разпис';
    const other = { ...draft, id: 'r2', sessionName: 'Лятна сесия 2027' };
    const checked = (timetableName: string) => ({
      state: 'CHECKED', timetableId: 't1', timetableName, publishedAt: '2026-12-20T10:00:00Z', classes: 12, uncheckedExaminers: [],
    });
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    /** `answers` gives the check of a run by its id; the returned list grows with the runs asked for. */
    async function open(runs: () => unknown[], answers: (id: string) => unknown, staff = true) {
      vi.useFakeTimers();
      const get = mockGet(runs);
      const others = get.getMockImplementation() as unknown as (path: string) => unknown;
      const asked: string[] = [];
      get.mockImplementation(((path: string, init?: { params: { path: { examScheduleId: string } } }) => {
        if (path !== PATH) return others(path);
        const id = init!.params.path.examScheduleId;
        asked.push(id);
        return answers(id);
      }) as never);
      render(<ExamsPage staff={staff} />);
      await pass(0);
      return asked;
    }

    /** Answers that wait until the test releases them, by the id of the run. */
    function held() {
      const release: Record<string, () => void> = {};
      const answers = (id: string) =>
        new Promise((resolve) => {
          release[id] = () => resolve({ data: checked(`данни ${id}`), error: undefined, response: new Response() });
        });
      return { release, answers };
    }

    it('shows a loading bar, then the timetable, between the exams and the ignored wishes', async () => {
      const { release, answers } = held();
      await open(() => [draft], answers);
      const section = screen.getByRole('region', { name: HEADING });
      expect(within(section).getByRole('progressbar', { name: LOADING })).toBeInTheDocument();
      release.r1();
      await pass(0);
      expect(within(section).queryByRole('progressbar')).not.toBeInTheDocument();
      expect(section).toHaveTextContent('Съобразен с разписа „данни r1“, публикуван на 20.12.2026 г.: 12 занятия в дните на сесията.');
      expect(screen.getByText('Математика 2').compareDocumentPosition(section)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      const wishes = screen.getByRole('region', { name: 'Неспазени желания на преподаватели' });
      expect(section.compareDocumentPosition(wishes)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('says in Bulgarian that the answer failed, and keeps the rest of the page usable', async () => {
      await open(
        () => [draft],
        () => Promise.resolve({ data: undefined, error: { detail: 'Internal error' }, response: new Response(null, { status: 500 }) }),
      );
      const section = screen.getByRole('region', { name: HEADING });
      expect(within(section).getByRole('alert')).toHaveTextContent(
        'Сравнението със седмичния разпис не може да бъде заредено. Сървърът не успя да изпълни заявката. Опитайте отново по-късно.',
      );
      expect(within(section).queryByRole('progressbar')).not.toBeInTheDocument();
      expect(screen.getByText('Математика 2')).toBeInTheDocument();
      expect(screen.getByText(/Нарушени твърди правила: E3/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Публикувай' })).toBeEnabled();
    });

    it.each([
      ['visitors', 'SOLVED', false],
      ['staff with a failed run', 'FAILED', true],
    ])('neither asks nor shows the section for %s', async (_, status, staff) => {
      const asked = await open(() => [{ ...regular, status }], () => answer(checked('данни')), staff);
      await pass(4000);
      expect(screen.getByRole('button', { name: 'Покажи' })).toBeInTheDocument();
      expect(asked).toEqual([]);
      expect(screen.queryByText(HEADING)).not.toBeInTheDocument();
    });

    it('asks once for a run being solved, also after a new score and after its end', async () => {
      let runs = [{ ...draft, status: 'SOLVING', score: '-9hard/-9soft' }];
      const asked = await open(() => runs, () => answer(checked('данни')));
      expect(screen.getByRole('region', { name: HEADING })).toHaveTextContent('Съобразен с разписа „данни“');
      runs = [{ ...runs[0], score: '-4hard/-7soft' }];
      await pass(2000);
      expect(screen.getByRole('cell', { name: '-4hard/-7soft' })).toBeInTheDocument();
      runs = [{ ...runs[0], status: 'SOLVED', score: '-1hard/-5soft' }];
      await pass(2000);
      expect(screen.getByRole('cell', { name: '-1hard/-5soft' })).toBeInTheDocument();
      expect(asked).toEqual(['r1']);
    });

    it('never shows the late answer of one run under another', async () => {
      const { release, answers } = held();
      await open(() => [draft, other], answers);
      fireEvent.click(screen.getAllByRole('button', { name: 'Покажи' })[1]);
      await pass(0);
      const section = () => screen.getByRole('region', { name: HEADING });
      release.r1();
      await pass(0);
      expect(section()).not.toHaveTextContent('данни r1');
      expect(within(section()).getByRole('progressbar', { name: LOADING })).toBeInTheDocument();
      release.r2();
      await pass(0);
      expect(section()).toHaveTextContent('данни r2');
      expect(section()).not.toHaveTextContent('данни r1');
    });
  });

  describe('moving one exam by hand (#870)', () => {
    const MOVE = 'Премести „Математика 2“, СИТ 2 к. гр. 1';
    const GROUP = 'СИТ 2 к. гр. 1';
    const other = { ...exams[0], id: 'e2', discipline: 'Физика', groups: ['КСТ 1 к. гр. 2'], examiners: ['Петров'] };
    const unplaced = { ...exams[0], id: 'e3', discipline: 'Химия', date: undefined, start: undefined, room: undefined };
    const places = {
      times: [{ date: '2027-01-25', starts: ['08:00'] }, { date: '2027-01-26', starts: ['08:00'] }],
      rooms: [{ id: '201', type: 'SEMINAR_ROOM', capacity: 40 }],
      movedTogether: [],
    };
    const result = {
      scoreBefore: draft.score, score: draft.score, hardScore: -1, softScore: -5, feasible: false, saved: true,
      version: 4, changes: [], violations: [],
    };
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    /** A server whose stored run and exams can change; `asked` lists the paths read. */
    function serve(run: object = {}) {
      vi.useFakeTimers();
      const server = { run: { ...draft, version: 3, ...run }, exams: [exams[0], other, unplaced] as unknown[] };
      const asked: string[] = [];
      vi.spyOn(api, 'GET').mockImplementation(((path: string) => {
        asked.push(path.split('/').at(-1)!);
        if (path === '/api/exam-sessions') return answer([session]);
        if (path === '/api/exam-schedules') return answer([server.run]);
        if (path === '/api/exam-schedules/{examScheduleId}') return answer(server.run);
        if (path.endsWith('/places')) return answer(places);
        if (path.endsWith('/ignored-wishes')) return answer([]);
        if (path.endsWith('/weekly-check')) return answer(weeklyCheck);
        return answer(path.endsWith('/exams') ? server.exams : violations);
      }) as never);
      return { server, asked };
    }

    async function chooseNewDate() {
      const button = screen.getByRole('button', { name: MOVE });
      act(() => button.focus());
      fireEvent.click(button);
      await pass(0);
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Нова дата' }));
      fireEvent.click(screen.getByRole('option', { name: '26.01.2027 г., вторник' }));
      await pass(1000);
    }

    it('gives staff a button on every exam of a solved draft', async () => {
      serve();
      render(<ExamsPage staff />);
      await pass(0);
      expect(screen.getAllByRole('button', { name: /^Премести „/ })).toHaveLength(3);
      expect(screen.getByRole('button', { name: /^Премести „Химия“/ })).toBeInTheDocument();
    });

    it.each([
      ['a visitor', { publication: 'PUBLISHED' }, false],
      ['a visitor who gets a draft', {}, false],
      ['a run being solved', { status: 'SOLVING', publication: undefined }, true],
      ['a failed run', { status: 'FAILED', publication: undefined }, true],
      ['a published run', { publication: 'PUBLISHED' }, true],
      ['a cancelled run', { publication: 'CANCELLED' }, true],
    ])('shows no button for %s', async (_, run, staff) => {
      serve(run);
      render(<ExamsPage staff={staff} />);
      await pass(0);
      expect(screen.getAllByRole('button', { name: 'Покажи' })).toHaveLength(1);
      expect(screen.queryByRole('button', { name: /^Премести/ })).not.toBeInTheDocument();
    });

    it('reads everything again after a save with the same score, and keeps the filters and the focus', async () => {
      const { server, asked } = serve();
      vi.spyOn(api, 'POST').mockImplementation(((_: string, init: { body: { preview: boolean } }) => {
        if (!init.body.preview) {
          server.run = { ...server.run, version: 4 };
          server.exams = [{ ...exams[0], date: '2027-01-26' }, other, unplaced];
        }
        return answer(result);
      }) as never);
      render(<ExamsPage staff />);
      await pass(0);
      for (const [label, option] of [['Група', GROUP], ['Преподавател', 'Иванов']]) {
        fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
        fireEvent.click(screen.getByRole('option', { name: option }));
      }
      await chooseNewDate();
      asked.length = 0;
      fireEvent.click(screen.getByRole('button', { name: 'Запази преместването' }));
      await pass(0);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByText('Изпитът „Математика 2“ е преместен. Оценка: -1hard/-5soft.')).toBeInTheDocument();
      expect(asked.filter((p) => ['exams', 'violations', 'ignored-wishes'].includes(p)).sort((a, b) => a.localeCompare(b))).toEqual([
        'exams', 'ignored-wishes', 'violations',
      ]);
      const day = screen.getByRole('region', { name: '26.01.2027 г., вторник' });
      expect(within(day).getByText('Математика 2')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Група' })).toHaveValue(GROUP);
      expect(screen.getByRole('combobox', { name: 'Преподавател' })).toHaveValue('Иванов');
      // The row stands under its new date now, and so does the focus.
      expect(within(day).getByRole('button', { name: MOVE })).toHaveFocus();
    });

    it('gives the focus to the message when the exam moved behind the 50 shown ones', async () => {
      const { server } = serve();
      const many = Array.from({ length: 50 }, (_, i) => ({ ...other, id: `m${i}`, discipline: `Дисциплина ${i}` }));
      server.exams = [exams[0], ...many];
      vi.spyOn(api, 'POST').mockImplementation(((_: string, init: { body: { preview: boolean } }) => {
        if (!init.body.preview) {
          server.run = { ...server.run, version: 4 };
          server.exams = [...many, { ...exams[0], date: '2027-01-26' }];
        }
        return answer(result);
      }) as never);
      render(<ExamsPage staff />);
      await pass(0);
      await chooseNewDate();
      fireEvent.click(screen.getByRole('button', { name: 'Запази преместването' }));
      await pass(1000);
      expect(screen.queryByRole('button', { name: MOVE })).not.toBeInTheDocument();
      expect(screen.getByText(/^Изпитът „Математика 2“ е преместен/).closest('[role="alert"]')).toHaveFocus();
    });

    it('returns the focus to the button when the dialog is closed without a save', async () => {
      serve();
      render(<ExamsPage staff />);
      await pass(0);
      const button = screen.getByRole('button', { name: MOVE });
      act(() => button.focus());
      fireEvent.click(button);
      await pass(0);
      expect(screen.getByRole('dialog', { name: 'Преместване на изпит' })).toContainElement(document.activeElement as HTMLElement);
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      await pass(0);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(button).toHaveFocus();
    });

    it('reads the schedule and its version again after a conflict', async () => {
      const { server, asked } = serve();
      const post = vi.spyOn(api, 'POST').mockResolvedValue({
        data: undefined, error: { detail: 'Изпитният график е променен от друг потребител' }, response: new Response(null, { status: 409 }),
      });
      render(<ExamsPage staff />);
      await pass(0);
      await chooseNewDate();
      server.run = { ...server.run, version: 9 };
      server.exams = [{ ...exams[0], room: '305' }, other, unplaced];
      asked.length = 0;
      fireEvent.click(screen.getByRole('button', { name: 'Зареди отново' }));
      await pass(0);
      expect(asked).toEqual(expect.arrayContaining(['{examScheduleId}', 'exams', 'violations', 'ignored-wishes', 'places']));
      expect(asked).toHaveLength(5);
      expect(screen.getByText('Сега: 25.01.2027 г., понеделник, 08:00 ч., зала 305')).toBeInTheDocument();
      post.mockReturnValue(answer(result));
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Нова дата' }));
      fireEvent.click(screen.getByRole('option', { name: '26.01.2027 г., вторник' }));
      await pass(1000);
      expect(post).toHaveBeenLastCalledWith('/api/exam-schedules/{examScheduleId}/moves', {
        params: { path: { examScheduleId: 'r1' } },
        body: { examId: 'e1', date: '2027-01-26', start: '08:00', version: 9, preview: true },
      });
    });

    it('closes the dialog when the schedule turns out to be published', async () => {
      const { server } = serve();
      vi.spyOn(api, 'POST').mockResolvedValue({ data: undefined, error: {}, response: new Response(null, { status: 409 }) });
      render(<ExamsPage staff />);
      await pass(0);
      await chooseNewDate();
      server.run = { ...server.run, publication: 'PUBLISHED' };
      fireEvent.click(screen.getByRole('button', { name: 'Зареди отново' }));
      await pass(0);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: MOVE })).not.toBeInTheDocument();
    });
  });
});

describe('ExamsPage HTML export (#954)', () => {
  const EXPORT = '/api/exam-schedules/{examScheduleId}/export';
  const URL_OF_TAB = 'blob:http://localhost/export-1';
  const GROUP = 'СИТ 2 к. гр. 1';
  const button = () => screen.getByRole('button', { name: /HTML експорт/ });
  const failed = (status: number) =>
    Promise.resolve({ data: undefined, error: {}, response: new Response(null, { status }) });

  afterEach(() => vi.restoreAllMocks());

  /** The server and a tab the browser opens; `server.exported` answers the export. */
  function setUp(runs: unknown[], examsOf: () => unknown = () => answer(exams)) {
    const server = { exported: (): unknown => answer('<html>изпити</html>') };
    const requests: unknown[] = [];
    vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: unknown }) => {
      if (path === EXPORT) {
        requests.push(init.params);
        return server.exported();
      }
      if (path === '/api/exam-sessions') return answer([session]);
      if (path === '/api/exam-schedules') return answer(runs);
      if (path.endsWith('/exams')) return examsOf();
      if (path.endsWith('/weekly-check')) return answer(weeklyCheck);
      return answer([]);
    }) as never);
    const tab = {
      location: { href: '' },
      close: vi.fn(),
      document: document.implementation.createHTMLDocument(''),
    };
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(tab as never);
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return URL_OF_TAB;
    });
    return { server, requests, tab, open, blobs };
  }

  const chooseGroup = () => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Група' }));
    fireEvent.click(screen.getByRole('option', { name: GROUP }));
  };

  it.each([
    ['staff the draft', true, draft],
    ['visitors the published schedule', false, regular],
  ])('opens for %s in one new tab, first with the loading text', async (_, staff, run) => {
    const { server, requests, tab, open, blobs } = setUp([run]);
    let finish: () => void = () => undefined;
    server.exported = () => new Promise((resolve) => (finish = () => resolve(answer('<html>изпити</html>'))));
    render(<ExamsPage staff={staff} />);
    await screen.findByText('Математика 2');
    fireEvent.click(button());
    expect(open).toHaveBeenCalledExactlyOnceWith('', '_blank');
    expect(tab.document.title).toBe('Зареждане на експорта…');
    expect(tab.document.body.textContent).toBe('Зареждане на експорта…');
    expect(tab.location.href).toBe('');
    finish();
    await waitFor(() => expect(tab.location.href).toBe(URL_OF_TAB));
    await waitFor(() => expect(button()).toBeEnabled());
    expect(open).toHaveBeenCalledTimes(1);
    expect(await blobs[0].text()).toBe('<html>изпити</html>');
    expect(requests).toEqual([{ path: { examScheduleId: 'r1' }, query: {} }]);
  });

  it('sends the chosen filters', async () => {
    const { requests } = setUp([regular]);
    render(<ExamsPage staff={false} />);
    await screen.findByText('Математика 2');
    chooseGroup();
    fireEvent.click(button());
    await waitFor(() => expect(button()).toBeEnabled());
    expect(requests).toEqual([{ path: { examScheduleId: 'r1' }, query: { group: GROUP } }]);
  });

  it('is disabled with a spinner while the file loads, and a second click sends nothing', async () => {
    const { server, requests, open } = setUp([regular]);
    let finish: () => void = () => undefined;
    server.exported = () => new Promise((resolve) => (finish = () => resolve(answer('<html></html>'))));
    render(<ExamsPage staff={false} />);
    await screen.findByText('Математика 2');
    fireEvent.click(button());
    expect(button()).toBeDisabled();
    expect(screen.getByLabelText('Експортиране')).toBeInTheDocument();
    fireEvent.click(button());
    expect(requests).toHaveLength(1);
    expect(open).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(button()).toBeEnabled());
    expect(screen.queryByLabelText('Експортиране')).not.toBeInTheDocument();
  });

  it.each([
    [401, 'Сесията изтече. Влезте отново.', () => failed(401)],
    [403, 'Нямате право за това действие.', () => failed(403)],
    [404, 'Не е намерено. Обновете страницата.', () => failed(404)],
    ['a lost connection', 'Няма връзка със сървъра.', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('closes the tab and says why on %s, keeps exams and filters, and forgets it with the next try', async (_, reason, outcome) => {
    const { server, tab, blobs } = setUp([regular]);
    const working = server.exported;
    server.exported = outcome;
    render(<ExamsPage staff={false} />);
    await screen.findByText('Математика 2');
    chooseGroup();
    fireEvent.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent(`Експортът не може да бъде зареден. ${reason}`);
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(blobs).toHaveLength(0);
    expect(screen.getByText('Математика 2')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Група' })).toHaveValue(GROUP);

    server.exported = working;
    fireEvent.click(button());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(tab.location.href).toBe(URL_OF_TAB));
    await waitFor(() => expect(button()).toBeEnabled());
  });

  it('exports the schedule chosen in the table, without the error of the one before', async () => {
    const { server, requests } = setUp([regular, resit]);
    const working = server.exported;
    server.exported = () => failed(404);
    render(<ExamsPage staff={false} />);
    await screen.findByText('Математика 2');
    fireEvent.click(button());
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    server.exported = working;
    fireEvent.click(screen.getAllByRole('button', { name: 'Покажи' })[1]);
    expect(await screen.findByRole('heading', { name: RESIT_LABEL })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /HTML експорт/ }));
    await waitFor(() => expect(button()).toBeEnabled());
    expect(requests.at(-1)).toEqual({ path: { examScheduleId: 'r2' }, query: {} });
  });

  it('never shows the late error of one schedule under another', async () => {
    const { server, tab } = setUp([regular, resit]);
    let fail: () => void = () => undefined;
    server.exported = () => new Promise((_, reject) => (fail = () => reject(new TypeError('Failed to fetch'))));
    render(<ExamsPage staff={false} />);
    await screen.findByText('Математика 2');
    fireEvent.click(button());
    fireEvent.click(screen.getAllByRole('button', { name: 'Покажи' })[1]);
    await screen.findByText('Математика 2');
    expect(button()).toBeEnabled();
    await act(() => Promise.resolve(fail()));
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens the file also when the browser blocked the empty tab', async () => {
    const { open } = setUp([regular]);
    open.mockReturnValue(null);
    render(<ExamsPage staff={false} />);
    await screen.findByText('Математика 2');
    fireEvent.click(button());
    await waitFor(() => expect(open).toHaveBeenLastCalledWith(URL_OF_TAB, '_blank'));
    await waitFor(() => expect(button()).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['the exams could not be loaded', () => failed(500), /^Изпитите не могат да бъдат заредени/],
    ['the schedule has none', () => answer([]), /^В този график няма изпити/],
  ])('has no button when %s', async (_, examsOf, message) => {
    setUp([regular], examsOf);
    render(<ExamsPage staff={false} />);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /HTML експорт/ })).not.toBeInTheDocument();
  });
});

describe('ExamsPage „Започни от“ (#952)', () => {
  afterEach(() => vi.restoreAllMocks());

  const other = { ...session, id: 's2', name: 'Лятна сесия 2027' };
  const solved = { ...draft, id: 'd1', createdAt: '2026-12-03T10:00:00Z', score: '0hard/-7soft', hardScore: 0, feasible: true };
  const published = { ...solved, id: 'p1', createdAt: '2026-12-01T10:00:00Z', score: '0hard/-182soft', publication: 'PUBLISHED' };
  const field = () => screen.getByRole('combobox', { name: 'Започни от' });

  async function choose(label: string, option: RegExp | string) {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
    fireEvent.click(await screen.findByRole('option', { name: option }));
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  }

  async function open(runs: unknown[] | (() => unknown[]), sessions: unknown[] = [session, other]) {
    mockGet(runs, sessions);
    render(<ExamsPage staff />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Генерирай' })).toBeEnabled());
  }

  it('offers the published schedule and the solved drafts of the session, the published one first', async () => {
    await open([
      solved,
      published,
      { ...solved, id: 'c', score: '0hard/-1soft', publication: 'CANCELLED' },
      { ...solved, id: 'f', score: undefined, status: 'FAILED', publication: undefined },
      { ...solved, id: 'o', score: '0hard/-2soft', sessionId: 's2' },
    ]);
    fireEvent.mouseDown(field());
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual([
      'Празен график',
      expect.stringMatching(/ — 0hard\/-182soft \(Публикуван\)$/),
      expect.stringMatching(/ — 0hard\/-7soft \(Чернова\)$/),
    ]);
  });

  it('sends the id of the chosen schedule, and none with „Празен график“', async () => {
    await open([solved, published]);
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer(solved));
    const button = screen.getByRole('button', { name: 'Генерирай' });
    expect(field()).toHaveTextContent('Празен график');
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(post).toHaveBeenLastCalledWith('/api/exam-schedules', { body: { sessionId: 's1', timeLimitSeconds: 60 } });
    await choose('Започни от', /Публикуван/);
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(post).toHaveBeenLastCalledWith('/api/exam-schedules', {
      body: { sessionId: 's1', timeLimitSeconds: 60, fromExamScheduleId: 'p1' },
    });
    await choose('Започни от', 'Празен график');
    fireEvent.click(button);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post).toHaveBeenLastCalledWith('/api/exam-schedules', { body: { sessionId: 's1', timeLimitSeconds: 60 } });
    await waitFor(() => expect(button).toBeEnabled());
  });

  it('goes back to „Празен график“ with another session, also when the first one is chosen again', async () => {
    await open([solved, published]);
    await choose('Започни от', /Публикуван/);
    expect(field()).toHaveTextContent('Публикуван');
    await choose('Сесия', /^Лятна сесия 2027/);
    expect(field()).toHaveTextContent('Празен график');
    expect(field()).toHaveAttribute('aria-disabled', 'true');
    await choose('Сесия', /^Зимна сесия 2027/);
    expect(field()).toHaveTextContent('Празен график');
    expect(field()).not.toHaveAttribute('aria-disabled');
  });

  it('goes back to „Празен график“ when the chosen schedule is cancelled meanwhile', async () => {
    let runs = [published, solved];
    await open(() => runs);
    await choose('Започни от', /Публикуван/);
    vi.spyOn(api, 'POST').mockImplementation((() => {
      runs = [{ ...published, publication: 'CANCELLED' }, solved];
      return answer(runs[0]);
    }) as never);
    fireEvent.click(screen.getByRole('button', { name: 'Отмени публикуването' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Отмени графика' }));
    await waitFor(() => expect(field()).toHaveTextContent('Празен график'));
  });

  it('is disabled while the session has no solved schedule', async () => {
    await open([{ ...draft, status: 'FAILED', publication: undefined }]);
    expect(field()).toHaveAttribute('aria-disabled', 'true');
    expect(field()).toHaveTextContent('Празен график');
  });

  const ID = '50505050-5050-4050-8050-000000000952';
  it.each([
    [400, `Изпитният график ${ID} е от друга сесия: изберете график от същата сесия`,
      'Изпитният график не беше стартиран. Изпитният график е от друга сесия: изберете график от същата сесия'],
    [409, 'Ново изчисляване може да започне само от готов изпитен график: избраният още се изчислява',
      'Изпитният график не беше стартиран. Ново изчисляване може да започне само от готов изпитен график: избраният още се изчислява'],
  ])('shows the reason of the server for %i without an id and keeps the choices', async (status, detail, message) => {
    await open([solved, published]);
    vi.spyOn(api, 'POST').mockResolvedValue({ data: undefined, error: { detail }, response: new Response(null, { status }) });
    await choose('Започни от', /Публикуван/);
    fireEvent.change(screen.getByLabelText('Време (секунди)'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Генерирай' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Генерирай' })).toBeEnabled());
    expect(field()).toHaveTextContent('Публикуван');
    expect(screen.getByRole('combobox', { name: 'Сесия' })).toHaveTextContent('Зимна сесия 2027');
    expect(screen.getByLabelText('Време (секунди)')).toHaveValue(30);
  });

  const continued = { ...solved, sourceExamScheduleId: 'p1', exams: 438 };
  it.each([0, 22])('says above the broken rules that %i exams were moved', async (moved) => {
    await open([{ ...continued, moved }]);
    const line = screen.getByText(`Преместени изпити: ${moved} от 438`);
    expect(screen.getByText('Преместен е изпит с друга дата, час или зала.')).toBeInTheDocument();
    const rules = await screen.findByRole('heading', { name: 'Нарушени правила' });
    expect(line.compareDocumentPosition(rules)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it.each([
    ['fresh', solved],
    ['solving', { ...continued, status: 'SOLVING', publication: undefined }],
    ['failed', { ...continued, status: 'FAILED', publication: undefined }],
  ])('has no such line for a %s run', async (_, shown) => {
    await open([shown]);
    expect(screen.getByRole('heading', { name: 'Зимна сесия 2027' })).toBeInTheDocument();
    expect(screen.queryByText(/^Преместени изпити/)).not.toBeInTheDocument();
  });

  it('shows visitors neither the field nor the line', async () => {
    mockGet([{ ...published, sourceExamScheduleId: 'd1', moved: 22 }]);
    render(<ExamsPage staff={false} />);
    expect(await screen.findByText('Математика 2')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Започни от' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Преместени изпити|Преместен е изпит/)).not.toBeInTheDocument();
  });
});
