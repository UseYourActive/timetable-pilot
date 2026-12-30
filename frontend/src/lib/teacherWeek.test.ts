import { describe, expect, it } from 'vitest';
import type { Sheet, SheetEntry } from '../api/client';
import { teacherDays } from './teacherWeek';

const entry = (patch: Partial<SheetEntry>): SheetEntry =>
  ({
    lessonId: 'l', day: 'MONDAY', startHour: 1, hours: 2, subgroup: '*', type: 'LECTURE', typeLabel: 'л.',
    subject: 'Бази от данни', subjectShort: 'БД', teacher: 'доц. Иванов', teacherId: 't1', room: '420 НУК',
    weeks: '', parity: 'EVERY', ...patch,
  });

const sheet = (group: string, entries: SheetEntry[], patch: Partial<Sheet> = {}): Sheet =>
  ({
    key: `sit-2-${group}`, course: 2, specialty: 'Софтуерни и интернет технологии', specialtyShort: 'СИТ', group,
    language: 'BULGARIAN', subgroups: ['а', 'б', 'в'], entries, electives: [], notes: [],
    days: [
      { day: 'MONDAY', label: 'понеделник', rows: [] },
      { day: 'TUESDAY', label: 'вторник', rows: [] },
    ],
    ...patch,
  }) as unknown as Sheet;

const dated = (date: string) => ({ day: 'SATURDAY', date, label: `${date.slice(8)}.${date.slice(5, 7)}.2026 г.`, rows: [] });
const ids = (sheets: Sheet[]) => teacherDays(sheets).map((d) => [d.key, ...d.classes.map((c) => c.entry.lessonId)]);
const groups = (sheets: Sheet[]) => teacherDays(sheets).flatMap((d) => d.classes.map((c) => c.groups));

describe('teacherDays', () => {
  it('shows a lecture of four groups once and names all four', () => {
    expect(groups(['1', '2', '3', '4'].map((g) => sheet(g, [entry({})])))).toEqual([
      ['СИТ, 2 курс: група 1, група 2, група 3, група 4'],
    ]);
  });

  it('keeps the groups of another specialty, course or language apart', () => {
    expect(
      groups([
        sheet('1', [entry({})]),
        sheet('1', [entry({})], { language: 'ENGLISH' }),
        sheet('1', [entry({})], { specialty: 'Компютърни системи и технологии', specialtyShort: 'КСТ', course: 3 }),
      ]),
    ).toEqual([['СИТ, 2 курс: група 1', 'СИТ (ENGLISH), 2 курс: група 1', 'КСТ, 3 курс: група 1']]);
  });

  it('writes the full names of two specialties with the same abbreviation, in every class', () => {
    const supply = { specialty: 'Електроснабдяване и електрообзавеждане (задочно)', specialtyShort: 'ЕЕЗ' };
    const engineering = { specialty: 'Електротехника и електротехнологии (задочно)', specialtyShort: 'ЕЕЗ' };
    const alone = entry({ lessonId: 'alone', startHour: 5 });
    expect(
      groups([sheet('1', [entry({})], supply), sheet('1', [entry({}), alone], engineering), sheet('1', [entry({})])]),
    ).toEqual([
      [
        'Електроснабдяване и електрообзавеждане (задочно), 2 курс: група 1',
        'Електротехника и електротехнологии (задочно), 2 курс: група 1',
        'СИТ, 2 курс: група 1',
      ],
      ['Електротехника и електротехнологии (задочно), 2 курс: група 1'],
    ]);
  });

  it('names the subgroups of a class that is not held for the whole group', () => {
    expect(
      groups([
        sheet('1', [entry({ subgroup: 'б' }), entry({ subgroup: 'а' })]),
        sheet('2', [entry({ subgroup: 'в' })]),
        sheet('3', [entry({})]),
      ]),
    ).toEqual([['СИТ, 2 курс: група 1 (подгрупи а, б), група 2 (подгрупа в), група 3']]);
  });

  it('orders weekly classes by weekday and first hour, whatever the order of the sheets', () => {
    expect(
      ids([
        sheet('1', [entry({ lessonId: 'tue', day: 'TUESDAY' }), entry({ lessonId: 'late', startHour: 9 })]),
        sheet('2', [entry({ lessonId: 'early', startHour: 3 })]),
      ]),
    ).toEqual([['MONDAY', 'early', 'late'], ['TUESDAY', 'tue']]);
  });

  it('puts dated classes after the weekly ones, by date', () => {
    const partTime = (date: string, lessonId: string) =>
      sheet('1', [entry({ lessonId, day: 'SATURDAY', date })], { days: [dated(date)] });
    const sheets = [partTime('2026-10-10', 'second'), partTime('2026-09-26', 'first'), sheet('2', [entry({ day: 'TUESDAY' })])];
    expect(ids(sheets)).toEqual([['TUESDAY', 'l'], ['2026-09-26', 'first'], ['2026-10-10', 'second']]);
    expect(teacherDays(sheets).map((d) => [d.label, d.date])).toEqual([
      ['вторник', undefined],
      ['26.09.2026 г.', '2026-09-26'],
      ['10.10.2026 г.', '2026-10-10'],
    ]);
  });

  it('keeps an odd-week and an even-week class at the same hour, the odd one first', () => {
    const even = entry({ lessonId: 'even', weeks: 'четна седм.', weekNumbers: [2, 4] });
    const odd = entry({ lessonId: 'odd', weeks: 'нечетна седм.', weekNumbers: [1, 3] });
    expect(ids([sheet('1', [even, odd])])).toEqual([['MONDAY', 'odd', 'even']]);
  });

  it('has no days without sheets', () => {
    expect(teacherDays([])).toEqual([]);
  });
});

describe('the dates on which a joined class is not held (#888)', () => {
  const first = entry({ weekNumbers: [1, 2], cancelledDates: ['2026-09-21'] });
  const second = entry({ weekNumbers: [1, 2, 3], cancelledDates: ['2026-09-14', '2026-09-21', '2026-09-28'] });
  const dates = (sheets: Sheet[]) => teacherDays(sheets).flatMap((d) => d.classes.map((c) => c.entry.cancelledDates));

  it('are those of all sheets, once each and ascending, whatever the order of the sheets', () => {
    const all = ['2026-09-14', '2026-09-21', '2026-09-28'];
    expect(dates([sheet('1', [first]), sheet('2', [second])])).toEqual([all]);
    expect(dates([sheet('2', [second]), sheet('1', [first])])).toEqual([all]);
  });

  it('are found when the first sheet has none, and leave the sheets of the server unchanged', () => {
    const plain = entry({ weekNumbers: [1, 2] });
    expect(dates([sheet('1', [plain]), sheet('2', [second])])).toEqual([second.cancelledDates]);
    expect(plain.cancelledDates).toBeUndefined();
  });

  it('stay absent for a class that is always held', () => {
    expect(dates([sheet('1', [entry({})])])).toEqual([undefined]);
  });
});
