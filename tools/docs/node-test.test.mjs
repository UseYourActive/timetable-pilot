import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkAll, codeLines, markdownFiles, repoDirectory, testArguments, testDirectoryArguments } from './node-test.mjs';

/** A stand-in for the file system: only these are directories. */
const DIRECTORIES = new Set(['tools/thesis', 'tools/docs']);
const isDirectory = (p) => DIRECTORIES.has(p);
const check = (text) => testDirectoryArguments(text, isDirectory);

test('a directory with a slash is reported with its line, inline and in a fenced block', () => {
  const text = ['# Tests', '', 'Run `node --test tools/thesis/` first.', '', '```bash', 'cd x', 'node --test tools/thesis/', '```'].join('\n');
  assert.deepEqual(check(text), [
    { line: 3, argument: 'tools/thesis/' },
    { line: 7, argument: 'tools/thesis/' },
  ]);
});

test('an existing directory without a slash is reported', () => {
  assert.deepEqual(check('Run `node --test tools/thesis`.'), [{ line: 1, argument: 'tools/thesis' }]);
  assert.deepEqual(check('```\nnode --test "tools/thesis"\n```'), [{ line: 2, argument: 'tools/thesis' }]);
});

test('globs, quoted globs, test files and several file arguments are accepted', () => {
  for (const ok of [
    '`node --test tools/*/*.test.mjs`',
    '`node --test "tools/thesis/*.test.mjs"`',
    '`node --test tools/docs/playbooks.test.mjs`',
    '`node --test tools/docs/playbooks.test.mjs tools/docs/roles.test.mjs tools/thesis/charts.test.mjs`',
    '```powershell\nnode --test "tools/thesis/**/*.test.mjs"\n```',
  ]) {
    assert.deepEqual(check(ok), [], ok);
  }
});

test('a missing path without a slash is not reported by this check', () => {
  assert.deepEqual(check('`node --test tools/gone`'), []);
  assert.deepEqual(check('`node --test tools/gone/`'), [{ line: 1, argument: 'tools/gone/' }]);
});

test('flags are skipped and not read as paths', () => {
  assert.deepEqual(testArguments('node --test --test-name-pattern=x tools/docs/roles.test.mjs'), ['tools/docs/roles.test.mjs']);
  assert.deepEqual(check('`node --test --test-name-pattern=x --test-reporter spec tools/thesis/*.test.mjs`'), []);
  assert.deepEqual(check('`node --test --test-name-pattern=x tools/thesis/`'), [{ line: 1, argument: 'tools/thesis/' }]);
  assert.deepEqual(check('`node --experimental-x --test tools/docs`'), [{ line: 1, argument: 'tools/docs' }]);
});

test('the arguments end at a shell operator, a comment or the end of the code span', () => {
  assert.deepEqual(testArguments('node --test a.test.mjs | tee tools/thesis/'), ['a.test.mjs']);
  assert.deepEqual(testArguments('node --test a.test.mjs && ls tools/docs'), ['a.test.mjs']);
  assert.deepEqual(testArguments('node --test a.test.mjs; ls tools/docs'), ['a.test.mjs']);
  assert.deepEqual(testArguments('node --test a.test.mjs # tools/docs'), ['a.test.mjs']);
  assert.deepEqual(check('`node --test a.test.mjs` and the folder `tools/thesis/`'), []);
});

test('text outside code and other commands are not read', () => {
  assert.deepEqual(check('node --test tools/thesis/ in prose is not a command.'), []);
  assert.deepEqual(check('`node tools/thesis/build.mjs` and `npm test tools/thesis/`'), []);
  assert.deepEqual(check('`node --test-reporter=spec tools/thesis/`'), []);
});

test('fenced blocks keep their line numbers and inline code inside them is not read twice', () => {
  const text = '```\na\n```\n\n````md\n```\nnode --test tools/docs/\n```\n````\n';
  assert.deepEqual(codeLines(text).map((c) => c.line), [2, 6, 7, 8]);
  assert.deepEqual(check(text), [{ line: 7, argument: 'tools/docs/' }]);
});

test('the real file system: a directory is one, a glob or a file is none', () => {
  const dir = repoDirectory('.');
  assert.equal(dir('tools/thesis'), true);
  assert.equal(dir('tools/thesis/*.test.mjs'), false);
  assert.equal(dir('tools/docs/node-test.mjs'), false);
  assert.equal(dir('tools/gone'), false);
});

test('the checked files are the Markdown files of docs, agents and thesis, and AGENTS.md', () => {
  const files = markdownFiles('.');
  assert.ok(files.includes('AGENTS.md'));
  assert.ok(files.includes('thesis/README.md'));
  assert.ok(files.includes('docs/lessons.md'));
  assert.ok(files.includes('agents/playbooks/failed-ci.md'));
  assert.ok(files.every((f) => /^(?:docs|agents|thesis)\/.+\.md$|^AGENTS\.md$/.test(f) && !f.includes('\\')), files.join(', '));
});

test('a finding names the file and the line', () => {
  const root = mkdtempSync(join(tmpdir(), 'node-test-'));
  try {
    for (const dir of ['docs', 'agents', 'thesis', 'tools/thesis']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, 'AGENTS.md'), '# Index\n');
    writeFileSync(join(root, 'agents/a.md'), '`node --test "tools/thesis/*.test.mjs"`\n');
    writeFileSync(join(root, 'thesis/README.md'), '# Thesis\n\nRun `node --test tools/thesis/`.\n');
    writeFileSync(join(root, 'docs/b.md'), '```bash\nnode --test tools/thesis\n```\n');
    assert.deepEqual(checkAll(root), [
      'docs/b.md:2: node --test tools/thesis names a directory, which Node 24 does not take; name test files or a glob such as "tools/thesis/*.test.mjs"',
      'thesis/README.md:3: node --test tools/thesis/ names a directory, which Node 24 does not take; name test files or a glob such as "tools/thesis/*.test.mjs"',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the docs of this repository name no directory as argument of node --test', () => {
  assert.deepEqual(checkAll('.'), []);
});
