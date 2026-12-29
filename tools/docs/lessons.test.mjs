import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { INTRO, introProblems, list, page, parse, problems, readLessons, title } from './lessons.mjs';

const SCRIPT = fileURLToPath(new URL('./lessons.mjs', import.meta.url));
const PATH = 'docs/lessons/application/248-order-of-a-set.md';
const GOOD = `---
date: 2026-12-27
---
# A test asserted the order of a Set (2026-12-27, [#248](https://example.org/248))

It passed once and failed once.
**Rule:** compare without an order.
`;
const lesson = (path, date, heading, text = 'It broke.\n**Rule:** look first.') => parse(`docs/lessons/${path}.md`, `---\ndate: ${date}\n---\n# ${heading}\n\n${text}\n`);

function inFolder(files, run) {
  const root = mkdtempSync(join(tmpdir(), 'lessons-'));
  try {
    write(root, files);
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

test('the lessons of this repository have the right form', () => {
  const lessons = readLessons();
  assert.ok(lessons.length > 50);
  assert.deepEqual(problems(lessons), []);
  assert.deepEqual(introProblems(readFileSync(INTRO, 'utf8')), []);
});

test('the command prints every lesson of this repository once, with its file', () => {
  const lines = execFileSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).split('\n').filter((l) => l.startsWith('- '));
  assert.deepEqual(lines.map((l) => l.split(': ').at(-1)).sort(), readLessons().map((l) => l.path).sort());
});

test('a good lesson passes, also with Windows line ends', () => {
  for (const text of [GOOD, GOOD.replaceAll('\n', '\r\n')]) {
    const parsed = parse(PATH, text);
    assert.deepEqual([parsed.group, parsed.date, parsed.lines.length], ['application', '2026-12-27', 2]);
    assert.deepEqual(problems([parsed]), []);
  }
});

test('a lesson without a heading, a date or a line that starts with the rule fails and is named', () => {
  const wrong = [
    [GOOD.replace(/^# .*\n/m, ''), 'has no heading'],
    [GOOD.replace(/^# .*$/m, '#'), 'has no heading'],
    [GOOD.replace(/^---[\s\S]*?---\n/, ''), 'has no date'],
    [GOOD.replace('date: 2026-12-27', 'date: yesterday'), 'has no date'],
    [GOOD.replace('date: 2026-12-27', 'date: 2026-02-30'), 'has no date'],
    [GOOD.replace('**Rule:** compare', 'Rule: compare'), 'has no line that starts with **Rule:**'],
    [GOOD.replace('**Rule:** compare', 'So the **Rule:** compare'), 'has no line that starts with **Rule:**'],
  ];
  for (const [text, message] of wrong) {
    const found = inFolder({ [PATH]: text }, (root) => problems(readLessons(root)));
    assert.equal(found.length, 1, text);
    assert.ok(found[0].startsWith(`${PATH} ${message}`), found[0]);
  }
});

test('a lesson has at most five lines of text, empty ones not counted, and one heading', () => {
  const five = GOOD.replace('It passed', 'One.\n\nTwo.\nThree.\nIt passed');
  assert.deepEqual(problems([parse(PATH, five)]), []);
  assert.deepEqual(problems([parse(PATH, five.replace('Two.', 'Two.\nMore.'))]), [`${PATH} has 6 lines of text, at most 5 allowed`]);
  assert.match(problems([parse(PATH, GOOD.replace('It passed', '### Another\nIt passed'))]).join(), /second heading/);
});

test('two lessons with the same heading fail, also in another group, with another date or code marks', () => {
  assert.equal(title('Order of a `Set` (#47, failed on [#170](https://example.org/170))'), 'order of a set');
  assert.deepEqual(problems([lesson('planning/2-b', '2026-12-28', 'The view `froze` (2026-12-28, #1)'), lesson('application/1-a', '2026-12-27', 'The view froze')]), [
    'docs/lessons/planning/2-b.md has the same heading as docs/lessons/application/1-a.md; join the two',
  ]);
});

test('a file outside the groups or with another kind of name fails, and so does a lesson in the introduction', () => {
  for (const path of ['docs/lessons/1-a.md', 'docs/lessons/other/1-a.md', 'docs/lessons/ci/deep/1-a.md', 'docs/lessons/ci/1.md', 'docs/lessons/ci/A b.md', 'docs/lessons/ci/1-a.txt']) {
    const found = inFolder({ [path]: GOOD }, (root) => problems(readLessons(root)));
    assert.equal(found.length, 1, path);
    assert.ok(found[0].startsWith(`${path} is not docs/lessons/<group>/`), found[0]);
  }
  assert.equal(introProblems('# Lessons learned\n\n### The old way\nText.\n').length, 1);
});

const SOME = [
  lesson('planning/3-c', '2026-12-28', 'Third'),
  lesson('ci/9-old', '2026-12-26', 'Old'),
  lesson('ci/no-number', '2026-12-28', 'Without a number'),
  lesson('ci/20-b', '2026-12-28', 'Later `x` ([#20](https://example.org/20))'),
  lesson('ci/100-a', '2026-12-28', 'Latest'),
];

test('the list is ordered by group, then newest first by date and number, and shows links as text', () => {
  assert.equal(list(SOME), `## CI and outside services
- Latest: docs/lessons/ci/100-a.md
- Later \`x\` (#20): docs/lessons/ci/20-b.md
- Without a number: docs/lessons/ci/no-number.md
- Old: docs/lessons/ci/9-old.md

## Planning
- Third: docs/lessons/planning/3-c.md`);
});

test('the page has every lesson in the same order with its text, and relative links still work', () => {
  const text = page([...SOME, lesson('thesis/5-e', '2026-12-28', 'Links', 'See [a](../../spec.md#x), [b](https://example.org) and `[c](../d.md)`.\n**Rule:** none.')]);
  assert.deepEqual(text.match(/^##+ .*$/gm), ['## CI and outside services', '### Latest', '### Later `x` ([#20](https://example.org/20))', '### Without a number', '### Old', '## Planning', '### Third', '## Thesis', '### Links']);
  assert.equal(text.match(/^\*\*Rule:\*\*/gm).length, 6);
  assert.ok(text.includes('See [a](spec.md#x), [b](https://example.org) and `[c](../d.md)`.'));
  assert.ok(!text.includes('date:'));
});

test('two branches that each add a lesson to the same group merge without a conflict (#621)', () => {
  inFolder({ [PATH]: GOOD, [INTRO]: readFileSync(INTRO, 'utf8') }, (root) => {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-q', '-m', 'start');
    for (const [branch, heading] of [['one', 'First of two'], ['two', 'Second of two']]) {
      git('switch', '-q', '-c', branch, 'main');
      write(root, { [`docs/lessons/application/${branch === 'one' ? 700 : 701}-${branch}.md`]: GOOD.replace(/^# .*$/m, `# ${heading}`) });
      git('add', '.');
      git('commit', '-q', '-m', branch);
    }
    git('switch', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'merge one', 'one');
    git('merge', '-q', '--no-ff', '-m', 'merge two', 'two');
    assert.equal(git('status', '--porcelain'), '');
    const lessons = readLessons(root);
    assert.deepEqual(lessons.map((l) => l.heading).sort(), ['A test asserted the order of a Set (2026-12-27, [#248](https://example.org/248))', 'First of two', 'Second of two']);
    assert.deepEqual(problems(lessons), []);
  });
});
