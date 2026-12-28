import { fireEvent, render, screen } from '@testing-library/react';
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
      }) as never,
    );
    render(<ImportPage datasets={[]} onImported={() => undefined} />);
    upload('{}');
    expect(await screen.findByText(/Данните не са импортирани\. Сървърът не прие файла/)).toBeInTheDocument();
  });
});
