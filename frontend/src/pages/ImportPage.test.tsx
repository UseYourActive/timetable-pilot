import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type DatasetSummary } from '../api/client';
import { ImportPage } from './ImportPage';

const dataset = {
  id: 'd1',
  name: 'ai-sit.json',
  importedAt: '2026-12-28T10:00:00Z',
  teachers: 40,
  perfokartas: 12,
  rows: 300,
  fullTimeRows: 250,
  partTimeRows: 50,
  lessons: 251,
  courseProjects: 3,
  memberships: 7,
  warnings: [],
} as unknown as DatasetSummary;

function upload(text: string) {
  const file = new File([text], 'data.json', { type: 'application/json' });
  fireEvent.change(screen.getByTestId('file-input'), { target: { files: [file] } });
}

describe('ImportPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a progress bar while the datasets load', () => {
    render(<ImportPage datasets={[]} loaded={false} onImported={() => undefined} />);
    expect(screen.getByRole('progressbar', { name: 'Зареждане на импортираните данни' })).toBeInTheDocument();
    expect(screen.queryByText(/Още няма импортирани данни/)).not.toBeInTheDocument();
  });

  it('says what to do next when nothing is imported yet', () => {
    render(<ImportPage datasets={[]} onImported={() => undefined} />);
    expect(screen.getByText(/Още няма импортирани данни\. Изберете JSON файла с перфокартите/)).toBeInTheDocument();
  });

  it('says in Bulgarian when the datasets cannot be loaded', () => {
    render(<ImportPage datasets={[]} loadError="Няма връзка със сървъра." onImported={() => undefined} />);
    const alert = screen.getByText(/Импортираните данни не могат да бъдат заредени\. Няма връзка/);
    expect(alert.closest('[role="alert"]')).not.toBeNull();
  });

  it('shows the numbers of an imported dataset', () => {
    render(<ImportPage datasets={[dataset]} onImported={() => undefined} />);
    expect(screen.getByText('ai-sit.json')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Седмични занятия' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '251' })).toBeInTheDocument();
  });

  it('says in Bulgarian that a file is not JSON, without calling the server', async () => {
    const post = vi.spyOn(api, 'POST');
    render(<ImportPage datasets={[]} onImported={() => undefined} />);
    upload('not json');
    expect(await screen.findByText(/Файлът не е JSON/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('says in Bulgarian why the server refused the file', async () => {
    vi.spyOn(api, 'POST').mockReturnValue(
      Promise.resolve({
        data: undefined,
        error: { detail: 'bad' },
        response: new Response(null, { status: 400 }),
      }),
    );
    render(<ImportPage datasets={[]} onImported={() => undefined} />);
    upload('{}');
    expect(await screen.findByText(/Данните не са импортирани\. Сървърът не прие файла/)).toBeInTheDocument();
  });

  it('shows a spinner in the upload button while the file is sent', () => {
    vi.spyOn(api, 'POST').mockReturnValue(new Promise(() => undefined));
    render(<ImportPage datasets={[]} onImported={() => undefined} />);
    upload('{}');
    const button = screen.getByText('Зарежда се…');
    expect(within(button).getByRole('progressbar', { name: 'Импортиране' })).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the course projects 50 at a time, with the heads aligned like their text', async () => {
    const projects = Array.from({ length: 120 }, (_, i) => ({
      discipline: `Проект ${i + 1}`, teacherName: 'Иванов', specialty: 'СИТ', course: 2, group: '1', language: 'BULGARIAN',
    }));
    vi.spyOn(api, 'GET').mockReturnValue(
      Promise.resolve({ data: projects, error: undefined, response: new Response() }),
    );
    render(<ImportPage datasets={[dataset]} onImported={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Курсови проекти/ }));

    const table = await screen.findByRole('table', { name: 'Курсови проекти' });
    expect(within(table).getAllByRole('row')).toHaveLength(51);
    expect(within(table).getAllByRole('cell', { name: 'български' })).toHaveLength(50);
    for (const cell of [...within(table).getAllByRole('columnheader'), ...within(table).getAllByRole('cell')]) {
      expect(cell).not.toHaveStyle({ textAlign: 'right' });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (70 оставащи)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Покажи още (20 оставащи)' }));
    expect(within(table).getAllByRole('row')).toHaveLength(121);
    expect(screen.queryByRole('button', { name: /Покажи още/ })).not.toBeInTheDocument();
  });

  it('lets the user try another file after the server refused one, and takes the message away', async () => {
    const post = vi.spyOn(api, 'POST').mockResolvedValueOnce({
      data: undefined,
      error: { detail: 'bad' },
      response: new Response(null, { status: 400 }),
    });
    const onImported = vi.fn();
    render(<ImportPage datasets={[]} onImported={onImported} />);
    upload('{}');
    const message = await screen.findByText(/Данните не са импортирани\. Сървърът не прие файла/);
    expect(message.closest('[role="alert"]')).not.toBeNull();
    const button = await screen.findByText('Избери JSON файл');
    expect(button).not.toHaveAttribute('aria-disabled', 'true');
    expect(onImported).not.toHaveBeenCalled();

    post.mockResolvedValueOnce({ data: dataset, error: undefined, response: new Response() });
    upload('{}');
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(dataset));
    expect(screen.queryByText(/Данните не са импортирани/)).not.toBeInTheDocument();
  });

  it.each([
    ['the typed name', 'Зимен семестър', 'Зимен семестър'],
    ['the name of the file when none is typed', '', 'data.json'],
  ])('sends the file with %s and hands over the answer of the server', async (_, typed, sent) => {
    const post = vi
      .spyOn(api, 'POST')
      .mockResolvedValue({ data: dataset, error: undefined, response: new Response() });
    const onImported = vi.fn();
    render(<ImportPage datasets={[]} onImported={onImported} />);
    if (typed) fireEvent.change(screen.getByLabelText('Име (по избор)'), { target: { value: typed } });
    upload('{"perfokartas":[]}');

    await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
    expect(onImported).toHaveBeenCalledWith(dataset);
    expect(post.mock.calls).toEqual([
      ['/api/datasets', { body: { perfokartas: [] }, params: { query: { name: sent } } }],
    ]);
  });

  it('shows every number of a dataset under its head, and its notes', () => {
    const warnings = ['Ред 7: няма зала', 'Ред 9: няма преподавател'];
    render(<ImportPage datasets={[{ ...dataset, warnings }]} onImported={() => undefined} />);
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    const values = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(heads.map((h, i) => [h, values[i]])).toEqual([
      ['Преподаватели', '40'],
      ['Перфокарти', '12'],
      ['Редове', '300'],
      ['Редовно', '250'],
      ['Задочно', '50'],
      ['Седмични занятия', '251'],
      ['Курсови проекти', '3'],
      ['Заетости', '7'],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Бележки по данните (2)' }));
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(warnings);
  });

  it('loads the course projects of the opened import only when they are opened', async () => {
    const project = {
      discipline: 'Бази от данни', teacherName: 'доц. Иванов', specialty: 'СИТ', course: 2, group: '1б', language: 'BULGARIAN',
    };
    const get = vi
      .spyOn(api, 'GET')
      .mockResolvedValue({ data: [project], error: undefined, response: new Response() });
    render(<ImportPage datasets={[dataset, { ...dataset, id: 'd2', name: 'second.json' }]} onImported={() => undefined} />);
    expect(get).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: /Курсови проекти/ })[1]);
    const table = await screen.findByRole('table', { name: 'Курсови проекти' });
    for (const name of ['Бази от данни', 'доц. Иванов', '1б']) {
      expect(within(table).getByRole('cell', { name })).toBeInTheDocument();
    }
    expect(get.mock.calls).toEqual([
      ['/api/datasets/{datasetId}/course-projects', { params: { path: { datasetId: 'd2' } } }],
    ]);
  });
});
