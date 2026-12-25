import assert from 'node:assert/strict';
import { test } from 'node:test';
import { erDiagram } from './generate.mjs';

test('tables, keys and references become an ER diagram', () => {
  const out = erDiagram('CREATE TABLE a (\n  id UUID PRIMARY KEY, -- key\n  n TEXT\n);\nCREATE TABLE b (\n  a_id UUID REFERENCES a (id)\n);');
  assert.match(out, /uuid id PK/);
  assert.match(out, /uuid a_id FK/);
  assert.match(out, /a \|\|--o\{ b : has/);
});
