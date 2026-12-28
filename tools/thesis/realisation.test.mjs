import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHAPTER, load, render, requirementIds, table, validate } from './realisation.mjs';

test('every requirement of 3.1 has a row in the table of 4.5, also those not fulfilled', () => {
  const { requirements, realisation } = load();
  assert.deepEqual(validate(requirements, realisation), []);
  const text = readFileSync(CHAPTER, 'utf8');
  for (const { id } of requirementIds(requirements)) assert.match(text, new RegExp(`^\\| ${id} \\|`, 'm'), id);
});

test('the table in the chapter is the generated one', () => {
  const { requirements, realisation } = load();
  const text = readFileSync(CHAPTER, 'utf8');
  assert.equal(render(text, table(requirements, realisation)), text);
});

test('a missing row and an unknown row are reported', () => {
  const requirements = { functional: [{ id: 'ФИ-01', title: 'a' }], nonfunctional: [] };
  assert.deepEqual(validate(requirements, { 'ФИ-99': ['m', 'h', 's'] }), [
    'ФИ-01: no row in thesis/data/4.5-realisation.json',
    'ФИ-99: not a requirement of thesis/requirements.json',
  ]);
});
