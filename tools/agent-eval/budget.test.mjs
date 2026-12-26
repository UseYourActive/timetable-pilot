import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { baseline, choose, PER_RUN_USD, spentThisWeek, WEEK_USD } from './budget.mjs';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const ago = (days) => new Date(NOW - days * 86_400_000).toISOString();
const tasks = [
  { id: 'b1', role: 'backend-developer' }, { id: 'b2', role: 'backend-developer' }, { id: 'r1', role: 'code-reviewer' },
  { id: 'r2', role: 'code-reviewer' }, { id: 't1', role: 'ticket-writer' },
];
const done = (mode, days, ids, costUsd = 1, score = 1) => ({ mode, at: ago(days), runs: ids.map((task) => ({ task, score, costUsd })) });
const pick = (mode, evals = []) => choose({ mode, tasks, evals, now: NOW });

test('the big test plays every task once, a small one a task of each kind', () => {
  assert.equal(pick('full').tasks.length, 5);
  assert.deepEqual(pick('small').tasks, ['b1', 'r1', 't1']);
});

test('small tests take turns: what was tested longest ago comes first', () => {
  assert.deepEqual(pick('small', [done('small', 8, ['b1', 'r1', 't1'])]).tasks, ['b2', 'r2', 't1']);
});

test('small tests and PRs stay under the limit of the week; the big test does not count', () => {
  assert.equal(spentThisWeek([done('full', 1, ['b1'], 9), done('change', 1, ['b1'], 2), done('small', 8, ['b1'], 5)], NOW), 2);
  const nearly = [done('change', 1, ['b1'], WEEK_USD - PER_RUN_USD)];
  assert.equal(pick('small', nearly).tasks.length, 1);
  const used = pick('change', [done('change', 1, ['b1'], WEEK_USD)]);
  assert.deepEqual([used.tasks, used.maxUsd], [[], 0]);
  assert.match(used.reason, /are used/);
  assert.match(choose({ mode: 'change', tasks: [], evals: [], now: NOW }).reason, /no example task/);
});

test('a change is compared with the newest results of main, never with other changes or runs without an answer', () => {
  const evals = [done('full', 9, ['b1'], 1, 0.1), done('small', 3, ['b1'], 1, 0.3), done('small', 2, ['b1'], 1, 0.4), done('small', 1, ['b1'], 1, 0.5),
    done('change', 0, ['b1'], 1, 0.9), done('small', 0, ['b1'], 0, null)];
  assert.deepEqual(baseline(evals).get('b1').map((r) => r.score), [0.5, 0.4, 0.3]);
});

test('a repeated weekly test plays the tasks that got worse, and compares them with the results before it', () => {
  const evals = [done('full', 5, ['b1', 'r2'], 1, 1), { ...done('small', 0, ['b1', 'r2'], 1, 0.2), run: '77', worse: ['r2'] }];
  assert.deepEqual(choose({ mode: 'small', tasks, evals, now: NOW, run: '77' }).tasks, ['r2']);
  assert.deepEqual(baseline(evals, '77').get('r2').map((r) => r.score), [1]);
  assert.equal(choose({ mode: 'small', tasks, evals, now: NOW, run: '78' }).tasks.length, 3);
});

test('no test runs without the consent of the owner', () => {
  assert.match(readFileSync('.github/workflows/agent-eval.yml', 'utf8'), /\n {4}if: vars\.AGENT_EVAL_ENABLED == 'true' && \(/);
});

test('a PR is tested once, not after every push', () => {
  assert.match(readFileSync('.github/workflows/agent-eval.yml', 'utf8'), /types: \[opened\]/);
});
