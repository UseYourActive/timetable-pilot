import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  score: '-1hard/-5soft', feasible: false, publication: 'DRAFT',
};
const regular = { ...draft, publication: 'PUBLISHED', publishedAt: '2026-12-20T10:00:00Z', feasible: true };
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

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

function mockGet(runs: unknown[]) {
  return vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
    answer(
      path === '/api/exam-sessions'
        ? [session]
        : path === '/api/exam-schedules'
          ? runs
          : path.endsWith('/exams')
            ? exams
            : violations,
    )) as never);
}

describe('ExamsPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('explains the broken rules and ignored wishes of a run to staff', async () => {
    mockGet([draft]);
    render(<ExamsPage staff />);
    expect(await screen.findByText(/Нарушени твърди правила: E3 Дни между изпитите на група \(1\)/)).toBeInTheDocument();
    expect(screen.getByText('Нарушени правила и неспазени желания')).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Нежелано време на преподавател/));
    expect(await screen.findByText('Желанието е пренебрегнато: няма друга свободна зала.')).toBeInTheDocument();
    expect(screen.getAllByText('Математика 2').length).toBeGreaterThan(0);
  });

  it('starts a run of the chosen session', async () => {
    mockGet([]);
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer({ ...draft, status: 'SOLVING' }));
    render(<ExamsPage staff />);
    expect(await screen.findByText('Още няма изпитни графици. Импортирайте сесия и я генерирайте.')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Генерирай' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/exam-schedules', { body: { sessionId: 's1', timeLimitSeconds: 60 } }),
    );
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
    expect(screen.queryByText('Първо импортирайте изпитна сесия.')).not.toBeInTheDocument();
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
    expect(screen.queryByText('Първо импортирайте изпитна сесия.')).not.toBeInTheDocument();

    get.mockImplementation(working);
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Генерирай' })).toBeEnabled());
  });

  it('asks staff to import once the server answered without sessions', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([]));
    render(<ExamsPage staff />);
    expect(await screen.findByText('Първо импортирайте изпитна сесия.')).toBeInTheDocument();
  });
});
