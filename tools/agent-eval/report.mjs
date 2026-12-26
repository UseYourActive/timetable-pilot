// Pure helpers for the evaluation: which tasks a change needs, and the table of results before and after.
// How many of them run is decided in budget.mjs.

/** Builder roles share the builder tasks; every other role has tasks of its own. */
export const BUILDERS = ['backend-developer', 'frontend-developer', 'solver-engineer', 'test-writer', 'debugger'];
export const groupOf = (role) => (BUILDERS.includes(role) ? 'builder' : role);

/** Roles whose file changed, from `git diff --name-only` lines. Other files in agents/ need no test. */
export function changedRoles(files, allRoles) {
  const inAgents = files.filter((f) => f.startsWith('agents/'));
  const roles = inAgents.map((f) => f.match(/^agents\/roles\/([\w-]+)\.md$/)?.[1]);
  return [...new Set(roles)].filter((r) => allRoles.includes(r));
}

/** The tasks that judge the changed roles. */
export function tasksFor(tasks, roles) {
  const groups = new Set(roles.map(groupOf));
  return tasks.filter((t) => groups.has(groupOf(t.role)));
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Mean, lowest and highest score and the cost of the runs of one task. */
export function summarise(runs) {
  const scores = runs.map((r) => r.score).filter((s) => s !== null); // null: the model gave no answer
  return {
    runs: scores.length,
    mean: mean(scores),
    min: scores.length ? Math.min(...scores) : null,
    max: scores.length ? Math.max(...scores) : null,
    costUsd: runs.reduce((a, r) => a + (r.costUsd ?? 0), 0),
  };
}

const pct = (x) => (x === null ? '-' : `${Math.round(x * 100)}%`);
const spread = (s) => (s.runs ? `${pct(s.mean)} (${pct(s.min)}–${pct(s.max)})` : '-');
const usd = (x) => `$${x.toFixed(2)}`;

/** Tasks whose result fell by more than 10 points. */
export function worseTasks(before, after) {
  const pick = (runs, id) => summarise(runs.filter((r) => r.task === id)).mean;
  return [...new Set(after.map((r) => r.task))].filter((id) => pick(before, id) !== null && pick(after, id) !== null && pick(after, id) < pick(before, id) - 0.1);
}

/** Markdown: one row per task, the stored results of main against the new ones, with the spread. */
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
  const worse = worseTasks(before, after).length > 0;
  const missing = after.filter((r) => r.score === null).length;
  const compared = after.some((r) => r.score !== null && before.some((b) => b.task === r.task));
  const verdict = worse ? '**At least one task got worse.**' : compared ? 'No task got worse by more than 10 points.' : 'Nothing to compare with yet.';
  return [
    '<!-- agent-eval -->',
    '## Agent evaluation',
    '',
    `${verdict}${missing ? ` ${missing} run(s) without an answer of the model, for example at the limit of the plan; they are not counted.` : ''}`,
    '',
    '| Task | main before: mean (min–max) | now: mean (min–max) | Change |',
    '| --- | --- | --- | --- |',
    ...rows,
    `| **All** | ${spread(tb)} | ${spread(ta)} | ${tb.mean === null || ta.mean === null ? '-' : `${Math.round((ta.mean - tb.mean) * 100)}`} |`,
    '',
    `New runs: ${ta.runs}, compared with ${tb.runs} stored ones. Used: ${usd(ta.costUsd)} (limit ${usd(budgetUsd)}); on a subscription this is a share of the plan, not a payment.`,
    'Scores come from the hidden tests of the real PRs and from scripts (`tools/agent-eval/judge.mjs`), not from a model.',
  ].join('\n');
}
