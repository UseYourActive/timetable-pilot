// The parts of the client tests in CI (#1012): no test file may be lost or run twice, whatever files there are.
import { partsBySize } from '../../sharding';

const FILES = Array.from({ length: 52 }, (_, i) => ({ path: `src/f${i}.test.ts`, size: 500 + ((i * 7919) % 50_000) }));
const paths = (parts: { path: string }[][]) => parts.map((part) => part.map((f) => f.path));

describe('partsBySize', () => {
  it.each([1, 2, 3, 60])('puts every file into exactly one of %i parts', (count) => {
    const parts = partsBySize(FILES, count);
    expect(parts).toHaveLength(count);
    expect(paths(parts).flat().sort()).toEqual(FILES.map((f) => f.path).sort());
  });

  it('gives the same parts in whatever order the files come, also for files of one size', () => {
    const same = [...FILES, { path: 'src/a.test.ts', size: 900 }, { path: 'src/b.test.ts', size: 900 }];
    expect(paths(partsBySize([...same].reverse(), 3))).toEqual(paths(partsBySize(same, 3)));
  });

  it('gives each part about the same work', () => {
    const sums = partsBySize(FILES, 3).map((part) => part.reduce((sum, f) => sum + f.size, 0));
    expect(Math.max(...sums) / Math.min(...sums)).toBeLessThan(1.1);
  });
});
