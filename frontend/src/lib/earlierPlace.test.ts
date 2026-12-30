import { describe, expect, it } from 'vitest';
import type { Schemas, Sheet, SheetEntry, TimetableStatus } from '../api/client';
import { earlierText, movedCount, publishedLine } from './earlierPlace';
import { DEFAULT_GRID } from './format';

const PLACE: Schemas['ChangePlace'] = { day: 'MONDAY', startHour: 3, room: '202 ТВ' };
const entry = (lessonId: string, earlier?: unknown) => ({ lessonId, earlier }) as SheetEntry;
const sheet = (...entries: SheetEntry[]) => ({ entries }) as Sheet;

describe('earlierText', () => {
  it('names the weekday, the start hour and the room of a weekly class', () => {
    expect(earlierText(entry('l', PLACE), DEFAULT_GRID)).toBe('променено: беше понеделник, 9:15, зала 202 ТВ');
  });

  it('names the date of a part-time class instead of the weekday, and the hour of the part-time grid', () => {
    const at = (startHour: number, date?: string) => earlierText(entry('l', { ...PLACE, startHour, date }), DEFAULT_GRID);
    expect(at(3, '2026-08-31')).toBe('променено: беше 31.08.2026 г., 9:15, зала 202 ТВ');
    expect(at(7, '2026-08-31')).toBe('променено: беше 31.08.2026 г., 13:15, зала 202 ТВ');
    expect(at(7)).toBe('променено: беше понеделник, 13:30, зала 202 ТВ');
  });

  it('takes a date that the server writes as null for a weekly class', () => {
    expect(earlierText(entry('l', { ...PLACE, date: null }), DEFAULT_GRID)).toBe('променено: беше понеделник, 9:15, зала 202 ТВ');
  });

  it('names a Saturday, which the grid does not have', () => {
    expect(earlierText(entry('l', { ...PLACE, day: 'SATURDAY' }), DEFAULT_GRID)).toContain('беше събота, 9:15');
  });

  it.each([undefined, null])('says nothing for a class whose earlier place is %s', (earlier) => {
    expect(earlierText(entry('l', earlier), DEFAULT_GRID)).toBeUndefined();
  });
});

describe('movedCount', () => {
  it('counts a class on two sheets once and leaves out classes that did not move', () => {
    const shared = entry('shared', PLACE);
    expect(movedCount([sheet(shared, entry('same')), sheet(shared, entry('own', PLACE))])).toBe(2);
  });

  it('is 0 without moved classes and without sheets', () => {
    expect(movedCount([sheet(entry('a'), entry('b', null))])).toBe(0);
    expect(movedCount([])).toBe(0);
  });
});

describe('publishedLine', () => {
  const run = (patch: object) => ({ publishedAt: '2026-10-12T10:00:00Z', replacedTimetableId: 'before', ...patch }) as TimetableStatus;

  it.each([
    [2, 'Публикуван на 12.10.2026 г. 2 преместени занятия спрямо предишния публикуван разпис.'],
    [1, 'Публикуван на 12.10.2026 г. 1 преместено занятие спрямо предишния публикуван разпис.'],
    [0, 'Публикуван на 12.10.2026 г. Няма преместени занятия спрямо предишния публикуван разпис.'],
  ])('writes %i moved classes', (moved, text) => {
    expect(publishedLine(run({}), moved)).toBe(text);
  });

  it.each([undefined, null])('has only the date when the replaced timetable is %s', (replacedTimetableId) => {
    expect(publishedLine(run({ replacedTimetableId }), 0)).toBe('Публикуван на 12.10.2026 г.');
  });

  it('is left out without a timetable or its date', () => {
    expect(publishedLine(undefined, 1)).toBeUndefined();
    expect(publishedLine(run({ publishedAt: undefined }), 1)).toBeUndefined();
  });
});
