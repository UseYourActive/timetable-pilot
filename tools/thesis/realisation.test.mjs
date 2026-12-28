import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cellWidth, columnWidths, letters, TABLE_WIDTH, tableWords } from './docx.mjs';
import { CHAPTER, load, render, requirementIds, table, validate } from './realisation.mjs';

test('every requirement of 3.1 has a row in the table of 4.5, also those not fulfilled', () => {
  const { requirements, realisation } = load();
  assert.deepEqual(validate(requirements, realisation), []);
  const text = readFileSync(CHAPTER, 'utf8');
  for (const { id } of requirementIds(requirements)) assert.match(text, new RegExp(`^\\| ${id} `, 'm'), id);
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

const root = join(import.meta.dirname, '..', '..');
const cells = (markdown) => markdown.split('\n').filter((line) => !line.startsWith('| ---')).map((line) => line.slice(2, -2).split(' | '));

test('the table fits the page: every column holds its longest word (#455)', () => {
  const { requirements, realisation } = load();
  const rows = cells(table(requirements, realisation));
  const longest = rows[0].map((_, c) => rows.flatMap((row) => tableWords(row[c])).reduce((a, b) => (letters(b) > letters(a) ? b : a)));
  const least = longest.map((word) => cellWidth(letters(word)));
  const sum = least.reduce((a, b) => a + b, 0);
  assert.ok(sum <= TABLE_WIDTH, `${sum} of ${TABLE_WIDTH} twips; longest words: ${longest.join(', ')}`);
  columnWidths(rows).forEach((width, c) => assert.ok(width >= least[c], `column ${c + 1} breaks ${longest[c]}`));
});

test('every operation and class named in the table exists (#455)', () => {
  const { requirements, realisation } = load();
  const operations = new Set([...readFileSync(join(root, 'timetable-api/src/main/openapi/openapi.yaml'), 'utf8').matchAll(/operationId: (\w+)/g)].map((m) => m[1]));
  const sources = ['timetable-app/src/main/java', 'frontend/src']
    .flatMap((dir) => readdirSync(join(root, dir), { recursive: true }).map((file) => join(root, dir, file)))
    .filter((file) => /\.(java|tsx?)$/.test(file) && !file.includes('.test.'))
    .map((file) => readFileSync(file, 'utf8')).join('\n');
  const names = [...table(requirements, realisation).matchAll(/`([A-Za-z]+)`/g)].map((m) => m[1]);
  assert.ok(names.includes('importDataset') && names.includes('MovePanel'));
  for (const name of names) {
    if (/^[a-z]/.test(name)) assert.ok(operations.has(name), `${name} is not an operationId of openapi.yaml`);
    else assert.match(sources, new RegExp(`\\b(class|record|interface|enum|function|const) ${name}\\b`), name);
  }
});
