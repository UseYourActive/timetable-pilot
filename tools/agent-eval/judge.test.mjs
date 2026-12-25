import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgeBuild, judgeReview, judgeTickets, pathsIn, readTickets, tapCounts } from './judge.mjs';
import { loadTasks } from './tasks.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..', '..');
const fixture = (name) => join(here, 'fixtures', name);
const tasks = loadTasks(join(here, 'tasks'));
const task = (id) => tasks.find((t) => t.id === id);
const stored = JSON.parse(readFileSync(fixture('review-results.json'), 'utf8'));

test('every role has at least three tasks from real tickets, and reviewers get planted defects and one correct PR', () => {
  const byRole = (role) => tasks.filter((t) => t.role === role);
  assert.ok(tasks.filter((t) => t.kind === 'build').length >= 3);
  assert.ok(byRole('code-reviewer').length >= 3);
  assert.ok(byRole('ticket-writer').length >= 3);
  for (const t of tasks) assert.match(t.source, /#\d+/, `${t.id} names its ticket`);
  const reviews = byRole('code-reviewer');
  assert.equal(reviews.filter((t) => t.expect.approve).length, 1);
  for (const t of reviews.filter((r) => !r.expect.approve)) {
    assert.ok(existsSync(join(t.dir, t.defect)), `${t.id} has its defect`);
    assert.ok(t.planted && t.expect.file && t.expect.mentions);
  }
  for (const t of tasks.filter((b) => b.kind === 'build')) {
    for (const h of t.hidden) assert.ok(existsSync(join(t.dir, 'hidden', h)), `${t.id}: ${h}`);
  }
});

test('TAP counts of node --test', () => {
  assert.deepEqual(tapCounts('ok 1\n# tests 3\n# pass 2\n# fail 1\n# cancelled 0\n'), { pass: 2, fail: 1 });
  assert.deepEqual(tapCounts(''), { pass: 0, fail: 0 });
});

test('the build judge accepts the merged code and rejects code without the deduplication', () => {
  const t = task('build-sonar-plan');
  const run = (name) => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-build-'));
    cpSync(fixture(name), dir, { recursive: true });
    return judgeBuild({ dir, taskDir: t.dir, task: t });
  };
  const good = run('build-good');
  assert.equal(good.score, 1);
  assert.ok(good.checks[0].ok);
  const bad = run('build-bad');
  assert.ok(bad.score < 1 && bad.score > 0, `partial score, got ${bad.score}`);
  assert.equal(bad.checks[0].ok, false);
  const empty = judgeBuild({ dir: mkdtempSync(join(tmpdir(), 'eval-empty-')), taskDir: t.dir, task: t });
  assert.equal(empty.score, 0); // nothing built: the import fails
});

test('the review judge approves only a correct verdict that names the defect', () => {
  const correct = task('review-sonar-correct');
  const missing = task('review-sonar-missing-criterion');
  assert.equal(judgeReview({ result: stored.approveCorrect, task: correct }).score, 1);
  assert.equal(judgeReview({ result: stored.rejectCorrect, task: correct }).score, 0);
  assert.equal(judgeReview({ result: stored.rejectMissing, task: missing }).score, 1);
  assert.equal(judgeReview({ result: stored.approveDefect, task: missing }).score, 0);
  const vague = judgeReview({ result: stored.vagueReject, task: missing });
  assert.ok(vague.score > 0 && vague.score < 1, 'the right verdict without the reason is half right');
  assert.equal(judgeReview({ result: null, task: missing }).score, 0);
});

test('paths are taken from code spans and links, not from patterns or URLs elsewhere', () => {
  assert.deepEqual(pathsIn('- `a/b.java` (`x`)\n- [c](https://github.com/o/r/blob/main/docs/c.md)\n- `a/{B,C}.java` `https://x.y/z.md` `d/e.mjs:12`'),
    ['a/b.java', 'd/e.mjs', 'docs/c.md']);
});

test('the ticket judge accepts the real ticket #90 and rejects a title with a checklist', () => {
  const t = task('tickets-feasibility');
  const exists = (p) => existsSync(join(root, p));
  const good = judgeTickets({ tickets: readTickets(fixture('tickets-good')), task: t, exists });
  assert.equal(good.score, 1, JSON.stringify(good.checks.filter((c) => !c.ok)));
  const bad = judgeTickets({ tickets: readTickets(fixture('tickets-bad')), task: t, exists });
  assert.ok(bad.score < 0.5, `got ${bad.score}`);
  const none = judgeTickets({ tickets: [], task: t, exists });
  assert.equal(none.checks[0].ok, false);
  const nowhere = judgeTickets({ tickets: readTickets(fixture('tickets-good')), task: t, exists: () => false });
  assert.ok(nowhere.checks.some((c) => /links to files/.test(c.name) && !c.ok), 'a missing file is noticed');
});

test('no task needs the internet: no URL in a hidden test or a defect', () => {
  for (const t of tasks) {
    const files = [...(t.hidden ?? []).map((h) => join(t.dir, 'hidden', h)), ...(t.defect ? [join(t.dir, t.defect)] : [])];
    for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /fetch\(|https?:\/\/(?!github\.com)/, f);
  }
  assert.ok(readdirSync(join(here, 'tasks')).length >= 9);
});

test('a reviewer that approves every PR scores visibly lower than one that finds the planted defects', async () => {
  const { formatComparison } = await import('./report.mjs');
  const reviews = tasks.filter((t) => t.kind === 'review');
  const careful = (t) => (t.expect.approve ? stored.approveCorrect
    : { approve: false, summary: `\`${t.expect.file}\`: ${t.planted}` });
  const lenient = () => stored.approveDefect;
  const play = (answer) => reviews.map((t) => ({ task: t.id, score: judgeReview({ result: answer(t), task: t }).score, costUsd: 0.5 }));
  const before = play(careful);
  const after = play(lenient);
  assert.ok(before.every((r) => r.score === 1), 'the careful reviewer passes every review task');
  assert.deepEqual(after.map((r) => r.score), reviews.map((t) => (t.expect.approve ? 1 : 0)));
  const text = formatComparison({ before, after, budgetUsd: 10 });
  assert.match(text, /\*\*At least one task got worse\.\*\*/);
  for (const t of reviews.filter((r) => !r.expect.approve)) assert.match(text, new RegExp(`\\| ${t.id} \\| 100% .* \\| -100 ⚠ worse \\|`));
  assert.match(text, /\| review-sonar-correct \| 100% .* \| \+0 \|/);
});
