import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type LessonCancellation, type Sheet, type SheetEntry, type Term } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { CancelledClasses } from './CancelledClasses';

const RUN = '11111111-1111-1111-1111-111111111111';
const OTHER = '33333333-3333-3333-3333-333333333333';
/** 15.09.2026 is the Tuesday of week 1 and 22.09.2026 a holiday. */
const TERM: Term = {
  termStartDate: '2026-09-14',
  teachingWeeks: 15,
  nonTeachingDays: [{ name: 'Ден на Независимостта', firstDay: '2026-09-22' }],
};
const TEACHERS = [{ id: 't1', name: 'доц. Иванов' }, { id: 't2', name: 'гл. ас. Петрова' }];

const record = (r: Partial<LessonCancellation> = {}): LessonCancellation => ({
  id: 'c1', lessonId: 'l1', date: '2026-09-15', dayLabel: 'вторник', start: '09:15', end: '11:00', subject: 'Бази от данни',
  typeLabel: 'л.', teacherName: 'доц. Иванов', groups: ['СИТ 2 к. гр. 1'], createdAt: '2026-09-14T08:00:00Z',
  createdBy: 'staff', applies: true, ...r,
});

const entry = (e: Partial<SheetEntry>) =>
  ({
    lessonId: 'l1', subgroup: '*', day: 'TUESDAY', startHour: 3, hours: 2, subject: 'Бази от данни', subjectShort: 'БД',
    type: 'LECTURE', typeLabel: 'л.', teacher: 'доц. Иванов', room: '408 ТВ', weekNumbers: [1, 2, 3], cancelledDates: [], ...e,
  }) as SheetEntry;

const sheet = (group: string, entries: SheetEntry[], date?: string) =>
  ({
    key: `sit-2-${group}-${date ?? ''}`, course: 2, specialty: 'Софтуерни технологии', specialtyShort: 'СИТ', group,
    language: 'BULGARIAN', days: [{ day: 'TUESDAY', label: 'вторник', date, rows: [] }], entries,
  }) as unknown as Sheet;

/** A lecture of two groups, an exercise, a class of other weeks and a part-time class on the same date. */
const SHEETS = [
  sheet('1', [entry({}), entry({ lessonId: 'l2', startHour: 5, subject: 'Логика', typeLabel: 'сем. упр.' }), entry({ lessonId: 'l3', subject: 'Физика', weekNumbers: [2] })]),
  sheet('2', [entry({})]),
  sheet('3', [entry({ lessonId: 'p1', subject: 'Задочен предмет', date: '2026-09-15' })], '2026-09-15'),
];

const response = (status: number) => new Response(null, { status });
const answer = (data: unknown) => Promise.resolve({ data, error: undefined, response: response(200) }) as never;
const refusal = (status: number, detail?: string) =>
  Promise.resolve({ data: undefined, error: detail ? { detail } : '', response: response(status) }) as never;
const offline = () => Promise.reject(new TypeError('Failed to fetch')) as never;

/** Runs a step of the test and lets the answers that are ready reach the page. */
const settle = (step: () => void = () => undefined) =>
  act(async () => {
    step();
    await new Promise((done) => setTimeout(done, 0));
  });

interface Answers {
  records?: () => Promise<never>;
  sheets?: () => Promise<never>;
  term?: () => Promise<never>;
}

function mockGet({ records = () => answer([]), sheets = () => answer(SHEETS), term = () => answer(TERM) }: Answers = {}) {
  return vi.spyOn(api, 'GET').mockImplementation(((path: string) => {
    if (path.endsWith('/lesson-cancellations')) return records();
    if (path.endsWith('/filters')) return answer({ teachers: TEACHERS });
    return path === '/api/term' ? term() : sheets();
  }) as never);
}

const card = (id = RUN, publication: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED', onChanged: () => void = () => undefined) => (
  <CancelledClasses key={id} run={{ id, publication, version: 1 }} grid={DEFAULT_GRID} onChanged={onChanged} />
);

const OPEN = 'Отбележи отпаднало занятие';
const opener = () => screen.getByRole('button', { name: OPEN });

async function openDialog() {
  await waitFor(() => expect(opener()).toBeEnabled());
  opener().focus();
  fireEvent.click(opener());
  return screen.findByRole('dialog', { name: OPEN });
}

const type = (dialog: HTMLElement, date: string) =>
  fireEvent.change(within(dialog).getByLabelText('Дата'), { target: { value: date } });

async function chooseTeacher(dialog: HTMLElement, name = TEACHERS[0].name) {
  const field = within(dialog).getByLabelText('Преподавател');
  await waitFor(() => expect(within(dialog).queryByRole('progressbar')).not.toBeInTheDocument());
  fireEvent.mouseDown(field);
  fireEvent.click(await screen.findByRole('option', { name }));
}

async function chooseTuesday() {
  const dialog = await openDialog();
  type(dialog, '15.09.2026');
  await chooseTeacher(dialog);
  await within(dialog).findByRole('list', { name: 'Занятия на 15.09.2026 г.' });
  return dialog;
}

const MARK = 'Отпада: л. Бази от данни, 09:15 – 11:00';

describe('CancelledClasses', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lists a record with date, hour, class, teacher and groups', async () => {
    mockGet({ records: () => answer([record()]) });
    render(card());
    const row = (await screen.findByText('л. Бази от данни')).closest('tr')!;
    for (const text of ['15.09.2026 г. (вторник)', '09:15 – 11:00', 'доц. Иванов', 'СИТ 2 к. гр. 1'])
      expect(within(row).getByText(text)).toBeInTheDocument();
    expect(screen.queryByText('За ново решение')).not.toBeInTheDocument();
  });

  it('says that there is none, but only after the answer', async () => {
    let finish: (value: never) => void = () => undefined;
    mockGet({ records: () => new Promise<never>((done) => (finish = done)) });
    render(card());
    expect(screen.getByRole('progressbar', { name: 'Зареждане на отпадналите занятия' })).toBeInTheDocument();
    expect(screen.queryByText(/^Няма отпаднали занятия/)).not.toBeInTheDocument();
    await settle(() => finish(answer([])));
    expect(screen.getByText(/^Няма отпаднали занятия/)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows an error, not an empty list, when the list fails, and reads it again', async () => {
    let fails = true;
    mockGet({ records: () => (fails ? offline() : answer([record()])) });
    render(card());
    expect(await screen.findByText(/не могат да бъдат заредени\. Няма връзка/)).toBeInTheDocument();
    expect(screen.queryByText(/^Няма отпаднали занятия/)).not.toBeInTheDocument();
    fails = false;
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    expect(await screen.findByText('л. Бази от данни')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows records that no longer apply first, with their reason, and removes one', async () => {
    let stored = [
      record(),
      record({ id: 'c2', lessonId: 'l9', date: '2026-09-29', applies: false, reason: 'Денят на занятието е сряда, а 29.09.2026 г. е вторник' }),
      record({ id: 'c3', lessonId: 'gone', date: '2026-10-06', applies: false, reason: 'Няма такова занятие в разписа', subject: undefined, typeLabel: undefined, teacherName: undefined, end: undefined, groups: [] }),
    ];
    mockGet({ records: () => answer(stored) });
    const remove = vi.spyOn(api, 'DELETE').mockImplementation((() => {
      stored = stored.filter((r) => r.id !== 'c2');
      return Promise.resolve({ data: undefined, error: undefined, response: response(204) });
    }));
    render(card());
    const [first, second] = await screen.findAllByRole('table');
    expect(first).toHaveAccessibleName('За ново решение');
    expect(second).toHaveAccessibleName('Отпадат');
    expect(within(first).getByText('Денят на занятието е сряда, а 29.09.2026 г. е вторник')).toBeInTheDocument();
    expect(within(first).getByText('Няма такова занятие в разписа')).toBeInTheDocument();
    expect(within(first).getByText('занятие, което вече не е в данните')).toBeInTheDocument();
    expect(within(second).getAllByRole('row')).toHaveLength(2);

    fireEvent.click(within(first).getByRole('button', { name: /^Премахни: л\. Бази от данни/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Премахни' }));
    await waitFor(() => expect(screen.queryByText(/Денят на занятието е сряда/)).not.toBeInTheDocument());
    expect(remove).toHaveBeenCalledWith(expect.any(String), { params: { path: { timetableId: RUN, cancellationId: 'c2' } } });
  });

  it('shows the records of a draft without the button to mark', async () => {
    mockGet({ records: () => answer([record({ applies: false, reason: 'Няма такова занятие в разписа' })]) });
    render(card(RUN, 'DRAFT'));
    expect(await screen.findByText('Няма такова занятие в разписа')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: OPEN })).not.toBeInTheDocument();
  });

  it('shows no card for a draft without records, but says when they could not be read', async () => {
    const get = mockGet();
    const { container, unmount } = render(card(RUN, 'DRAFT'));
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
    unmount();
    mockGet({ records: () => refusal(500) });
    render(card(RUN, 'DRAFT'));
    expect(await screen.findByText(/не могат да бъдат заредени/)).toBeInTheDocument();
  });

  it('reads the records of a draft again after it was changed by hand', async () => {
    const get = mockGet({ records: () => answer([record()]) });
    const draft = (version: number) => (
      <CancelledClasses run={{ id: RUN, publication: 'DRAFT', version }} grid={DEFAULT_GRID} onChanged={() => undefined} />
    );
    const { rerender } = render(draft(1));
    await screen.findByText('л. Бази от данни');
    rerender(draft(2));
    await settle();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('asks before a class is restored, naming it and the date, and focuses the title afterwards', async () => {
    let stored = [record()];
    const onChanged = vi.fn();
    mockGet({ records: () => answer(stored) });
    const remove = vi.spyOn(api, 'DELETE').mockImplementation((() => {
      stored = [];
      return Promise.resolve({ data: undefined, error: undefined, response: response(204) });
    }));
    render(card(RUN, 'PUBLISHED', onChanged));
    fireEvent.click(await screen.findByRole('button', { name: /^Възстанови: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Възстановяване на занятие' });
    expect(within(dialog).getByText(/л\. Бази от данни, 15\.09\.2026 г\. \(вторник\)/)).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
    const confirm = within(dialog).getByRole('button', { name: 'Възстанови' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByText('л. Бази от данни')).not.toBeInTheDocument());
    expect(remove).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Отпаднали занятия')).toHaveFocus();
  });

  it.each([
    [() => refusal(404, `Няма разпис ${RUN} или отпаднало занятие ${OTHER}`), /^Няма разпис или отпаднало занятие\. Обновете страницата\.$/],
    [offline, /^Няма връзка със сървъра/],
  ])('keeps the record and says why it was not withdrawn (%#)', async (fails, reason) => {
    const onChanged = vi.fn();
    mockGet({ records: () => answer([record()]) });
    vi.spyOn(api, 'DELETE').mockImplementation(fails);
    render(card(RUN, 'PUBLISHED', onChanged));
    fireEvent.click(await screen.findByRole('button', { name: /^Възстанови: / }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Възстанови' }));
    expect(await within(dialog).findByText(reason)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Възстанови' })).toBeEnabled();
    expect(screen.getByRole('table', { hidden: true })).toHaveTextContent('Бази от данни');
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('CancelledClasses, the dialog that marks a class', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lists each weekly class of the date once, with all groups, and no part-time class', async () => {
    mockGet();
    render(card());
    const dialog = await chooseTuesday();
    const items = within(dialog).getAllByRole('listitem').map((i) => i.textContent);
    expect(items).toHaveLength(2);
    expect(items[0]).toContain('09:15 – 11:00 · л. Бази от данни');
    expect(items[0]).toContain('зала 408 ТВ · СИТ, 2 курс: група 1, група 2');
    expect(items[1]).toContain('сем. упр. Логика');
    expect(within(dialog).getAllByRole('button', { name: /^Отпада: / })).toHaveLength(2);
  });

  it('puts a marked class into the list without another click and keeps its text in the dialog', async () => {
    let stored: LessonCancellation[] = [];
    const onChanged = vi.fn();
    mockGet({ records: () => answer(stored) });
    let finish: () => void = () => undefined;
    const post = vi.spyOn(api, 'POST').mockImplementation((() =>
      new Promise((done) => {
        finish = () => {
          stored = [record()];
          done({ data: record(), error: undefined, response: response(200) });
        };
      })) as never);
    render(card(RUN, 'PUBLISHED', onChanged));
    const dialog = await chooseTuesday();
    fireEvent.click(within(dialog).getByRole('button', { name: MARK }));
    fireEvent.click(within(dialog).getByRole('button', { name: MARK }));
    expect(within(dialog).getByRole('button', { name: MARK })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Затвори' })).toBeDisabled();
    await settle(() => finish());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(expect.any(String), {
      params: { path: { timetableId: RUN } }, body: { lessonId: 'l1', date: '2026-09-15' },
    });
    expect(within(dialog).getByText('Отпада на 15.09')).toHaveFocus();
    expect(within(dialog).queryByRole('button', { name: MARK })).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Затвори' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('table', { name: 'Отпадат' })).toHaveTextContent('Бази от данни');
    expect(opener()).toHaveFocus();
  });

  it('shows a class that is marked already without the button', async () => {
    mockGet({ records: () => answer([record()]) });
    render(card());
    const dialog = await chooseTuesday();
    expect(within(dialog).getByText('Отпада на 15.09')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: MARK })).not.toBeInTheDocument();
  });

  it.each([
    [400, 'Занятието не се провежда в седмица 1 (15.09.2026 г.)', 'Занятието не се провежда в седмица 1 (15.09.2026 г.)'],
    [404, `Няма разпис ${RUN}`, 'Няма разпис. Обновете страницата.'],
    [409, 'Само занятие от публикуван разпис може да отпадне, а този разпис не е публикуван', 'Само занятие от публикуван разпис може да отпадне, а този разпис не е публикуван'],
    [500, undefined, 'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.'],
    [0, undefined, 'Няма връзка със сървъра. Проверете мрежата и опитайте отново.'],
  ])('says in the dialog why a class was not marked (%s)', async (status, detail, shown) => {
    mockGet();
    vi.spyOn(api, 'POST').mockImplementation((() => (status ? refusal(status, detail) : offline())) as never);
    render(card());
    const dialog = await chooseTuesday();
    fireEvent.click(within(dialog).getByRole('button', { name: MARK }));
    expect(await within(dialog).findByText(`Занятието не е отбелязано. ${shown}`)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: MARK })).toBeEnabled();
    expect(screen.getByText(/^Няма отпаднали занятия/)).toBeInTheDocument();
  });

  it('scrolls to the reason after the classes, also when the server refuses again (D8.1)', async () => {
    const scroll = vi.fn<() => unknown>(() => Promise.resolve());
    Element.prototype.scrollIntoView = scroll;
    try {
      mockGet();
      vi.spyOn(api, 'POST').mockImplementation((() => refusal(500)) as never);
      render(card());
      const dialog = await chooseTuesday();
      for (let refused = 1; refused <= 2; refused++) {
        scroll.mockClear();
        await settle(() => fireEvent.click(within(dialog).getByRole('button', { name: MARK })));
        const message = within(dialog).getByText(/^Занятието не е отбелязано\./).closest('[role="alert"]')!;
        expect(within(dialog).getByRole('list').compareDocumentPosition(message)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(scroll.mock.contexts).toEqual([message]);
        expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
      }
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it.each([
    ['22.09.2026', /^Неучебен ден: Ден на Независимостта/],
    ['08.09.2026', /^08\.09\.2026 г\. е извън семестъра \(14\.09\.2026 г\. – 27\.12\.2026 г\.\)/],
    ['28.12.2026', /^28\.12\.2026 г\. е извън семестъра/],
    ['16.09.2026', /^На 16\.09\.2026 г\. доц\. Иванов няма седмични занятия\. Изберете/],
  ])('says why there is nothing to mark on %s', async (date, text) => {
    mockGet();
    render(card());
    const dialog = await openDialog();
    type(dialog, date);
    await chooseTeacher(dialog);
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^Отпада/ })).not.toBeInTheDocument();
  });

  it('marks a date that cannot be read at its field', async () => {
    mockGet();
    render(card());
    const dialog = await openDialog();
    type(dialog, '31.02.2026');
    expect(within(dialog).getByText(/^Датата не е разпозната/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Дата')).toBeInvalid();
  });

  it.each(['term', 'sheets'] as const)('says when the %s could not be read, and tries again', async (part) => {
    let fails = true;
    const data = { term: TERM, sheets: SHEETS };
    mockGet({ [part]: () => (fails ? refusal(500) : answer(data[part])) });
    render(card());
    const dialog = await openDialog();
    type(dialog, '15.09.2026');
    if (part === 'sheets') await chooseTeacher(dialog);
    expect(await within(dialog).findByText(/^Занятията не могат да бъдат заредени\./)).toBeInTheDocument();
    fails = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Опитай отново' }));
    if (part === 'term') await chooseTeacher(dialog);
    expect(await within(dialog).findByRole('button', { name: MARK })).toBeEnabled();
  });

  it('keeps a late answer away from the card of another timetable', async () => {
    let finish: () => void = () => undefined;
    mockGet();
    vi.spyOn(api, 'POST').mockImplementation((() =>
      new Promise((done) => (finish = () => done({ data: record(), error: undefined, response: response(200) })))) as never);
    const { rerender } = render(card());
    const dialog = await chooseTuesday();
    fireEvent.click(within(dialog).getByRole('button', { name: MARK }));
    rerender(card(OTHER));
    await settle(() => finish());
    expect(await screen.findByText(/^Няма отпаднали занятия/)).toBeInTheDocument();
    expect(screen.queryByText('л. Бази от данни')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a late list away from the card of another timetable', async () => {
    const waiting: ((value: never) => void)[] = [];
    mockGet({ records: () => new Promise<never>((done) => waiting.push(done)) });
    const { rerender } = render(card());
    rerender(card(OTHER));
    await settle(() => waiting[1](answer([])));
    await settle(() => waiting[0](answer([record()])));
    expect(screen.getByText(/^Няма отпаднали занятия/)).toBeInTheDocument();
    expect(screen.queryByText('л. Бази от данни')).not.toBeInTheDocument();
  });
});
