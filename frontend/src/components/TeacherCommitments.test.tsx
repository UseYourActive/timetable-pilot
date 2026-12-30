import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type TeacherWeeklyCommitments, type WeeklyCommitment } from '../api/client';
import { TeacherCommitments } from './TeacherCommitments';

const NONE = 'Няма седмични заетости от перфокартата.';
const MONDAY = 'Не е заетост: понеделник, 17:15–18:45';
const FRIDAY = 'Не е заетост: петък, 08:00–12:00';

const work = (other: Partial<WeeklyCommitment> = {}): WeeklyCommitment => ({
  day: 'MONDAY',
  from: '17:15',
  to: '18:45',
  kind: 'ДРУГА ЗАЕТОСТ (КОМИСИИ)',
  notes: ['Моля за часове вечер.'],
  liftable: true,
  lifted: false,
  ...other,
});

const TEACHERS: TeacherWeeklyCommitments[] = [
  {
    teacher: 'ДОЦ А',
    commitments: [
      work({ notes: ['Моля за часове вечер.', 'Първи ред\nвтори ред'] }),
      work({ day: 'TUESDAY', from: '13:00', to: '15:00', kind: 'КАТЕДРЕН СЪВЕТ', notes: [], liftable: false }),
      work({ day: 'FRIDAY', from: '08:00', to: '12:00', notes: ['<b>x</b>'], lifted: true }),
    ],
  },
  // The same day and hours as the first entry of ДОЦ А.
  { teacher: 'ГЛ АС Б', commitments: [work({ notes: [] })] },
  { teacher: 'АС СЪВЕТ', commitments: [work({ kind: 'ФАКУЛТЕТЕН СЪВЕТ', liftable: false })] },
];

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

function refusal(status: number, detail: string) {
  return Promise.resolve({ data: undefined, error: { detail }, response: new Response(null, { status }) }) as never;
}

/** A PUT that waits; `reply` answers it. */
function heldPut() {
  let reply: (result: unknown) => void = () => undefined;
  const put = vi.spyOn(api, 'PUT').mockReturnValue(new Promise((resolve) => (reply = resolve)) as never);
  return { put, reply: (result: unknown) => act(async () => { reply(await result); }) };
}

/** Opens the list of a teacher; `show` changes to another one. */
async function open(teacher: string | null) {
  const get = vi.spyOn(api, 'GET').mockReturnValue(answer(TEACHERS));
  const { rerender } = render(<TeacherCommitments teacher={teacher} />);
  await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  return { get, show: (next: string | null) => rerender(<TeacherCommitments teacher={next} />) };
}

const control = (name: string) => screen.getByRole('switch', { name });

describe('TeacherCommitments', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows every commitment with kind, day, hours and all its notes', async () => {
    await open('ДОЦ А');

    const rows = within(screen.getByRole('table', { name: 'От перфокартата' })).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('понеделник, 17:15–18:45');
    expect(rows[0]).toHaveTextContent('ДРУГА ЗАЕТОСТ (КОМИСИИ)');
    expect(within(rows[0]).getByText('Моля за часове вечер.')).toBeInTheDocument();
    const lines = within(rows[0]).getByText(/Първи ред/);
    expect(lines.textContent).toBe('Първи ред\nвтори ред');
    expect(lines).toHaveStyle({ whiteSpace: 'pre-line' });
    expect(control(MONDAY)).not.toBeChecked();
    expect(control(FRIDAY)).toBeChecked();
    expect(screen.getByText(/само освобождава часовете.*„Невъзможно“.*„Предпочитано“/)).toBeInTheDocument();
  });

  it('lists a council without a switch', async () => {
    const { show } = await open('ДОЦ А');
    const council = screen.getByText('КАТЕДРЕН СЪВЕТ').closest('tr') as HTMLElement;
    expect(council).toHaveTextContent('вторник, 13:00–15:00');
    expect(council).toHaveTextContent('винаги заето');
    expect(within(council).queryByRole('switch')).not.toBeInTheDocument();

    show('АС СЪВЕТ');
    expect(screen.getByText('ФАКУЛТЕТЕН СЪВЕТ')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByText(/само освобождава/)).not.toBeInTheDocument();
  });

  it('shows a note as text, not as markup', async () => {
    await open('ДОЦ А');
    expect(screen.getByText('<b>x</b>')).toBeInTheDocument();
  });

  it('says so for a teacher without commitments, and shows nothing before one is chosen', async () => {
    const { show } = await open(null);
    expect(screen.queryByText('От перфокартата')).not.toBeInTheDocument();
    show('НЯМА ГО В НАБОРА');
    expect((await screen.findByText(NONE)).closest('[role=alert]')).toHaveClass('MuiAlert-colorInfo');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('finds the commitments of a name with outer spaces', async () => {
    await open(' ГЛ АС Б ');
    expect(control(MONDAY)).toBeInTheDocument();
  });

  it('stores on and off with one PUT each, and shows the state again after another teacher', async () => {
    const { get, show } = await open('ДОЦ А');
    const put = vi
      .spyOn(api, 'PUT')
      .mockImplementation(((_: string, init: { body: { lifted: boolean } }) => answer(work({ lifted: init.body.lifted }))));

    fireEvent.click(control(MONDAY));
    await waitFor(() => expect(control(MONDAY)).toBeEnabled());
    expect(control(MONDAY)).toBeChecked();
    expect(put).toHaveBeenCalledTimes(1);
    const body = { teacher: 'ДОЦ А', day: 'MONDAY', from: '17:15', to: '18:45' };
    expect(put).toHaveBeenLastCalledWith('/api/teacher-commitments', { body: { ...body, lifted: true } });

    show('ГЛ АС Б');
    expect(control(MONDAY)).not.toBeChecked();
    show('ДОЦ А');
    expect(control(MONDAY)).toBeChecked();
    expect(get).toHaveBeenCalledTimes(1);

    fireEvent.click(control(MONDAY));
    await waitFor(() => expect(control(MONDAY)).toBeEnabled());
    expect(control(MONDAY)).not.toBeChecked();
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith('/api/teacher-commitments', { body: { ...body, lifted: false } });
  });

  it('shows the state of the answer, also when it is not the wanted one', async () => {
    await open('ДОЦ А');
    vi.spyOn(api, 'PUT').mockReturnValue(answer(work({ lifted: false })));
    fireEvent.click(control(MONDAY));
    await waitFor(() => expect(control(MONDAY)).toBeEnabled());
    expect(control(MONDAY)).not.toBeChecked();
  });

  it('changes all entries of the same day and hours, because the server keeps one decision for them', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(
      answer([{ teacher: 'ДОЦ А', commitments: [work(), work({ kind: 'ДРУГА ЗАЕТОСТ (ДРУГО)' }), work({ kind: 'СЪВЕТ', liftable: false })] }]),
    );
    vi.spyOn(api, 'PUT').mockReturnValue(answer(work({ lifted: true })));
    render(<TeacherCommitments teacher="ДОЦ А" />);
    fireEvent.click((await screen.findAllByRole('switch', { name: MONDAY }))[0]);
    await waitFor(() => screen.getAllByRole('switch').forEach((s) => expect(s).toBeEnabled()));
    expect(screen.getAllByRole('switch').map((s) => (s as HTMLInputElement).checked)).toEqual([true, true]);
  });

  it('disables only the switch that is being saved, and gives it the focus back', async () => {
    await open('ДОЦ А');
    const { reply } = heldPut();
    act(() => control(MONDAY).focus());
    fireEvent.click(control(MONDAY));
    expect(control(MONDAY)).toBeDisabled();
    expect(control(FRIDAY)).toBeEnabled();
    // jsdom keeps the focus on a disabled control, a browser takes it away.
    act(() => control(MONDAY).blur());

    await reply(answer(work({ lifted: true })));
    expect(control(MONDAY)).toBeEnabled();
    expect(control(MONDAY)).toHaveFocus();
  });

  it('goes back to the stored state and names the reason when saving fails', async () => {
    await open('ДОЦ А');
    const put = vi
      .spyOn(api, 'PUT')
      .mockReturnValueOnce(refusal(400, 'Последният импорт няма такава седмична заетост на този преподавател.'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockReturnValueOnce(answer(work({ lifted: true })));

    fireEvent.click(control(MONDAY));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Не е записано. Последният импорт няма такава седмична заетост на този преподавател.',
    );
    expect(control(MONDAY)).not.toBeChecked();
    expect(control(MONDAY)).toBeEnabled();

    fireEvent.click(control(MONDAY));
    expect(await screen.findByText(/^Не е записано\. Сървърът не отговаря/)).toBeInTheDocument();

    fireEvent.click(control(MONDAY));
    await waitFor(() => expect(control(MONDAY)).toBeChecked());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(put).toHaveBeenCalledTimes(3);
  });

  it('gives a late answer only to its own entry', async () => {
    const { show } = await open('ДОЦ А');
    const { reply } = heldPut();
    fireEvent.click(control(MONDAY));
    show('ГЛ АС Б');
    expect(control(MONDAY)).toBeEnabled();

    await reply(answer(work({ lifted: true })));
    expect(control(MONDAY)).not.toBeChecked();
    show('ДОЦ А');
    expect(control(MONDAY)).toBeChecked();
    expect(control(MONDAY)).toBeEnabled();
  });

  it('shows a late failure only at its own entry', async () => {
    const { show } = await open('ДОЦ А');
    const { reply } = heldPut();
    fireEvent.click(control(MONDAY));
    show('ГЛ АС Б');
    await reply(refusal(500, 'broken'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    show('ДОЦ А');
    expect(screen.getByRole('alert')).toHaveTextContent(/^Не е записано\./);
    expect(control(MONDAY)).not.toBeChecked();
  });

  it('holds back what stands below until the first answer, and keeps it while loading again (D9.2)', async () => {
    let fail: (e: unknown) => void = () => undefined;
    vi.spyOn(api, 'GET')
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)) as never)
      .mockReturnValueOnce(new Promise(() => undefined) as never);
    render(<TeacherCommitments teacher="ДОЦ А">мрежата</TeacherCommitments>);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('мрежата')).not.toBeInTheDocument();

    await act(async () => fail(new TypeError('Failed to fetch')));
    expect(screen.getByText('мрежата')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText('мрежата')).toBeInTheDocument();
  });

  it('says that loading failed, never that there are none, and loads again on request', async () => {
    vi.spyOn(api, 'GET')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockReturnValueOnce(answer(TEACHERS));
    render(<TeacherCommitments teacher="ДОЦ А" />);
    expect(screen.getByRole('progressbar', { name: 'Зареждане на заетостите от перфокартата' })).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();

    expect(await screen.findByText(/Заетостите от перфокартата не могат да се заредят/)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    expect(await screen.findByRole('switch', { name: MONDAY })).toBeInTheDocument();
    expect(screen.queryByText(/не могат да се заредят/)).not.toBeInTheDocument();
  });
});
