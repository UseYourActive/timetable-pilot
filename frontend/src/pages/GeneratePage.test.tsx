import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type DatasetSummary, type TimetableStatus } from '../api/client';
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

  it('offers every run as a radio that the keyboard reaches and that chooses the run once', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined) as never);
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
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined) as never);
    const onSelectRun = show({ runs: [NEW, OLD], selectedRun: NEW.id });
    fireEvent.click(screen.getAllByRole('row')[2]);
    expect(onSelectRun).toHaveBeenCalledWith(OLD.id);
  });
});
