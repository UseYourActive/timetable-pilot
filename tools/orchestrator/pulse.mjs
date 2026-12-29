// The clock of the automation. GitHub may start schedules late or not at all, so nothing important depends on them:
// every 15 minutes a pulse wakes the orchestrator, starts what is due and then starts the next pulse (pulse.yml).
import { crashesOf } from './decide.mjs';
import { all, api } from './gh.mjs';
import { LIMIT_PATH, phaseOf } from './limit.mjs';
import { readFile } from './run-store.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60;
/** Regular work: `every` in minutes. Roles run through scheduled-agents.yml. */
export const REGULAR = [
  { file: 'unstick.yml', every: 30 },
  // Also when a pull request closes; with a pulse every 15 minutes the next run comes within an hour and removes what that one could not (#328)
  { file: 'caches.yml', every: 45 },
  { file: 'scheduled-agents.yml', role: 'improver', every: DAY },
  { file: 'scheduled-agents.yml', role: 'innovator', every: DAY },
  { file: 'scheduled-agents.yml', role: 'release-manager', every: DAY },
  { file: 'scheduled-agents.yml', role: 'docs-keeper', every: 7 * DAY },
  { file: 'scheduled-agents.yml', role: 'test-writer', every: 7 * DAY },
  { file: 'ticket-upkeep.yml', every: 2 * 60 },
  { file: 'nightly.yml', every: DAY },
  // The status page of the site is generated from GitHub at every build
  { file: 'pages.yml', every: DAY },
  { file: 'sonar-tickets.yml', every: DAY },
  // Times of the CI jobs of the day before, and one ticket for a job over its budget (#326)
  { file: 'ci-times.yml', every: DAY },
  { file: 'held-updates.yml', every: 7 * DAY },
  { file: 'agent-eval.yml', every: 7 * DAY },
  // OpenSSF Scorecard of main; its alerts become tickets through ticket-upkeep.yml (#332)
  { file: 'scorecard.yml', every: 7 * DAY },
];
export const runName = (role) => `Scheduled agent · ${role}`;

/** A crashed role has done nothing, so it does not wait for its next day or week: 1 hour, then 2, 4 and at most 24. */
const retryAfter = (count) => Math.min(60 * 2 ** (count - 1), DAY);

/** The newest crash of every regular role, from agent runs as GitHub lists them, newest first. */
export const crashedRoles = (runs) => new Map([...crashesOf(runs).values()].filter((c) => !c.issue && !c.pr).map((c) => [c.role, c]));

/**
 * What to start now. `last` maps the file, or "file role", to the time of its newest run;
 * `crashes` maps a role to its crashes in a row ({ count, last }).
 * While the plan has no capacity (`limit`, limit.mjs) no role starts: the orchestrator tries the plan with one run.
 * Only one role per pulse, so that regular work does not take all places of the tickets at once.
 */
export function due({ now, last, crashes = new Map(), regular = REGULAR, limit = null }) {
  const late = regular.filter((x) => {
    const started = last.get(x.role ? `${x.file} ${x.role}` : x.file) ?? 0;
    const crash = crashes.get(x.role);
    // A start after the crash is the repetition, which may still be running
    if (crash && crash.last > started && now - crash.last >= retryAfter(crash.count) * MINUTE) return true;
    return now - started >= x.every * MINUTE;
  });
  const role = phaseOf(limit, now) === 'over' ? late.find((x) => x.role) : undefined;
  return late.filter((x) => !x.role || x === role);
}

/** Starts a pulse when none is waiting or running. Called by the orchestrator, so the two keep each other alive. */
export async function keepPulse() {
  const { workflow_runs: runs } = await api('/{repo}/actions/workflows/pulse.yml/runs?per_page=10');
  if (runs.some((r) => r.status !== 'completed')) return;
  console.log('No pulse is waiting; starting one');
  await dispatch('pulse.yml');
}

const dispatch = (file, inputs = {}) => api(`/{repo}/actions/workflows/${file}/dispatches`, { method: 'POST', body: { ref: 'main', inputs } });

async function main() {
  // The environment "pulse" delays the job. Should its timer be missing, wait here, so pulses never race.
  const run = await api(`/{repo}/actions/runs/${process.env.GITHUB_RUN_ID}`);
  const early = Date.parse(run.created_at) + 14 * MINUTE - Date.now();
  if (early > 0 && process.env.PULSE_NOW !== 'true') {
    console.log(`Too early; waiting ${Math.round(early / 1000)} seconds`);
    await new Promise((resolve) => setTimeout(resolve, early));
  }
  const last = new Map();
  await Promise.all([...new Set(REGULAR.map((x) => x.file))].map(async (file) => {
    const runs = await all(`/{repo}/actions/workflows/${file}/runs?created=>${new Date(Date.now() - 8 * DAY * MINUTE).toISOString().slice(0, 10)}`, 'workflow_runs');
    for (const x of REGULAR.filter((r) => r.file === file)) {
      const newest = runs.find((r) => !x.role || r.display_title === runName(x.role));
      if (newest) last.set(x.role ? `${file} ${x.role}` : file, Date.parse(newest.created_at));
    }
  }));
  const pages = await Promise.all([1, 2, 3].map((page) => api(`/{repo}/actions/workflows/agent.yml/runs?status=completed&per_page=100&page=${page}`)));
  const crashes = crashedRoles(pages.flatMap((p) => p.workflow_runs));
  const limit = (await readFile(LIMIT_PATH).catch((error) => console.log(`::warning::${LIMIT_PATH} not read: ${error.message}`)))?.record ?? null;
  const start = [{ file: 'orchestrator.yml' }, ...due({ now: Date.now(), last, crashes, limit })];
  for (const { file, role } of start) {
    try {
      await dispatch(file, role ? { role } : {});
      console.log(`Started ${file}${role ? ` for ${role}` : ''}`);
    } catch (error) { // one broken workflow must not stop the clock
      console.log(`::warning::${error.message}`);
    }
  }
}

if (process.argv[1]?.endsWith('pulse.mjs')) await main();
