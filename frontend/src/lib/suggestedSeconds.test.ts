import { describe, expect, it } from 'vitest';
import { suggestedSeconds } from './suggestedSeconds';

describe('suggestedSeconds', () => {
  it.each([
    [0, 60],
    [251, 60],
    [300, 60],
    [301, 120],
    [1000, 240],
    // The recommended time of Q001 for the whole university.
    [2437, 600],
    // The limit of the contract.
    [100000, 3600],
  ])('suggests for %i classes %i seconds', (lessons, seconds) => {
    expect(suggestedSeconds(lessons)).toBe(seconds);
  });

  it('gives whole minutes from 60 to 3600 and never less for more classes', () => {
    let before = 60;
    const wrong: number[] = [];
    for (let lessons = 0; lessons <= 6000; lessons++) {
      const seconds = suggestedSeconds(lessons);
      if (seconds < before || seconds > 3600 || seconds % 60 !== 0) wrong.push(lessons);
      before = seconds;
    }
    expect(wrong).toEqual([]);
    expect(before).toBe(1560);
  });
});
