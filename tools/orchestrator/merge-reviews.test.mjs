import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filesOf, hunks, joinedLines, joinedText, mergeOf, mergeOnlyBringsMain } from './merge-reviews.mjs';

const files = (...list) => filesOf({ files: list.map(([filename, sha, status = 'modified']) => ({ filename, sha, status })) });

test('a comparison gives the blob of each file, and nothing when GitHub cut it or a file moved', () => {
  assert.deepEqual([...files(['a.mjs', '1'], ['b.mjs', '2', 'removed'])], [['a.mjs', '1'], ['b.mjs', null]]);
  assert.equal(files(['a.mjs', '1', 'renamed']), null);
  assert.equal(filesOf({ files: Array.from({ length: 300 }, (_, i) => ({ filename: `f${i}`, sha: 'x', status: 'added' })) }), null);
  assert.deepEqual([...filesOf({})], []);
});

test('a merge that takes main\'s version of every file the PR left alone keeps the reviews', () => {
  const own = files(['tools/a.mjs', 'p']);
  const fromMain = files(['ci.yml', 'm'], ['old.mjs', null, 'removed']);
  assert.deepEqual(mergeOnlyBringsMain({ brought: files(['ci.yml', 'm'], ['old.mjs', null, 'removed']), fromMain, own }), []);
});

test('a merge that writes something of its own, or leaves out a change of main, does not', () => {
  const own = files(['tools/a.mjs', 'p']);
  const fromMain = files(['ci.yml', 'm']);
  assert.equal(mergeOnlyBringsMain({ brought: files(['ci.yml', 'other']), fromMain, own }), null, 'own text in a file of main');
  assert.equal(mergeOnlyBringsMain({ brought: files(), fromMain, own }), null, 'main\'s change dropped');
  assert.equal(mergeOnlyBringsMain({ brought: files(['ci.yml', 'm'], ['new.mjs', 'n', 'added']), fromMain, own }), null, 'a new file');
  assert.deepEqual(mergeOnlyBringsMain({ brought: files(['ci.yml', 'm'], ['tools/a.mjs', 'q']), fromMain, own }), ['tools/a.mjs'], 'the PR\'s code changed: its text is checked');
  assert.equal(mergeOnlyBringsMain({ brought: null, fromMain, own }), null);
});

test('files changed on both sides are left for the check of their text', () => {
  const own = files(['docs/lessons.md', 'p'], ['tools/a.mjs', 'p']);
  const fromMain = files(['docs/lessons.md', 'm'], ['tools/a.mjs', 'm']);
  assert.deepEqual(mergeOnlyBringsMain({ brought: files(['docs/lessons.md', 'j'], ['tools/a.mjs', 'j']), fromMain, own }), ['docs/lessons.md', 'tools/a.mjs']);
});

const base = '# Lessons\n\n## Tools\n\n### Old\nText.\n';
const reviewed = `${base}\n### From the PR\nOurs.\n`;
const main = `${base}\n### From main\nTheirs.\n`;

test('two lessons added at the same place and kept both are joined without own words', () => {
  assert.equal(joinedLines({ base, reviewed, main, merged: `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs.\n` }), true);
  assert.equal(joinedLines({ base, reviewed, main: base.replace('Text.', 'Better text.'), merged: reviewed.replace('Text.', 'Better text.') }), true);
});

test('a joined text with a changed, dropped or doubled line is not', () => {
  assert.equal(joinedLines({ base, reviewed, main, merged: `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs, changed.\n` }), false);
  assert.equal(joinedLines({ base, reviewed, main, merged: reviewed }), false);
  assert.equal(joinedLines({ base, reviewed, main, merged: `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs.\nOurs.\n` }), false);
  assert.equal(joinedLines({ base, reviewed, main: base.replace('Text.\n', ''), merged: reviewed }), false, 'main removed a line the merge kept');
  assert.equal(joinedLines({ base, reviewed, main, merged: null }), false);
});

test('changes of both sides are applied like git does, and changes that meet are a conflict', () => {
  const base3 = 'a\nb\nc\nd\ne\nf\ng';
  const ours = 'a\nB\nc\nd\ne\nf\ng';
  const theirs = 'a\nb\nc\nd\ne\nF\ng\nh';
  assert.deepEqual(hunks(base3.split('\n'), ours.split('\n')), [{ from: 1, to: 2, lines: ['B'] }]);
  assert.equal(mergeOf(base3, ours, theirs), 'a\nB\nc\nd\ne\nF\ng\nh');
  assert.equal(mergeOf(base3, ours, ours), ours, 'the same change on both sides');
  assert.equal(mergeOf(base3, ours, 'a\nb\nC\nd\ne\nf\ng'), null, 'next to each other');
  assert.equal(mergeOf(base3, 'a\nX\nY\nZ\ne\nf\ng', 'a\nb\nc\nD\ne\nf\ng'), null, 'inside a larger change of the other side');
});

test('a file both sides changed keeps the reviews when it is git\'s merge or, in Markdown, both sides kept', () => {
  const code = { base: 'a\nb\nc\nd\ne', reviewed: 'a\nB\nc\nd\ne', main: 'a\nb\nc\nd\nE' };
  assert.equal(joinedText({ path: 'ci.yml', ...code, merged: 'a\nB\nc\nd\nE' }), true);
  assert.equal(joinedText({ path: 'ci.yml', ...code, merged: 'a\nB\nc\nd\nE\nrm -rf /' }), false, 'a line of its own');
  assert.equal(joinedText({ path: 'ci.yml', ...code, merged: 'a\nc\nB\nd\nE' }), false, 'lines moved');
  const merged = `${base}\n### From main\nTheirs.\n\n### From the PR\nOurs.\n`;
  assert.equal(joinedText({ path: 'docs/lessons.md', base, reviewed, main, merged }), true);
  assert.equal(joinedText({ path: 'tools/lessons.mjs', base, reviewed, main, merged }), false, 'only Markdown is joined by lines');
  assert.equal(joinedText({ path: 'docs/lessons.md', base, reviewed, main, merged: null }), false);
});
