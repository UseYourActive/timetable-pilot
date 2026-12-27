import { describe, expect, it } from 'vitest';
import { groupCalendarKey, sha256Hex } from './calendarKey';

describe('sha256Hex', () => {
  it('gives the published SHA-256 values', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    // Longer than one block of 64 bytes.
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('hashes Cyrillic as UTF-8', () => {
    expect(sha256Hex('Изкуствен интелект|2|BULGARIAN|1')).toBe(
      '660ffb10d78af34d5a402045a307f82547c2a4191a0927a1522f01685813575c',
    );
  });
});

describe('groupCalendarKey', () => {
  it('gives the key that the calendar export gives the sheet', () => {
    // Values of CalendarExporter.groupKey, also seen by the UI test of PR #250.
    expect(groupCalendarKey('Изкуствен интелект|2|BULGARIAN|1')).toBe('group-660ffb10d78af34d');
    expect(groupCalendarKey('Изкуствен интелект|2|ENGLISH|1')).toBe('group-78f12cb520aeb5f5');
  });

  it('gives each week of a part-time cohort its own key', () => {
    const keys = ['x|2|BULGARIAN|1/1', 'x|2|BULGARIAN|1/2', 'x|2|BULGARIAN|1/3'].map(groupCalendarKey);
    expect(new Set(keys).size).toBe(3);
  });
});
