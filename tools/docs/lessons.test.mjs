import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { FILE, entries, problems, title } from './lessons.mjs';

const GOOD = `# Lessons learned

How to add one.

## Application

### A test asserted the order of a Set (2026-12-27, [#248](https://example.org/248))
It passed once and failed once.
**Rule:** compare without an order.

### The view froze
One.
Two.

Three.
Four.
**Rule:** try it with much data.
`;

test('the lessons of this repository have the right form', () => {
  const text = readFileSync(FILE, 'utf8');
  assert.equal(entries(text).length, text.match(/^### /gm).length);
  assert.ok(entries(text).length > 50);
  assert.deepEqual(problems(text), []);
});

test('a good text passes, with five lines of text and an empty one', () => {
  assert.deepEqual(entries(GOOD).map((e) => [e.group, e.line, e.body.length]), [['Application', 7, 2], ['Application', 11, 5]]);
  assert.deepEqual(problems(GOOD), []);
});

test('an entry without a line that starts with the rule fails', () => {
  for (const wrong of ['Rule: compare', 'So the **Rule:** compare']) {
    assert.deepEqual(problems(GOOD.replace('**Rule:** compare', wrong)), [
      'docs/lessons.md:7: "A test asserted the order of a Set (2026-12-27, [#248](https://example.org/248))" has no line that starts with **Rule:**',
    ]);
  }
});

test('an entry with more than five lines of text fails', () => {
  assert.deepEqual(problems(GOOD.replace('Four.', 'Four.\nFive.')), [
    'docs/lessons.md:11: "The view froze" has 6 lines of text, at most 5 allowed',
  ]);
});

test('two entries with the same heading fail, also in another group, with another date or code marks', () => {
  assert.equal(title('Order of a `Set` (#47, failed on [#170](https://example.org/170))'), 'order of a set');
  for (const heading of ['The view froze', 'The view `froze` (2026-12-28, #1)']) {
    assert.deepEqual(problems(`${GOOD}\n## Planning\n\n### ${heading}\nAgain.\n**Rule:** the same.\n`), [
      `docs/lessons.md:21: "${heading}" has the same heading as line 11; join the two`,
    ]);
  }
});
