// Downloads and parses the official winter exam schedules from umo.tu-varna.bg.
//   node tools/umo/exams.mjs fetch   saves the pages in data/umo/exams/html
//   node tools/umo/exams.mjs parse   writes data/umo/exams/exams.json and prints the statistics
// The pages are tables exported from Excel; the forms are plain POST requests.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = 'data/umo/exams';
const PAGES = {
  'full-time-regular': ['com_zimna_sesia_redovno', 'kurs=6&potok=1'],
  'full-time-resit': ['com_zimna_popravitelna_sesia', 'katedra=0'],
  'part-time': ['com_zimna_sesia_zadochno', 'kurs=6'],
  ...Object.fromEntries([1, 2, 3, 4].map((k) => [`tests-course-${k}`, ['com_tek_kontrol_zimen_sem', `kurs=${k}`]])),
};

const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cells = (html) => [...html.matchAll(/<tr[^>]*>([\s\S]*?)(?=<tr|<\/table)/gi)]
  .map((row) => [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)(?=<t[dh]|<\/tr|$)/gi)].map((c) => text(c[1])));
const page = (name) => cells(readFileSync(`${OUT}/html/${name}.html`, 'utf8'));

/** 28.01.2027 to 2027-01-28, or null. */
export function isoDate(value = '') {
  const m = /^(\d{1,2})[.,](\d{1,2})[.,](\d{4})/.exec(value);
  return m && `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}
/** The sheets write whole hours; "1 3" is a typing slip for 13. */
const hour = (value = '') => Number(value.replace(/\s/g, '')) || null;

/** Walks rows made of a group header, its values and the exams below them. */
function grouped(rows, groupOf, examOf) {
  const exams = [];
  let group = null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (/^Курс/.test(row[0] ?? '')) group = groupOf(rows[++i]);
    else if (group && row[0] && !/^Дисциплина/.test(row[0])) {
      const exam = examOf(row);
      if (exam) exams.push({ ...group, discipline: row[0], teacher: row[1], ...exam });
    }
  }
  return exams;
}
const slot = (date, room, time) => (isoDate(date) ? { date: isoDate(date), hour: hour(time), room } : null);

export const fullTime = (rows) => grouped(rows,
  ([course, stream, group, specialty]) => ({ course: Number(course), stream, group, specialty }),
  (r) => slot(r[2], r[3], r[4]));
export const partTime = (rows) => grouped(rows,
  ([course, specialty]) => ({ course: Number(course), specialty }),
  (r) => {
    const [regular, resit] = [slot(r[2], r[3], r[4]), slot(r[5], r[6], r[7])];
    return regular || resit ? { regular, resit } : null;
  });

/** Resits are published per teacher; without an hour in the room cell they start at 9:00. */
export function resits(rows) {
  const result = [];
  let department = null;
  for (const row of rows) {
    const heading = /^Катедра\s*(.*)$/.exec(row.filter(Boolean).join(' '));
    if (heading) department = heading[1];
    else if (isoDate(row[2])) {
      const [, room, from] = /^(.*?)(?:\s*-?\s*от\s*(\d+)\s*ч?\.?.*)?$/.exec(row[3]);
      result.push({ department, teacher: row[1], date: isoDate(row[2]), hour: Number(from ?? 9), room });
    }
  }
  return result;
}

const count = (items, key) => {
  const result = new Map();
  for (const x of items) result.set(key(x), (result.get(key(x)) ?? 0) + 1);
  return [...result].sort((a, b) => b[1] - a[1]);
};
const groupBy = (items, key) => {
  const result = new Map();
  for (const x of items) result.set(key(x), [...(result.get(key(x)) ?? []), x]);
  return [...result.values()];
};
const days = (from, to) => (new Date(to) - new Date(from)) / 86_400_000;
const weekday = (date) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(date).getUTCDay()];
const gaps = (items, key) => groupBy(items, key).flatMap((list) => {
  const dates = list.map((x) => x.date).sort();
  return dates.slice(1).map((d, i) => days(dates[i], d));
});

function report({ regular, partTime: part, resit }) {
  const line = (title, entries) => console.log(`${title}: ${entries.map(([k, n]) => `${k} (${n})`).join(', ')}`);
  const group = (x) => [x.course, x.specialty, x.stream, x.group].join('|');
  const describe = (title, items) => {
    const dates = items.map((x) => x.date).sort();
    console.log(`\n${title}: ${items.length} rows, ${dates[0]} to ${dates.at(-1)}`);
    line('  weekday', count(items, (x) => weekday(x.date)));
    line('  start hour', count(items, (x) => x.hour));
  };
  describe('Full-time regular', regular);
  line('  exams per group', count(groupBy(regular, group), (l) => l.length));
  line('  days between exams of a group', count(gaps(regular, group), (x) => x));
  const sittings = groupBy(regular, (x) => [x.teacher, x.discipline, x.date, x.hour, x.room].join('|')).map((l) => ({ ...l[0], groups: l.length }));
  console.log(`  sittings: ${sittings.length}`);
  line('  groups per sitting', count(sittings, (x) => x.groups));
  line('  sittings per teacher and day', count(groupBy(sittings, (x) => x.teacher + x.date), (l) => l.length));
  line('  sittings sharing room, day and hour', count(groupBy(sittings, (x) => [x.room, x.date, x.hour].join('|')), (l) => l.length));
  for (const kind of ['regular', 'resit']) {
    const items = part.filter((x) => x[kind]).map((x) => ({ ...x, ...x[kind] }));
    describe(`Part-time ${kind}`, items);
    line('  days between exams of a group', count(gaps(items, group), (x) => x));
  }
  const waits = part.filter((x) => x.regular && x.resit).map((x) => days(x.regular.date, x.resit.date)).sort((a, b) => a - b);
  console.log(`  days from regular exam to resit: ${waits[0]} to ${waits.at(-1)}, median ${waits[waits.length >> 1]}`);
  describe('Full-time resit (one row per teacher)', resit);
  console.log(`  departments: ${new Set(resit.map((x) => x.department)).size}, teachers with several rows: ${count(resit, (x) => x.teacher).filter(([, n]) => n > 1).length}`);
}

async function main(command) {
  if (command === 'fetch') {
    mkdirSync(`${OUT}/html`, { recursive: true });
    for (const [name, [option, body]] of Object.entries(PAGES)) {
      const response = await fetch(`http://umo.tu-varna.bg/index.php?option=${option}`, {
        method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'timetable-pilot-fetch/0.1' },
      });
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      writeFileSync(`${OUT}/html/${name}.html`, await response.text());
      console.log(name);
      await new Promise((resolve) => setTimeout(resolve, 3000)); // be gentle with the site
    }
    return;
  }
  if (!existsSync(`${OUT}/html`)) throw new Error(`Unpack ${OUT}/html.tar.gz first, or run "fetch"`);
  const result = { regular: fullTime(page('full-time-regular')), partTime: partTime(page('part-time')), resit: resits(page('full-time-resit')) };
  const lines = Object.entries(result).map(([k, v]) => `"${k}":[\n${v.map((x) => JSON.stringify(x)).join(',\n')}\n]`);
  writeFileSync(`${OUT}/exams.json`, `{${lines.join(',\n')}}\n`);
  report(result);
}

if (process.argv[1]?.endsWith('exams.mjs')) await main(process.argv[2]);
