import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedRoles, formatComparison, planRuns, summarise, tasksFor } from './report.mjs';

const roles = ['backend-developer', 'code-reviewer', 'ticket-writer', 'innovator'];
const tasks = [
  { id: 'b1', role: 'backend-developer' }, { id: 'b2', role: 'test-writer' },
  { id: 'r1', role: 'code-reviewer' }, { id: 't1', role: 'ticket-writer' },
];

test('only the changed roles are tested; a change elsewhere in agents/ tests every role', () => {
  assert.deepEqual(changedRoles(['agents/roles/code-reviewer.md', 'docs/x.md'], roles), ['code-reviewer']);
  assert.deepEqual(changedRoles(['docs/x.md'], roles), []);
  assert.deepEqual(changedRoles(['agents/mcp/build.json'], roles), roles);
  assert.deepEqual(changedRoles(['agents/roles/gone.md'], roles), []);
});

test('a builder role is judged by all builder tasks', () => {
  assert.deepEqual(tasksFor(tasks, ['backend-developer']).map((t) => t.id), ['b1', 'b2']);
  assert.deepEqual(tasksFor(tasks, ['code-reviewer', 'ticket-writer']).map((t) => t.id), ['r1', 't1']);
  assert.deepEqual(tasksFor(tasks, ['innovator']), []);
});

test('the worst case of a comparison stays under the budget', () => {
  const all = planRuns({ tasks, repeat: 3, budgetUsd: 100, perRunUsd: 2 });
  assert.deepEqual([all.tasks.length, all.repeat, all.maxCostUsd], [4, 3, 48]);
  const fewer = planRuns({ tasks, repeat: 3, budgetUsd: 20, perRunUsd: 2 }); // 5 runs per side
  assert.deepEqual([fewer.tasks.length, fewer.repeat], [4, 1]);
  assert.ok(fewer.maxCostUsd <= 20);
  const cut = planRuns({ tasks, repeat: 3, budgetUsd: 12, perRunUsd: 2 }); // 3 runs per side
  assert.deepEqual([cut.tasks.length, cut.repeat, cut.dropped], [3, 1, ['t1']]);
  const none = planRuns({ tasks, repeat: 3, budgetUsd: 1, perRunUsd: 2 });
  assert.deepEqual([none.tasks.length, none.repeat, none.maxCostUsd], [0, 0, 0]);
});

test('the spread of repeated runs is reported', () => {
  assert.deepEqual(summarise([{ score: 1, costUsd: 0.5 }, { score: 0.5, costUsd: 0.25 }, { score: 0 }]),
    { runs: 3, mean: 0.5, min: 0, max: 1, costUsd: 0.75 });
  assert.deepEqual(summarise([]), { runs: 0, mean: null, min: null, max: null, costUsd: 0 });
});

test('a role made worse shows a lower result, with the cost and its limit', () => {
  const before = [{ task: 'r1', score: 1, costUsd: 1 }, { task: 'r1', score: 1, costUsd: 1 }, { task: 't1', score: 0.8, costUsd: 1 }];
  const after = [{ task: 'r1', score: 0, costUsd: 1 }, { task: 'r1', score: 0.5, costUsd: 1 }, { task: 't1', score: 0.8, costUsd: 1 }];
  const text = formatComparison({ before, after, budgetUsd: 10 });
  assert.match(text, /\*\*At least one task got worse\.\*\*/);
  assert.match(text, /\| r1 \| 100% \(100%–100%\) \| 25% \(0%–50%\) \| -75 ⚠ worse \|/);
  assert.match(text, /\| t1 \| 80% \(80%–80%\) \| 80% \(80%–80%\) \| \+0 \|/);
  assert.match(text, /Cost: \$3\.00 \+ \$3\.00 = \$6\.00 \(limit \$10\.00\)/);
  assert.match(formatComparison({ before, after: before, budgetUsd: 10 }), /No task got worse/);
});
