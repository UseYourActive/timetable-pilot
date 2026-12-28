// Is the automation running? A pure function over the newest runs of its workflows, used by the button "Repair"
// (repair.mjs) and by the page "Is everything running?" of the site, which asks GitHub straight from the browser and so
// also works when every workflow stands still. No imports here: the browser loads this file.

const MINUTE = 60_000;
/** The pulse comes every 15 minutes, and its last step may wait up to an hour for new requests (pulse.yml). */
const PULSE_LATE = 40;
const PULSE_HANGS = 110;
/** The pulse starts the orchestrator each time. */
const ORCHESTRATOR_LATE = 45;
const ORCHESTRATOR_HANGS = 20;
const AGENTS_QUIET = 180;

const age = (run, now) => (now - Date.parse(run.created_at)) / MINUTE;
const active = (r) => r.status !== 'completed';
/** Runs that really ran to an end; a newer event cancels a waiting one, which says nothing. */
const finished = (runs) => runs.filter((r) => !active(r) && !['cancelled', 'skipped'].includes(r.conclusion));

/**
 * @param {{ pulse, orchestrator, main, agents }} runs lists of workflow runs as GitHub gives them, newest first
 * @param {number} now
 * @returns {{ level: 'ok' | 'warning' | 'stopped', findings: { id, level, text }[] }}
 */
export function healthOf({ pulse, orchestrator, main, agents }, now) {
  const findings = [];
  const add = (level, id, text) => findings.push({ id, level, text });

  const beats = pulse.filter(active);
  if (!beats.length && !(pulse[0] && age(pulse[0], now) < PULSE_LATE)) {
    add('stopped', 'pulse-stopped', 'The clock (Pulse) has stopped, so nothing starts by itself any more.');
  } else if (beats.length && beats.every((r) => age(r, now) > PULSE_HANGS)) add('stopped', 'pulse-hangs', 'The clock (Pulse) hangs.');

  const decisions = finished(orchestrator);
  const good = decisions.find((r) => r.conclusion === 'success');
  if (decisions.length >= 3 && decisions.slice(0, 3).every((r) => r.conclusion !== 'success')) {
    add('stopped', 'orchestrator-fails', 'The orchestrator fails each time, so no agent gets work and nothing is merged.');
  } else if (!good || age(good, now) > ORCHESTRATOR_LATE) add('stopped', 'orchestrator-silent', 'The orchestrator has not decided anything for a while.');
  if (orchestrator.some((r) => r.status === 'in_progress' && age(r, now) > ORCHESTRATOR_HANGS)) {
    add('stopped', 'orchestrator-hangs', 'A run of the orchestrator hangs and holds up the next ones.');
  }

  const newest = finished(main)[0];
  if (newest && newest.conclusion !== 'success') add('warning', 'main-red', 'The checks of main fail. Until that is repaired, nothing is merged.');

  const work = finished(agents);
  if (work.length >= 5 && work.slice(0, 5).every((r) => r.conclusion !== 'success')) {
    add('stopped', 'agents-crash', 'The last five agents crashed. The plan token may have expired.');
  } else if (!agents.some(active) && !(agents[0] && age(agents[0], now) < AGENTS_QUIET)) {
    add('warning', 'agents-quiet', 'No agent has worked for three hours. That is normal when the limit of the plan is reached or no ticket is ready.');
  }
  const level = findings.some((f) => f.level === 'stopped') ? 'stopped' : findings.length ? 'warning' : 'ok';
  return { level, findings };
}

/** Where the runs come from: the list of each workflow, as a path of the repository. */
export const SOURCES = {
  pulse: '/actions/workflows/pulse.yml/runs?per_page=10',
  orchestrator: '/actions/workflows/orchestrator.yml/runs?per_page=50',
  main: '/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=10',
  agents: '/actions/workflows/agent.yml/runs?per_page=30',
};

/** Runs that have to be cancelled, because they hang and the next ones wait for them. */
export const hanging = ({ pulse, orchestrator }, now) => [
  ...pulse.filter((r) => active(r) && age(r, now) > PULSE_HANGS),
  ...orchestrator.filter((r) => r.status === 'in_progress' && age(r, now) > ORCHESTRATOR_HANGS),
];
