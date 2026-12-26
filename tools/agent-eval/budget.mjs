// Decides which example tasks run and keeps their cost small. Results are stored on the data branch, so the roles of
// main are not played again for every comparison: a change is compared with the newest stored results.
import { groupOf } from './report.mjs';

const DAY = 86_400_000;
/** Dollars as the command line reports them. On a subscription nothing is paid, but the same share of the plan is used. */
export const PER_RUN_USD = 2;
/** All small tests and all PRs of seven days together. The big test is started by hand and does not count. */
export const WEEK_USD = 12;
export const MODES = {
  full: { tasks: Infinity, usd: 20 }, // every task once, by hand
  small: { tasks: 3, usd: 6 }, // every week: one task per kind of role
  change: { tasks: 3, usd: 6 }, // once per PR that changes roles
};

const finished = (runs) => runs.filter((r) => r.score !== null);

/** The runs with the roles of main per task, newest first, at most three; `run` is left out, so a repeat is not compared with itself. */
export function baseline(evals, run) {
  const result = new Map();
  for (const e of [...evals].filter((x) => x.mode !== 'change' && (!run || x.run !== run)).sort((a, b) => b.at.localeCompare(a.at))) {
    for (const r of finished(e.runs)) {
      const known = result.get(r.task) ?? [];
      if (known.length < 3) result.set(r.task, [...known, r]);
    }
  }
  return result;
}

export const spentThisWeek = (evals, now) => evals
  .filter((e) => e.mode !== 'full' && now - Date.parse(e.at) < 7 * DAY)
  .reduce((sum, e) => sum + e.runs.reduce((a, r) => a + (r.costUsd ?? 0), 0), 0);

/** One task of every kind in turn, so that a small choice covers builders, reviewers and the ticket writer. */
function mixed(tasks) {
  const groups = new Map();
  for (const t of tasks) groups.set(groupOf(t.role), [...(groups.get(groupOf(t.role)) ?? []), t]);
  const result = [];
  for (let i = 0; result.length < tasks.length; i++) for (const g of groups.values()) if (g[i]) result.push(g[i]);
  return result;
}

/**
 * @param {object} input mode, tasks (all, or those of the changed roles), evals (stored results), now (ms), run (id of
 *   the workflow run: when it is repeated because tasks got worse, exactly these are played again)
 * @returns {{ tasks: string[], maxUsd: number, reason: string }}
 */
export function choose({ mode, tasks: fitting, evals, now, run }) {
  const again = evals.filter((e) => run && e.run === run).flatMap((e) => e.worse ?? []);
  const tasks = again.length ? fitting.filter((t) => again.includes(t.id)) : fitting;
  const { tasks: most, usd } = MODES[mode];
  const left = mode === 'full' ? usd : Math.min(usd, WEEK_USD - spentThisWeek(evals, now));
  const count = Math.max(0, Math.min(most, Math.floor(left / PER_RUN_USD), tasks.length));
  const lastRun = (t) => evals.filter((e) => e.runs.some((r) => r.task === t.id)).map((e) => e.at).sort().at(-1) ?? '';
  const oldestFirst = [...tasks].sort((a, b) => lastRun(a).localeCompare(lastRun(b)) || a.id.localeCompare(b.id));
  const reason = !tasks.length ? 'no example task fits the change' : count ? '' : `the ${WEEK_USD} dollars of this week are used`;
  return { tasks: mixed(oldestFirst).slice(0, count).map((t) => t.id), maxUsd: count * PER_RUN_USD, reason };
}
