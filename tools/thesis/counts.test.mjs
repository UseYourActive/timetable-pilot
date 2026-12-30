// Numbers in the text of the thesis that a change of the code makes false: the paths and operations of the
// contract (3.2, 4.2), the classes that depend on Timefold (3.4.5) and the planning rules (3.4.1, slides). Correct the number and read the sentence around it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const APP = 'timetable-app/src/main/java/bg/tuvarna/timetable';
const WORDS = ['нула', 'един', 'два', 'три', 'четири', 'пет', 'шест', 'седем', 'осем', 'девет', 'десет', 'единадесет', 'дванадесет'];

const matches = (text, pattern) => [...text.matchAll(pattern)].length;
const importsTimefold = (java) => /^import (?:static )?ai\.timefold\./m.test(java);
/** A number in digits or as a word up to twelve; NaN when the sentence is not found or its number is not read. */
const numberOf = (told) => (WORDS.includes(told) ? WORDS.indexOf(told) : Number(told));

/** How many Java files below the folders import Timefold. */
const timefoldFiles = (...dirs) => dirs.flatMap((dir) => readdirSync(join(root, APP, dir), { recursive: true })
  .filter((file) => file.endsWith('.java') && importsTimefold(read(`${APP}/${dir}/${file}`)))).length;

/** Each number is found by the words around it; when the text says it in another way, correct the pattern too. */
function compare(told) {
  const wrong = told.map(([file, pattern, expected]) => ({ file, pattern, expected, found: numberOf(pattern.exec(read(file))?.[1]) }))
    .filter(({ expected, found }) => found !== expected)
    .map(({ file, pattern, expected, found }) => `${file}: ${pattern} says ${found}, the code has ${expected}`);
  assert.deepEqual(wrong, []);
}

test('3.2 and 4.2 give the numbers of paths and operations of the contract', () => {
  const contract = read('timetable-api/src/main/openapi/openapi.yaml');
  const operations = matches(contract, /^ +operationId:/gm);
  compare([
    ['thesis/chapters/3.2-architecture.md', /`openapi\.yaml` \((\d+) пътя/u, matches(contract, /^ {2}\//gm)],
    ['thesis/chapters/3.2-architecture.md', /пътя с (\d+) операции/u, operations],
    ['thesis/chapters/4.2-modules.md', /всички (\d+) операции/u, operations],
  ]);
});

test('3.4.5 gives the numbers of files that depend on Timefold', () => {
  const section = 'thesis/chapters/3.4.5-package-diagram.md';
  compare([
    [section, /(\d+) файла в `planning\.control`/u, timefoldFiles('planning/control')],
    [section, /и (\d+) в `exams\.control`/u, timefoldFiles('exams/control')],
    [section, /(\S+) класа в слоевете `entity`/u, timefoldFiles('planning/entity', 'exams/entity')],
  ]);
});

test('3.4.1 and the slides give the numbers of rules for classes and for exams', () => {
  const services = read('timetable-app/src/main/resources/META-INF/services/bg.tuvarna.timetable.planning.control.PlanningConstraint');
  const weekly = matches(services, /^bg\.tuvarna\.timetable\.planning\./gm);
  const exams = matches(services, /^bg\.tuvarna\.timetable\.exams\./gm);
  compare([
    ['thesis/chapters/3.4.1-class-diagram.md', /(\d+) класа за седмичния разпис/u, weekly],
    ['thesis/chapters/3.4.1-class-diagram.md', /и (\d+) за изпитите в `exams/u, exams],
    ['thesis/presentation/slides.md', /\*\*(\d+)\*\* правила за занятия/u, weekly],
    ['thesis/presentation/slides.md', /\*\*(\d+)\*\* за изпити/u, exams],
  ]);
});

test('a number is read in digits and as a word, a static import counts, a comment does not', () => {
  assert.deepEqual(['36', 'осем', undefined, 'много'].map(numberOf), [36, 8, NaN, NaN]);
  assert.deepEqual(['import ai.timefold.solver.X;', 'package a;\nimport static ai.timefold.solver.X.y;', '// import ai.timefold.solver.X;'].map(importsTimefold), [true, true, false]);
});
