import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type ExamPlaces, type MoveResult, type RuleChange } from '../api/client';
import type { ScheduledExam } from '../lib/exams';
import { ExamMoveDialog } from './ExamMoveDialog';

const exam: ScheduledExam = {
  id: 'e1', discipline: 'Математика 2', kind: 'REGULAR', examiners: ['Иванов', 'Петров'], groups: ['СИТ 2 к. гр. 1'],
  students: 30, durationHours: 3, date: '2027-01-25', start: '08:00', room: '201',
};
const places: ExamPlaces = {
  times: [
    { date: '2027-01-25', starts: ['08:00', '13:00'] },
    { date: '2027-01-26', starts: ['09:00', '14:00'] },
  ],
  rooms: [
    { id: '201', type: 'SEMINAR_ROOM', capacity: 40 },
    { id: '305', type: 'SEMINAR_ROOM', capacity: 60 },
  ],
  movedTogether: [],
};
const change: RuleChange = {
  constraint: 'Твърде малко дни между два изпита на група', rule: 'E3', hard: true, matchesBefore: 0, matches: 1,
  scoreBefore: '0hard', score: '-1hard', worse: true, examples: ['СИТ 2 к. гр. 1: 2027-01-26 и 2027-01-28'],
};
const reward: RuleChange = {
  constraint: 'Изпит в предпочитан от преподавателя час', rule: 'E12', hard: false, matchesBefore: 3, matches: 2,
  scoreBefore: '15soft', score: '10soft', worse: true, reward: true, examples: ['Иванов: 2027-01-28 09:00'],
};
const result: MoveResult = {
  scoreBefore: '0hard/-5soft', score: '0hard/-7soft', hardScore: 0, softScore: -7, feasible: true, saved: false,
  version: 4, changes: [], violations: [],
};

const ok = (data: unknown) => ({ data, error: undefined, response: new Response() });
const refuse = (status: number, detail?: string) => ({
  data: undefined, error: detail ? { detail } : {}, response: new Response(null, { status }),
});
/** An answer that the test gives when it wants to. */
function later() {
  let release: (answer: unknown) => void = () => undefined;
  const promise = new Promise((resolve) => (release = resolve));
  return { promise, release };
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const field = (name: string) => screen.getByRole('combobox', { name });
const save = () => screen.getByRole('button', { name: /Запази преместването$/ });

function options(name: string): (string | null)[] {
  fireEvent.mouseDown(field(name));
  const list = screen.getByRole('listbox');
  const texts = within(list).getAllByRole('option').map((o) => o.textContent);
  fireEvent.keyDown(list, { key: 'Escape' });
  act(() => {
    vi.advanceTimersByTime(500);
  });
  return texts;
}
function choose(name: string, option: string) {
  fireEvent.mouseDown(field(name));
  fireEvent.click(screen.getByRole('option', { name: option }));
}

describe('ExamMoveDialog', () => {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onReload = vi.fn<() => Promise<void>>();
  const get = vi.fn<(path: string, init: unknown) => unknown>();
  const post = vi.fn<(path: string, init: { body: unknown }) => unknown>();

  beforeEach(() => {
    vi.useFakeTimers();
    onReload.mockResolvedValue(undefined);
    get.mockReset().mockResolvedValue(ok(places));
    post.mockReset().mockResolvedValue(ok(result));
    vi.spyOn(api, 'GET').mockImplementation(get as never);
    vi.spyOn(api, 'POST').mockImplementation(post as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  const dialog = (props: Partial<Parameters<typeof ExamMoveDialog>[0]> = {}) => (
    <ExamMoveDialog
      key={`${props.examScheduleId ?? 'r1'}/${(props.exam ?? exam).id}`}
      examScheduleId="r1" version={3} exam={exam} onClose={onClose} onSaved={onSaved} onReload={onReload} {...props}
    />
  );
  async function open(props: Partial<Parameters<typeof ExamMoveDialog>[0]> = {}) {
    const view = render(dialog(props));
    await pass(0);
    return view;
  }
  const bodies = () => post.mock.calls.map(([, init]) => init.body);

  it('names the exam and its present place and offers the places of the server', async () => {
    await open();
    const shown = screen.getByRole('dialog', { name: 'Преместване на изпит' });
    expect(shown).toHaveTextContent('Математика 2 (редовна)');
    expect(shown).toHaveTextContent('Групи: СИТ 2 к. гр. 1');
    expect(shown).toHaveTextContent('Изпитващи: Иванов, Петров');
    expect(shown).toHaveTextContent('Сега: 25.01.2027 г., понеделник, 08:00 ч., зала 201');
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/exam-schedules/{examScheduleId}/places', {
      params: { path: { examScheduleId: 'r1' }, query: { examId: 'e1' } },
    });
    expect(field('Нова дата')).toHaveTextContent('25.01.2027 г., понеделник');
    expect(field('Нов начален час')).toHaveTextContent('08:00');
    expect(field('Нова зала')).toHaveTextContent('201 — 40 места');
    expect(options('Нова дата')).toEqual(['25.01.2027 г., понеделник', '26.01.2027 г., вторник']);
    expect(options('Нов начален час')).toEqual(['08:00', '13:00']);
    expect(options('Нова зала')).toEqual(['201 — 40 места', '305 — 60 места']);
  });

  it('keeps the present place in the lists when the server does not offer it', async () => {
    await open({ exam: { ...exam, date: '2027-01-24', start: '10:00', room: '999' } });
    expect(field('Нова дата')).toHaveTextContent('24.01.2027 г., неделя');
    expect(options('Нова дата')).toHaveLength(3);
    expect(options('Нов начален час')).toEqual(['10:00']);
    expect(options('Нова зала')).toEqual(['999', '201 — 40 места', '305 — 60 места']);
  });

  it('offers the hours of the chosen date', async () => {
    await open();
    choose('Нова дата', '26.01.2027 г., вторник');
    expect(field('Нов начален час')).toHaveTextContent('09:00');
    expect(options('Нов начален час')).toEqual(['09:00', '14:00']);
  });

  it('places an exam that has no place yet', async () => {
    await open({ exam: { ...exam, date: undefined, start: undefined, room: undefined } });
    expect(screen.getByText('Сега: без дата и час, без зала')).toBeInTheDocument();
    choose('Нова дата', '26.01.2027 г., вторник');
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    expect(bodies()).toEqual([
      { examId: 'e1', date: '2027-01-26', start: '09:00', roomId: '305', version: 3, preview: true },
    ]);
    expect(save()).toBeEnabled();
  });

  it('names the exams that move to the new time too', async () => {
    get.mockResolvedValue(ok({ ...places, movedTogether: [{ ...exam, id: 'e2', groups: ['СИТ 2 к. гр. 2'] }] }));
    await open();
    expect(screen.getByText(/се местят и изпитите, .*: Математика 2 \(СИТ 2 к\. гр\. 2\)\.$/)).toBeInTheDocument();
  });

  it('locks an agreed time and an agreed room and says why (E10)', async () => {
    const timeRefusal = 'Изпит e1 има уговорени дата и час и не се мести (E10)';
    const roomRefusal = 'Изпит e1 има уговорена зала и тя не се сменя (E10)';
    get.mockResolvedValue(ok({ ...places, times: [], timeRefusal }));
    const { unmount } = await open();
    expect(field('Нова дата')).toHaveAttribute('aria-disabled', 'true');
    expect(field('Нов начален час')).toHaveAttribute('aria-disabled', 'true');
    expect(field('Нова зала')).not.toHaveAttribute('aria-disabled');
    expect(screen.getByText(timeRefusal)).toBeInTheDocument();
    unmount();

    get.mockResolvedValue(ok({ times: [], rooms: [], movedTogether: [], timeRefusal, roomRefusal }));
    await open();
    expect(field('Нова дата')).toHaveAttribute('aria-disabled', 'true');
    expect(field('Нова зала')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(roomRefusal)).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it('shows a loading bar while the places load, and an error with another try when they cannot be read', async () => {
    const first = later();
    get.mockReturnValue(first.promise);
    await open();
    expect(screen.getByRole('progressbar', { name: 'Зареждане на възможните места' })).toBeInTheDocument();
    expect(field('Нова дата')).toHaveAttribute('aria-disabled', 'true');
    first.release(refuse(500));
    await pass(0);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/^Възможните места не могат да бъдат заредени\. Сървърът не успя/);
    get.mockResolvedValue(ok(places));
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    await pass(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(field('Нова дата')).not.toHaveAttribute('aria-disabled');
  });

  it('asks once, 250 ms after the last choice, with the changed parts only', async () => {
    await open();
    await pass(1000);
    expect(post).not.toHaveBeenCalled();
    expect(save()).toBeDisabled();

    choose('Нова зала', '305 — 60 места');
    await pass(249);
    expect(post).not.toHaveBeenCalled();
    await pass(1);
    expect(bodies()).toEqual([{ examId: 'e1', roomId: '305', version: 3, preview: true }]);

    choose('Нова зала', '201 — 40 места');
    await pass(1000);
    expect(post).toHaveBeenCalledTimes(1);
    expect(save()).toBeDisabled();

    choose('Нова дата', '26.01.2027 г., вторник');
    await pass(100);
    choose('Нов начален час', '14:00');
    await pass(250);
    expect(bodies().slice(1)).toEqual([
      { examId: 'e1', date: '2027-01-26', start: '14:00', version: 3, preview: true },
    ]);
  });

  it('shows the score and the changed rules in words, a reward as wishes that are met', async () => {
    post.mockResolvedValue(ok({ ...result, score: '-1hard/-7soft', changes: [change, reward] }));
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    const rules = screen.getByRole('group', { name: 'Правила при преместването' });
    expect(rules).toHaveTextContent('Оценка: 0hard/-5soft → -1hard/-7soft');
    const lines = within(rules).getAllByRole('alert').map((a) => a.textContent);
    expect(lines).toEqual([
      'E3 Твърде малко дни между два изпита на група (твърдо) се нарушава повече: 0 → 1 пъти. СИТ 2 к. гр. 1: 26.01.2027 г. и 28.01.2027 г.',
      'E12 Изпит в предпочитан от преподавателя час (меко): спазени предпочитани часове преди: 3, след: 2.',
    ]);
  });

  it('says when no rule changes', async () => {
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    expect(screen.getByText('Никое правило не се променя.')).toBeInTheDocument();
    expect(save()).toBeEnabled();
  });

  it('shows why a place is refused and does not save it', async () => {
    post.mockResolvedValue(refuse(400, 'Зала 305 е затворена'));
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    expect(screen.getByRole('alert')).toHaveTextContent('Това място не е допустимо: Зала 305 е затворена');
    expect(save()).toBeDisabled();
  });

  it('saves a worse hard rule only after a tick, which another place clears', async () => {
    post.mockResolvedValue(ok({ ...result, changes: [change] }));
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    expect(save()).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(save()).toBeEnabled();
    choose('Нов начален час', '13:00');
    await pass(250);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(save()).toBeDisabled();
    choose('Нов начален час', '08:00');
    await pass(250);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(save());
    await pass(0);
    expect(bodies().at(-1)).toEqual({ examId: 'e1', roomId: '305', version: 3, preview: false });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('saves once and shows a spinner meanwhile', async () => {
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    const saving = later();
    post.mockReturnValue(saving.promise);
    fireEvent.click(save());
    fireEvent.click(save());
    expect(save()).toBeDisabled();
    expect(within(save()).getByRole('progressbar', { name: 'Изпълнява се' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отказ' })).toBeDisabled();
    expect(post).toHaveBeenCalledTimes(2);
    const saved = { ...result, saved: true };
    saving.release(ok(saved));
    await pass(0);
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(saved);
  });

  it('says why a save failed and lets staff try again', async () => {
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    post.mockResolvedValue(refuse(500));
    fireEvent.click(save());
    await pass(0);
    expect(screen.getByText(/^Изпитът не е преместен\. Сървърът не успя/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(save()).toBeEnabled();
  });

  it('shows the error of a save after the rules and the tick, and scrolls to it (D8.1)', async () => {
    const scroll = vi.fn<() => unknown>(() => Promise.resolve());
    Element.prototype.scrollIntoView = scroll;
    try {
      post.mockResolvedValue(ok({ ...result, changes: [change] }));
      await open();
      choose('Нова зала', '305 — 60 места');
      await pass(250);
      const tick = screen.getByRole('checkbox');
      fireEvent.click(tick);
      for (const [status, name] of [[500, ''], [409, 'Зареди отново']] as const) {
        scroll.mockClear();
        post.mockResolvedValue(refuse(status));
        fireEvent.click(save());
        await pass(0);
        const message = screen.getByText(/^Изпитът не е преместен\./).closest<HTMLElement>('[role="alert"]')!;
        expect(tick.compareDocumentPosition(message)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(scroll.mock.contexts).toEqual([message]);
        expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
        expect(within(message).queryAllByRole('button').map((b) => b.textContent)).toEqual(name ? [name] : []);
      }
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('does not say "broken more" of a worse rule with fewer matches', async () => {
    post.mockResolvedValue(ok({
      ...result, changes: [{ ...change, constraint: 'Редки изпити', rule: 'E13', hard: false, matchesBefore: 7, matches: 6, examples: [] }],
    }));
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    expect(screen.getByRole('alert')).toHaveTextContent('E13 Редки изпити (меко) се влошава: 7 → 6 пъти.');
  });

  it('explains a conflict and reads the schedule again on request, also after a failed try', async () => {
    await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    post.mockResolvedValue(refuse(409, 'Изпитният график е променен от друг потребител (версия 4, а не 3)'));
    fireEvent.click(save());
    await pass(0);
    expect(screen.getByText(/^Изпитът не е преместен\. Изпитният график е променен от друг потребител/)).toBeInTheDocument();
    expect(save()).toBeDisabled();

    onReload.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fireEvent.click(screen.getByRole('button', { name: 'Зареди отново' }));
    await pass(0);
    expect(screen.getByText(/^Графикът не може да бъде зареден отново\. Няма връзка/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Зареди отново' }));
    await pass(0);
    expect(onReload).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/не може да бъде зареден/)).not.toBeInTheDocument();
    expect(field('Нова зала')).toHaveTextContent('201');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('offers to read again when the preview or the places meet a conflict', async () => {
    post.mockResolvedValue(refuse(409));
    const { unmount } = await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    expect(screen.getByRole('alert')).toHaveTextContent('Междувременно друг потребител е променил или публикувал графика.');
    expect(screen.getByRole('button', { name: 'Зареди отново' })).toBeInTheDocument();
    unmount();
    get.mockResolvedValue(refuse(409));
    await open();
    expect(screen.getByRole('button', { name: 'Зареди отново' })).toBeInTheDocument();
  });

  it('sends the new version after the schedule was read again', async () => {
    const view = await open();
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    view.rerender(dialog({ version: 8 }));
    await pass(250);
    expect(bodies().at(-1)).toEqual({ examId: 'e1', roomId: '305', version: 8, preview: true });
  });

  it('never shows a late answer for another place, exam or run', async () => {
    const view = await open();
    const answers = [later(), later(), later()];
    for (const a of answers) post.mockReturnValueOnce(a.promise);
    choose('Нова зала', '305 — 60 места');
    await pass(250);
    choose('Нов начален час', '13:00');
    await pass(250);
    const late = ok({ ...result, score: '-99hard/0soft' });
    answers[0].release(late);
    await pass(0);
    expect(screen.queryByText(/-99hard/)).not.toBeInTheDocument();
    expect(save()).toBeDisabled();

    const placesOfOther = later();
    get.mockReturnValueOnce(placesOfOther.promise);
    view.rerender(dialog({ exam: { ...exam, id: 'e2' } }));
    answers[1].release(late);
    await pass(0);
    expect(screen.queryByText(/-99hard/)).not.toBeInTheDocument();
    view.rerender(dialog({ examScheduleId: 'r2' }));
    placesOfOther.release(ok({ ...places, rooms: [{ id: '777', type: 'SEMINAR_ROOM', capacity: 7 }] }));
    await pass(0);
    expect(options('Нова зала')).toEqual(['201 — 40 места', '305 — 60 места']);
    expect(save()).toBeDisabled();
  });

  it('closes with Esc and with „Отказ“', async () => {
    await open();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Отказ' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
