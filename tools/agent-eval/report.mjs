// Pure helpers for the evaluation: which tasks a change needs, how many runs fit the budget, and the
// table of results before and after.

/** Builder roles share the builder tasks; every other role has tasks of its own. */
export const BUILDERS = ['backend-developer', 'frontend-developer', 'solver-engineer', 'test-writer', 'debugger'];
export const groupOf = (role) => (BUILDERS.includes(role) ? 'builder' : role);

/** Roles whose file changed, from `git diff --name-only` lines. A change to anything else in agents/ tests every role. */
export function changedRoles(files, allRoles) {
  const inAgents = files.filter((f) => f.startsWith('agents/'));
  const roles = inAgents.map((f) => f.match(/^agents\/roles\/([\w-]+)\.md$/)?.[1]);
  if (roles.some((r) => r === undefined)) return [...allRoles];
  return [...new Set(roles)].filter((r) => allRoles.includes(r));
}

/** The tasks that judge the changed roles. */
export function tasksFor(tasks, roles) {
  const groups = new Set(roles.map(groupOf));
  return tasks.filter((t) => groups.has(groupOf(t.role)));
}

/**
 * One comparison runs every task `repeat` times with the roles of main and of the branch. The plan keeps the
 * worst case under the budget: runs × the cap of one run. Repeats are reduced first, then tasks are dropped.
 */
export function planRuns({ tasks, repeat, budgetUsd, perRunUsd }) {
  const sides = 2;
  const affordable = Math.floor(budgetUsd / (perRunUsd * sides));
  let n = Math.max(1, Math.min(repeat, Math.floor(affordable / Math.max(tasks.length, 1))));
  let chosen = tasks.slice(0, Math.max(0, Math.min(tasks.length, Math.floor(affordable / n))));
  if (!chosen.length) n = 0;
  return { tasks: chosen, repeat: n, maxCostUsd: chosen.length * n * sides * perRunUsd, dropped: tasks.slice(chosen.length).map((t) => t.id) };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Mean, lowest and highest score and the cost of the runs of one task. */
export function summarise(runs) {
  const scores = runs.map((r) => r.score);
  return {
    runs: runs.length,
    mean: mean(scores),
    min: scores.length ? Math.min(...scores) : null,
    max: scores.length ? Math.max(...scores) : null,
    costUsd: runs.reduce((a, r) => a + (r.costUsd ?? 0), 0),
  };
}

const pct = (x) => (x === null ? '-' : `${Math.round(x * 100)}%`);
const spread = (s) => (s.runs ? `${pct(s.mean)} (${pct(s.min)}–${pct(s.max)})` : '-');
const usd = (x) => `$${x.toFixed(2)}`;

/** Markdown for the PR: one row per task, main against the branch, with the spread of the repeats. */
export function formatComparison({ before, after, budgetUsd }) {
  const ids = [...new Set([...before, ...after].map((r) => r.task))].sort();
  const pick = (runs, id) => summarise(runs.filter((r) => r.task === id));
  const rows = ids.map((id) => {
    const b = pick(before, id);
    const a = pick(after, id);
    const delta = b.mean === null || a.mean === null ? '' : a.mean - b.mean;
    const mark = delta === '' ? '' : delta < -0.1 ? ' ⚠ worse' : delta > 0.1 ? ' better' : '';
    return `| ${id} | ${spread(b)} | ${spread(a)} | ${delta === '' ? '-' : `${delta >= 0 ? '+' : ''}${Math.round(delta * 100)}`}${mark} |`;
  });
  const total = (runs) => summarise(runs);
  const tb = total(before);
  const ta = total(after);
  const worse = ids.some((id) => (pick(after, id).mean ?? 0) < (pick(before, id).mean ?? 0) - 0.1);
  return [
    '<!-- agent-eval -->',
    '## Agent evaluation',
    '',
    worse ? '**At least one task got worse.**' : 'No task got worse by more than 10 points.',
    '',
    '| Task | main: mean (min–max) | branch: mean (min–max) | Change |',
    '| --- | --- | --- | --- |',
    ...rows,
    `| **All** | ${spread(tb)} | ${spread(ta)} | ${tb.mean === null || ta.mean === null ? '-' : `${Math.round((ta.mean - tb.mean) * 100)}`} |`,
    '',
    `Runs: ${tb.runs} on main, ${ta.runs} on the branch. Cost: ${usd(tb.costUsd)} + ${usd(ta.costUsd)} = ${usd(tb.costUsd + ta.costUsd)} (limit ${usd(budgetUsd)}).`,
    'Scores come from the hidden tests of the real PRs and from scripts (`tools/agent-eval/judge.mjs`), not from a model.',
  ].join('\n');
}
