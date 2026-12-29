import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import type { ProposalChoice } from '../lib/exams';
import { ExamProposalPicker } from './ExamProposalPicker';

const DATASETS = [
  { id: 'new', name: 'нов.json', importedAt: '2026-12-29T10:00:00Z' },
  { id: 'old', name: 'стар.json', importedAt: '2026-10-01T10:00:00Z' },
];

const exam = (n: number, specialty: string, course: number) => ({
  id: `exam-${n}`,
  discipline: `Дисциплина ${n}`,
  examiners: [`Преподавател ${n}`],
  students: 30,
  groups: [{ specialty, course, group: '1', language: 'BULGARIAN' }],
});
/** 60 exams of СИТ in course 2, more than are drawn at once, and 5 of КСТ in course 3. */
const EXAMS = Array.from({ length: 65 }, (_, i) => (i < 60 ? exam(i + 1, 'СИТ', 2) : exam(i + 1, 'КСТ', 3)));
const label = (n: number) => `Дисциплина ${n}, ${n <= 60 ? 'СИТ, 2' : 'КСТ, 3'} курс, група 1 (български)`;

type Request = { params?: { path: { datasetId: string }; query: { semester: string } } };
const ok = (data: unknown) => ({ data, error: undefined, response: new Response() });
const failed = { data: undefined, error: {}, response: new Response(null, { status: 500 }) };

/** `proposal` gets the dataset and the semester of a request and gives its answer. */
function mockGet(proposal: (dataset: string, semester: string) => unknown, datasets: () => unknown = () => ok(DATASETS)) {
  return vi.spyOn(api, 'GET').mockImplementation(((path: string, request?: Request) =>
    Promise.resolve(
      path === '/api/datasets' ? datasets() : proposal(request!.params!.path.datasetId, request!.params!.query.semester),
    )) as never);
}

const all = (_: string, semester: string) => ok({ semester, academicYear: 2026, exams: EXAMS });

function Picker() {
  const [choice, setChoice] = useState<ProposalChoice>();
  return <ExamProposalPicker choice={choice} onChoice={setChoice} />;
}

const tick = (n: number) => screen.getByRole('checkbox', { name: `Избери ${label(n)}` });
const tickAll = () => screen.getByRole('checkbox', { name: 'Избери всички показани' });
const rows = () => screen.getAllByRole('row').length - 1;

async function choose(select: string, option: string | RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: select }));
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}

describe('ExamProposalPicker', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads the exams of the newest import and the winter semester', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const get = mockGet(() => new Promise((resolve) => (finish = resolve)));
    render(<Picker />);
    expect(screen.getByRole('progressbar', { name: 'Зареждане на импортираните данни' })).toBeInTheDocument();
    expect(await screen.findByRole('progressbar', { name: 'Зареждане на предложените изпити' })).toBeInTheDocument();
    finish(all('new', 'ZIMEN'));
    expect(await screen.findByText('Избрани: 0 от 65')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Импорт' })).toHaveTextContent('нов.json');
    expect(screen.getByRole('combobox', { name: 'Семестър' })).toHaveTextContent('зимен');
    expect(get).toHaveBeenLastCalledWith('/api/datasets/{datasetId}/exam-proposal', {
      params: { path: { datasetId: 'new' }, query: { semester: 'ZIMEN' } },
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Импорт' }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent.split(' ')[0])).toEqual(['нов.json', 'стар.json']);
  });

  it('says what the list does not know and shows each exam, none ticked', async () => {
    mockGet(all);
    render(<Picker />);
    const notice = await screen.findByText(/Перфокартата не посочва формата на оценяване/);
    expect(notice).toHaveTextContent('само дисциплини с лекция в импортираните перфокарти');
    expect(notice).toHaveTextContent('може да не е пълната сесия');
    const row = tick(1).closest('tr')!;
    for (const text of ['СИТ', '2', '1 (български)', 'Дисциплина 1']) {
      expect(within(row).getByRole('cell', { name: text })).toBeInTheDocument();
    }
    expect(screen.getByLabelText(`Изпитващи: ${label(1)}`)).toHaveValue('Преподавател 1');
    expect(screen.getByLabelText(`Студенти: ${label(1)}`)).toHaveValue('30');
    expect(screen.getAllByRole('checkbox').filter((c) => (c as HTMLInputElement).checked)).toEqual([]);
  });

  it.each([
    ['Импорт', /^стар\.json/, 'old', 'ZIMEN'],
    ['Семестър', 'летен', 'new', 'LETEN'],
  ])('another value of „%s“ reads a new list without the ticks and edits', async (select, option, datasetId, semester) => {
    const get = mockGet(all);
    render(<Picker />);
    await screen.findByText('Избрани: 0 от 65');
    fireEvent.click(tick(1));
    fireEvent.change(screen.getByLabelText(`Студенти: ${label(1)}`), { target: { value: '7' } });
    await choose(select, option);
    expect(await screen.findByText('Избрани: 0 от 65')).toBeInTheDocument();
    expect(tick(1)).not.toBeChecked();
    expect(screen.getByLabelText(`Студенти: ${label(1)}`)).toHaveValue('30');
    expect(get).toHaveBeenLastCalledWith('/api/datasets/{datasetId}/exam-proposal', {
      params: { path: { datasetId }, query: { semester } },
    });
  });

  it('never shows a late answer of an earlier choice', async () => {
    let late: (value: unknown) => void = () => undefined;
    mockGet((_, semester) =>
      semester === 'ZIMEN' ? new Promise((resolve) => (late = resolve)) : ok({ semester, exams: [EXAMS[0]] }),
    );
    render(<Picker />);
    await screen.findByRole('progressbar', { name: 'Зареждане на предложените изпити' });
    await choose('Семестър', 'летен');
    expect(await screen.findByText('Избрани: 0 от 1')).toBeInTheDocument();
    await act(() => {
      late(all('new', 'ZIMEN'));
      return Promise.resolve();
    });
    expect(screen.getByText('Избрани: 0 от 1')).toBeInTheDocument();
  });

  it('explains failed datasets and reads them again', async () => {
    let answers = 0;
    mockGet(all, () => (answers++ === 0 ? failed : ok(DATASETS)));
    render(<Picker />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Импортираните данни не могат да бъдат заредени. Сървърът не успя да изпълни заявката.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    expect(await screen.findByText('Избрани: 0 от 65')).toBeInTheDocument();
  });

  it('explains failed exams and reads them again', async () => {
    let answers = 0;
    mockGet((d, s) => (answers++ === 0 ? failed : all(d, s)));
    render(<Picker />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Изпитите не могат да бъдат заредени. Сървърът не успя да изпълни заявката.',
    );
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));
    expect(await screen.findByText('Избрани: 0 от 65')).toBeInTheDocument();
    expect(screen.queryByText(/не могат да бъдат заредени/)).not.toBeInTheDocument();
  });

  it('says what to do without datasets and without lectures', async () => {
    mockGet(all, () => ok([]));
    const { unmount } = render(<Picker />);
    expect(await screen.findByText(/Няма импортирани данни\. Първо импортирайте перфокарти/)).toBeInTheDocument();
    unmount();
    vi.restoreAllMocks();
    mockGet((_, semester) => ok({ semester, exams: [] }));
    render(<Picker />);
    expect(await screen.findByText(/няма лекции .* Изберете друг семестър или друг импорт\./)).toBeInTheDocument();
  });

  it('draws 50 rows at once and the next ones on „Покажи още“', async () => {
    mockGet(all);
    render(<Picker />);
    await screen.findByText('Избрани: 0 от 65');
    expect(rows()).toBe(50);
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (15 оставащи)' }));
    expect(rows()).toBe(65);
  });

  it('ticks all that match the filters, also those not drawn, and no others', async () => {
    mockGet(all);
    render(<Picker />);
    await screen.findByText('Избрани: 0 от 65');
    await choose('Специалност', 'СИТ');
    fireEvent.click(tickAll());
    expect(screen.getByText('Избрани: 60 от 65')).toBeInTheDocument();
    await choose('Специалност', 'Всички');
    expect(tickAll()).toHaveAttribute('data-indeterminate', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (15 оставащи)' }));
    expect(tick(60)).toBeChecked();
    expect(tick(61)).not.toBeChecked();
    await choose('Специалност', 'СИТ');
    fireEvent.click(tickAll());
    expect(screen.getByText('Избрани: 0 от 65')).toBeInTheDocument();
  });

  it('keeps ticks and edits of rows that a filter hides', async () => {
    mockGet(all);
    render(<Picker />);
    await screen.findByText('Избрани: 0 от 65');
    fireEvent.click(tick(1));
    fireEvent.change(screen.getByLabelText(`Изпитващи: ${label(1)}`), { target: { value: 'Друг' } });
    await choose('Курс', '3');
    expect(rows()).toBe(5);
    expect(screen.getByText('Избрани: 1 от 65')).toBeInTheDocument();
    await choose('Курс', 'Всички');
    expect(tick(1)).toBeChecked();
    expect(screen.getByLabelText(`Изпитващи: ${label(1)}`)).toHaveValue('Друг');
  });

  it('explains wrong values of a ticked exam at the field, and by name when its row is hidden', async () => {
    mockGet(all);
    render(<Picker />);
    await screen.findByText('Избрани: 0 от 65');
    const students = screen.getByLabelText(`Студенти: ${label(1)}`);
    const examiners = screen.getByLabelText(`Изпитващи: ${label(1)}`);
    fireEvent.change(students, { target: { value: '1.5' } });
    fireEvent.change(examiners, { target: { value: ' , ' } });
    expect(students).toHaveAttribute('aria-invalid', 'false');
    fireEvent.click(tick(1));
    expect(students).toHaveAccessibleDescription('Въведете цяло число, поне 1.');
    expect(examiners).toHaveAccessibleDescription('Въведете поне един изпитващ.');
    expect(screen.queryByText(/които сега не се виждат/)).not.toBeInTheDocument();
    await choose('Курс', '3');
    expect(screen.getByText(/които сега не се виждат/)).toHaveTextContent(label(1));
  });
});
