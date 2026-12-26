// The clock of the automation. GitHub may start schedules late or not at all, so nothing important depends on them:
// every 15 minutes a pulse wakes the orchestrator, starts what is due and then starts the next pulse (pulse.yml).
import { all, api } from './gh.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60;
/** Regular work: `every` in minutes. Roles run through scheduled-agents.yml. */
export const REGULAR = [
  { file: 'unstick.yml', every: 30 },
  { file: 'scheduled-agents.yml', role: 'improver', every: DAY },
  { file: 'scheduled-agents.yml', role: 'innovator', every: DAY },
  { file: 'scheduled-agents.yml', role: 'release-manager', every: DAY },
  { file: 'scheduled-agents.yml', role: 'docs-keeper', every: 7 * DAY },
  { file: 'scheduled-agents.yml', role: 'test-writer', every: 7 * DAY },
  { file: 'ticket-upkeep.yml', every: 2 * 60 },
  { file: 'nightly.yml', every: DAY },
  { file: 'sonar-tickets.yml', every: DAY },
  { file: 'held-updates.yml', every: 7 * DAY },
  { file: 'agent-eval.yml', every: 7 * DAY },
];
export const runName = (role) => `Scheduled agent · ${role}`;

/**
 * What to start now. `last` maps the file, or "file role", to the time of its newest run.
 * Only one role per pulse, so that regular work does not take all places of the tickets at once.
 */
export function due({ now, last, regular = REGULAR }) {
  const late = regular.filter((x) => now - (last.get(x.role ? `${x.file} ${x.role}` : x.file) ?? 0) >= x.every * MINUTE);
  const role = late.find((x) => x.role);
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
  const start = [{ file: 'orchestrator.yml' }, ...due({ now: Date.now(), last })];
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
