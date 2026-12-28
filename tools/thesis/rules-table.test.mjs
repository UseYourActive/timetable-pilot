// The weekly rules as the thesis tells them equal the code (#587): the table of 3.4.1 against Rule.java,
// the numbers of rule classes in 3.3, 3.4.1, 4.3 and the class diagram against META-INF/services.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const PLANNING = 'timetable-app/src/main/java/bg/tuvarna/timetable/planning';
const SERVICES = 'timetable-app/src/main/resources/META-INF/services/bg.tuvarna.timetable.planning.control.PlanningConstraint';

/** The constants of Rule.java: name, id, number of the spec and default level. */
const rulesOf = (java) =>
  [...java.matchAll(/^ {2}([A-Z_]+)\(\s*"([^"]+)",\s*"(R\d+)",\s*"[^"]*",\s*Level\.(\w+)\)[,;]/gm)]
    .map(([, name, id, number, level]) => ({ name, id, number, level }));

/** The rows of the table with the given label as lists of cells without backticks, without the header. */
function rowsOf(markdown, label) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.startsWith('Table:') && line.includes(`{#${label}}`));
  assert.notEqual(start, -1, `no table ${label}`);
  const first = lines.findIndex((line, i) => i > start && line.startsWith('|'));
  const end = lines.findIndex((line, i) => i > first && !line.startsWith('|'));
  return lines.slice(first + 2, end).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim().replaceAll('`', '')));
}

/** The class of every rule constant, from the classes that return its id. */
function classesByRule() {
  const dir = `${PLANNING}/control/constraints`;
  return new Map(readdirSync(join(root, dir)).flatMap((file) => {
    const name = /return Rule\.([A-Z_]+)\.id\(\);/.exec(read(`${dir}/${file}`))?.[1];
    return name ? [[name, file.replace('.java', '')]] : [];
  }));
}

test('the rules table of 3.4.1 has the class, id, number and level of every rule of Rule.java', () => {
  const java = read(`${PLANNING}/entity/Rule.java`);
  const rules = rulesOf(java);
  assert.equal(rules.length, [...java.matchAll(/^ {2}[A-Z_]+\(/gm)].length, 'a constant of Rule.java was not read');
  const classes = classesByRule();
  const expected = rules.map(({ name, id, number, level }) => [classes.get(name), id, number, level].join(' | '));
  const rows = rowsOf(read('thesis/chapters/3.4.1-class-diagram.md'), 'tbl:weekly-rules').map((row) => row.join(' | '));
  assert.deepEqual(rows.toSorted(), expected.toSorted());
});

test('3.3, 3.4.1, 4.3 and the class diagram give the numbers of rule classes of META-INF/services', () => {
  const classes = read(SERVICES).split('\n').filter((line) => line.startsWith('bg.'));
  const weekly = classes.filter((name) => name.includes('.planning.control.constraints.')).length;
  const exams = classes.filter((name) => name.includes('.exams.control.constraints.')).length;
  assert.equal(weekly + exams, classes.length);
  const told = [
    ['thesis/chapters/3.3-design-decisions.md', /(\d+)-те правила на седмичния разпис/, weekly],
    ['thesis/chapters/3.3-design-decisions.md', /а (\d+)-те правила на изпитния график/, exams],
    ['thesis/chapters/3.3-design-decisions.md', /съдържа (\d+) реда/, classes.length],
    ['thesis/chapters/3.3-design-decisions.md', /реда: (\d+) правила на седмичния разпис/, weekly],
    ['thesis/chapters/3.3-design-decisions.md', /седмичния разпис и (\d+) на изпитния/, exams],
    ['thesis/chapters/3.4.1-class-diagram.md', /(\d+) класа за седмичния разпис/, weekly],
    ['thesis/chapters/3.4.1-class-diagram.md', /и (\d+) за изпитите/, exams],
    ['thesis/chapters/4.3-algorithms.md', /(\d+)-те седмични правила/, weekly],
    ['thesis/chapters/4.3-algorithms.md', /своите (\d+) правила/, exams],
    ['thesis/chapters/4.3-algorithms.md', /всички (\d+) правила/, weekly],
    ['thesis/diagrams/3.4-class-constraints.puml', /Общо (\d+) седмични/, weekly],
    ['thesis/diagrams/3.4-class-constraints.puml', /и (\d+) изпитни правила/, exams],
  ];
  for (const [file, pattern, expected] of told) assert.equal(Number(pattern.exec(read(file))?.[1]), expected, `${file}: ${pattern}`);
});

test('a rule with its arguments on one line or on several is read', () => {
  const java = '  A_B("a-b", "R1", "Текст (1), 2", Level.HARD),\n  C(\n      "c",\n      "R16",\n      "Текст",\n      Level.SOFT);\n';
  assert.deepEqual(rulesOf(java), [
    { name: 'A_B', id: 'a-b', number: 'R1', level: 'HARD' },
    { name: 'C', id: 'c', number: 'R16', level: 'SOFT' },
  ]);
});
