import type { Sheet, TimetableStatus } from '../../src/api/client';

/**
 * A fixed answer of the server for the whole university (Q005): 182 weekly sheets, built here so the
 * check needs neither the solver nor a database. Every sheet is fuller than a real one: two subgroups,
 * five days and a two-hour class at every start of R1 (hours 1, 3, ... 11), so 60 classes a sheet and
 * 10 920 in all. The content is the same on every run, so only the page decides the measured time.
 */
export const SHEET_COUNT = 182;

export const RUN: TimetableStatus = {
  id: '50505050-5050-4050-8050-505050505050',
  datasetId: '50505050-5050-4050-8050-000000000182',
  status: 'SOLVED',
  publication: 'PUBLISHED',
  score: '0hard/-17439soft',
  hardScore: 0,
  softScore: -17439,
  feasible: true,
  lessons: 10920,
  version: 1,
  createdAt: '2026-12-13T10:00:00Z',
  finishedAt: '2026-12-13T10:05:00Z',
  publishedAt: '2026-12-13T11:00:00Z',
};

const DAYS = [
  ['MONDAY', 'понеделник'],
  ['TUESDAY', 'вторник'],
  ['WEDNESDAY', 'сряда'],
  ['THURSDAY', 'четвъртък'],
  ['FRIDAY', 'петък'],
] as const;
const STARTS = [1, 3, 5, 7, 9, 11];
const WEEKS = Array.from({ length: 15 }, (_, i) => i + 1);
const SUBGROUPS = ['а', 'б'];
const TYPES = [
  ['LECTURE', 'л.'],
  ['SEMINAR', 'с.у.'],
  ['LAB', 'л.у.'],
] as const;
const SPECIALTIES = [
  ['Софтуерни и интернет технологии', 'СИТ'],
  ['Компютърни системи и технологии', 'КСТ'],
  ['Автоматика, информационна и управляваща техника', 'АИУТ'],
  ['Електроника', 'Е'],
  ['Електротехника', 'ЕТ'],
  ['Корабоводене', 'К'],
  ['Индустриален мениджмънт', 'ИМ'],
] as const;

function sheet(n: number): Sheet {
  const [specialty, specialtyShort] = SPECIALTIES[n % SPECIALTIES.length];
  const course = (n % 4) + 1;
  const entries: Sheet['entries'] = [];
  const days = DAYS.map(([day, label], d) => ({
    day,
    label,
    rows: SUBGROUPS.map((subgroup, s) => ({
      subgroup,
      cells: STARTS.map((startHour, h) => {
        const [type, typeLabel] = TYPES[(d + s + h) % TYPES.length];
        entries.push({
          lessonId: `s${n}-${day}-${subgroup}-${startHour}`,
          day,
          startHour,
          hours: 2,
          subgroup,
          type,
          typeLabel,
          subject: `Дисциплина ${(n * 7 + d * 6 + h) % 97}`,
          subjectShort: `Д${(n * 7 + d * 6 + h) % 97}`,
          teacher: `Преподавател ${(n * 3 + d + h) % 211}`,
          teacherId: `t${(n * 3 + d + h) % 211}`,
          room: `${100 + ((n + d * 5 + h) % 400)} ТВ`,
          weeks: '',
          weekNumbers: WEEKS,
          parity: 'EVERY',
        });
        return { startHour, colSpan: 2, rowSpan: 1, entries: [entries.length - 1], shaded: false };
      }).concat([{ startHour: 13, colSpan: 1, rowSpan: 1, entries: [], shaded: false }]),
    })),
  }));
  return {
    key: `q005-${n}`,
    academicYear: '2026/2027',
    semester: 'ЗИМЕН',
    course,
    stream: '',
    specialty,
    specialtyShort,
    group: String(Math.floor(n / SPECIALTIES.length) + 1),
    language: 'BULGARIAN',
    subgroups: SUBGROUPS,
    entries,
    days,
    electives: [],
    notes: [],
  };
}

export const SHEETS: Sheet[] = Array.from({ length: SHEET_COUNT }, (_, n) => sheet(n));
