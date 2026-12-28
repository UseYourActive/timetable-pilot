import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { conflictsOf, fetchHeads, measure, meetsRule, pairsOf, summarize } from './conflicts.mjs';

const day = (d) => `2026-12-${String(d).padStart(2, '0')}T00:00:00Z`;
const pr = (number, from, to, files, head) => ({ number, createdAt: day(from), mergedAt: day(to), files, head });
const numbers = (pairs) => pairs.map((p) => [p.a.number, p.b.number]);

test('only PRs that were open at the same time are a pair', () => {
  const first = pr(1, 1, 5, ['a', 'b']);
  assert.deepEqual(numbers(pairsOf([first, pr(2, 4, 8, ['b'])])), [[1, 2]]);
  assert.deepEqual(numbers(pairsOf([pr(2, 4, 8, ['b']), first])), [[2, 1]], 'in any order');
  assert.deepEqual(numbers(pairsOf([first, pr(3, 6, 8, ['b'])])), [], 'opened after the other was merged');
  assert.deepEqual(numbers(pairsOf([pr(3, 6, 8, ['b']), first])), []);
  assert.deepEqual(numbers(pairsOf([first, pr(4, 5, 8, ['b'])])), [], 'opened when the other was merged');
  assert.deepEqual(pairsOf([first, pr(2, 4, 8, ['b', 'c'])])[0].common, ['b']);
});

test('the sums count pairs, and conflicts of waiting files on their own', () => {
  const pair = (common, conflicts = []) => ({ common, conflicts });
  const sums = summarize([
    pair([]), pair(['tools/a.mjs']), pair(['tools/a.mjs'], ['tools/a.mjs']), pair(['tools/a.mjs', 'docs/spec.md'], ['docs/spec.md']),
    pair(['tools/a.mjs']), pair(['docs/spec.md'], ['docs/spec.md']),
  ]);
  assert.deepEqual(sums, {
    pairs: 6, common: 5, conflicting: 3, waiting: 4, waitingConflicting: 1,
    files: [{ path: 'tools/a.mjs', pairs: 4, conflicts: 1, waits: true, rule: false }],
  }, 'docs/spec.md has only two pairs');
});

test('a test file meets the rule with 5 pairs and at most 30 % conflicts, code never does', () => {
  const file = (path, conflicts, pairs) => meetsRule({ path, conflicts, pairs });
  assert.equal(file('tools/a.test.mjs', 3, 10), true);
  assert.equal(file('tools/a.test.mjs', 4, 10), false);
  assert.equal(file('tools/a.test.mjs', 0, 4), false);
  assert.equal(file('app/src/test/java/ATest.java', 0, 5), true);
  assert.equal(file('frontend/src/A.test.tsx', 0, 5), true);
  assert.equal(file('tools/a.mjs', 0, 50), false);
  assert.equal(file('app/src/main/java/A.java', 0, 50), false);
});

/** A clone whose origin has the PRs 1 to 3: 1 and 2 change the same line of a.txt, 3 the last one. */
function repository(t) {
  const folder = mkdtempSync(join(tmpdir(), 'conflicts-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const origin = join(folder, 'origin');
  const clone = join(folder, 'clone');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const lines = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const commit = (changed) => {
    writeFileSync(join(origin, 'a.txt'), `${lines.map((l) => changed[l] ?? l).join('\n')}\n`);
    git(origin, 'add', '.');
    git(origin, 'commit', '-qm', 'change');
    return git(origin, 'rev-parse', 'HEAD');
  };
  git(folder, 'init', '-q', '-b', 'main', 'origin');
  const base = commit({});
  git(folder, 'clone', '-q', origin, clone);
  const heads = [{ 1: 'one' }, { 1: 'uno' }, { 9: 'nine' }].map((change, i) => {
    git(origin, 'checkout', '-q', '--detach', base);
    const head = commit(change);
    git(origin, 'update-ref', `refs/pull/${i + 1}/head`, head);
    return head;
  });
  return { clone, heads, git: (...args) => git(clone, ...args) };
}

test('a merge names the files that conflict, and a fault is not a conflict', async (t) => {
  const { clone, heads } = repository(t);
  await fetchHeads(heads.map((head, i) => ({ number: i + 1, head })), clone);
  assert.deepEqual(await conflictsOf(heads[0], heads[1], clone), ['a.txt']);
  assert.deepEqual(await conflictsOf(heads[0], heads[2], clone), []);
  await assert.rejects(conflictsOf(heads[0], 'f'.repeat(40), clone));
});

test('a PR that cannot be fetched is named, the others are measured, and the clone stays as it was', async (t) => {
  const { clone, heads, git } = repository(t);
  writeFileSync(join(clone, 'a.txt'), 'not committed\n');
  writeFileSync(join(clone, 'new.txt'), 'new\n');
  const state = () => [git('status', '--porcelain'), git('for-each-ref'), git('rev-parse', 'HEAD')];
  const before = state();
  const prs = [...heads, 'e'.repeat(40)].map((head, i) => pr(i + 1, 1, 5, ['a.txt'], head));
  const output = await measure(prs, clone);
  assert.match(output, /Measured PRs: 3; left out, because their last commit cannot be fetched: #4\n/);
  assert.match(output, /\| all \| 3 \| \|\n\| with a common file \| 3 \| 1 \|\n.* \| 3 \| 1 \(in such a file\) \|/);
  assert.deepEqual(state(), before);
  assert.match(before[0], /M a\.txt\n\?\? new\.txt/, 'the state is not empty');
});
