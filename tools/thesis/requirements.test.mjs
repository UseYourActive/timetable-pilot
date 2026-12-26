import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CATEGORIES, fill, parseLock, render, validate } from './requirements.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function sample() {
  const fi = (id, features) => ({
    id, title: 't', features, useCase: 'СУ-01', actor: 'Служител', preconditions: 'p', input: 'i',
    result: 'r', exceptions: 'e', criterion: 'c',
  });
  return {
    features: { F1: 'a', F2: 'b' },
    actors: { Служител: 'x' },
    useCases: { 'СУ-01': { title: 'u', actors: ['Служител'] } },
    functional: [fi('ФИ-01', ['F1']), fi('ФИ-02', ['F2'])],
    nonfunctional: CATEGORIES.map((category, i) => ({
      id: `НФИ-0${i + 1}`, category, title: 't', metric: 'm', target: 'v', environment: 'e', method: 'm', reason: 'r',
    })),
  };
}
const lockOf = (d) => [...d.functional, ...d.nonfunctional].map((r) => r.id);

test('valid data has no problems', () => {
  const d = sample();
  assert.deepEqual(validate(d, lockOf(d)), []);
});

test('a feature without requirement fails', () => {
  const d = sample();
  d.functional[1].features = ['F1'];
  assert.ok(validate(d, lockOf(d)).includes('F2: no functional requirement'));
});

test('a withdrawn requirement does not cover its feature', () => {
  const d = sample();
  d.functional[1] = { id: 'ФИ-02', withdrawn: 'merged into ФИ-01' };
  assert.deepEqual(validate(d, lockOf(d)), ['F2: no functional requirement']);
});

test('a number used twice fails', () => {
  const d = sample();
  d.functional[1].id = 'ФИ-01';
  assert.ok(validate(d, ['ФИ-01', ...lockOf(d).slice(2)]).includes('ФИ-01: number used twice'));
});

test('a missing field fails', () => {
  const d = sample();
  delete d.functional[0].criterion;
  d.nonfunctional[0].environment = ' ';
  const errors = validate(d, lockOf(d));
  assert.ok(errors.includes('ФИ-01: missing criterion'));
  assert.ok(errors.includes('НФИ-01: missing environment'));
});

test('a removed number fails, a withdrawn one passes', () => {
  const d = sample();
  const lock = lockOf(d);
  d.nonfunctional.pop();
  assert.ok(validate(d, lock).includes('НФИ-06: number was removed; keep it with "withdrawn"'));
  d.nonfunctional.push({ id: 'НФИ-06', withdrawn: 'reason' });
  assert.deepEqual(validate(d, lock), ['Поддръжка: no non-functional requirement']);
});

test('a new number must be added to the lock, and only once', () => {
  const d = sample();
  assert.ok(validate(d, lockOf(d).slice(1)).includes('ФИ-01: new number, append it to thesis/requirements.lock'));
  assert.ok(validate(d, [...lockOf(d), 'ФИ-01']).includes('ФИ-01: listed twice in the lock'));
});

test('wrong number format, unknown references and missing category fail', () => {
  const d = sample();
  d.functional[0].id = 'FR-1';
  d.functional[1].useCase = 'СУ-99';
  d.functional[1].actor = 'Студент';
  d.nonfunctional[5].category = 'Друго';
  const errors = validate(d, ['FR-1', ...lockOf(d).slice(1)]);
  assert.ok(errors.some((e) => e.startsWith('FR-1: number does not match')));
  assert.ok(errors.includes('ФИ-02: unknown use case СУ-99'));
  assert.ok(errors.includes('ФИ-02: unknown actor Студент'));
  assert.ok(errors.includes('НФИ-06: unknown category Друго'));
  assert.ok(errors.includes('Поддръжка: no non-functional requirement'));
});

test('tables are written between markers', () => {
  const d = sample();
  const { text, missing } = fill('a\n<!-- requirements:features -->\nold\n<!-- /requirements:features -->\nb', render(d));
  assert.match(text, /\| F2 \| b \| ФИ-02 \|/);
  assert.doesNotMatch(text, /old/);
  assert.ok(missing.includes('functional'));
});

test('a backslash in a cell is escaped too, so it cannot undo the escaped pipe and split the cell', () => {
  const d = sample();
  d.features.F2 = String.raw`a\|b`;
  const { text } = fill('<!-- requirements:features -->\n<!-- /requirements:features -->', render(d));
  assert.match(text, /\| F2 \| a\\\\\\\|b \| ФИ-02 \|/);
});

test('the thesis requirements pass the check and the chapter is up to date', () => {
  const data = JSON.parse(readFileSync(join(root, 'thesis/requirements.json'), 'utf8'));
  const lock = parseLock(readFileSync(join(root, 'thesis/requirements.lock'), 'utf8'));
  assert.deepEqual(validate(data, lock), []);
  for (let i = 1; i <= 15; i++) assert.ok(data.features[`F${i}`], `F${i} in the data`);
  execFileSync(process.execPath, [join(root, 'tools/thesis/requirements.mjs')], { stdio: 'pipe' });
});
