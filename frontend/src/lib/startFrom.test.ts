import { describe, expect, it } from 'vitest';
import type { TimetableStatus } from '../api/client';
import { matchSentence, startOptions } from './startFrom';

const datasets = [
  { id: 'newer', importedAt: '2026-12-04T10:00:00Z' },
  { id: 'chosen', importedAt: '2026-12-03T10:00:00Z' },
  { id: 'older', importedAt: '2026-12-02T10:00:00Z' },
  { id: 'oldest', importedAt: '2026-12-01T10:00:00Z' },
];

function run(id: string, datasetId: string, day: number, more: Partial<TimetableStatus> = {}): TimetableStatus {
  const createdAt = `2026-12-${day}T10:00:00Z`;
  return { id, datasetId, status: 'SOLVED', publication: 'DRAFT', lessons: 1, createdAt, ...more };
}

const offered = (runs: TimetableStatus[], chosen = 'chosen', from = datasets) =>
  startOptions(from, runs, chosen).map((r) => r.id);

describe('startOptions', () => {
  it('offers the published timetable of an older import, also when a draft is newer', () => {
    expect(offered([run('draft', 'older', 20), run('published', 'older', 10, { publication: 'PUBLISHED' })])).toEqual([
      'published',
    ]);
  });

  it('offers the newest solved draft when none is published, whatever the order of the list', () => {
    expect(offered([run('first', 'older', 10), run('last', 'older', 12), run('middle', 'older', 11)])).toEqual(['last']);
  });

  it('offers one timetable for each older import, the newest import first', () => {
    const runs = [run('a', 'oldest', 20), run('b', 'older', 10)];
    expect(offered(runs)).toEqual(['b', 'a']);
    expect(offered(runs, 'chosen', [...datasets].reverse())).toEqual(['b', 'a']);
  });

  it('leaves out solving, failed and cancelled runs', () => {
    expect(
      offered([
        run('solving', 'older', 12, { status: 'SOLVING', publication: undefined }),
        run('failed', 'older', 11, { status: 'FAILED', publication: undefined }),
        run('cancelled', 'older', 10, { publication: 'CANCELLED' }),
      ]),
    ).toEqual([]);
  });

  it('leaves out the runs of the chosen data and of newer or unknown imports', () => {
    expect(offered([run('same', 'chosen', 10), run('later', 'newer', 11), run('lost', 'gone', 12)])).toEqual([]);
  });

  it('offers nothing while the chosen data is not known', () => {
    expect(offered([run('a', 'older', 10)], '')).toEqual([]);
  });
});

describe('matchSentence', () => {
  it.each([
    [249, 1, 2, '249 занятия са разпознати, 1 е ново, 2 отпадат.'],
    [1, 0, 1, '1 занятие е разпознато, 0 са нови, 1 отпада.'],
    [0, 3, 0, '0 занятия са разпознати, 3 са нови, 0 отпадат.'],
  ])('counts %i recognised, %i new and %i removed classes', (recognised, added, removed, text) => {
    expect(matchSentence({ recognised, added, removed })).toBe(text);
  });
});
