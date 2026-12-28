// How long a failed check waits until somebody looks at it (#624): the minutes from the end of the first failed job of a
// CI run of a PR to the next successful start of the orchestrator, with their median and 90th percentile. Every run is
// measured twice: with all starts, and without those of `first-failure.yml`, the job that only waited for failed jobs and
// is gone since #624. It only reads.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/first-failure.mjs --from <ISO> --to <ISO> [--json]
import { pathToFileURL } from 'node:url';
import { CI_JOBS } from './decide.mjs';
import { inParallel, jobsOf, listRuns, parseArgs } from './machines.mjs';
import { median } from './merge-times.mjs';

const MINUTE = 60_000;
/** A failure at the end of the stretch is answered after it; a run that started before the stretch can fail in it. */
const AROUND = 60 * MINUTE;
/** The pulse starts the orchestrator in its last step but one, at most so long before its end. */
const PULSE_END = 2 * MINUTE;

const time = (iso) => (iso ? Date.parse(iso) : NaN);

/** The value below which the share `p` of the values lies (nearest rank); null without values. */
export function percentile(values, p) {
  const sorted = values.filter(Number.isFinite).toSorted((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] : null;
}

/** The first failed job that the orchestrator looks at (`gateState`), over all attempts, or null. */
export function firstFailure(jobs) {
  const failed = jobs.filter((j) => CI_JOBS.includes(j.name) && ['failure', 'timed_out'].includes(j.conclusion) && j.completed_at);
  const first = failed.sort((a, b) => time(a.completed_at) - time(b.completed_at))[0];
  return first ? { job: first.name, at: time(first.completed_at) } : null;
}

/**
 * Whether the waiting job may have started this run. A dispatch names no cause, so each one counts as its start, except
 * those of a person and of a pulse. Those at the end of an agent run count too, although they are none: the end of that
 * run starts the orchestrator once more by itself.
 */
export function byWatcher(run, pulses) {
  if (run.event !== 'workflow_dispatch' || run.actor?.type === 'User') return false;
  const at = time(run.created_at);
  return !pulses.some((p) => at <= time(p.updated_at) && at >= time(p.updated_at) - PULSE_END);
}

/**
 * The runs of the orchestrator that did their work, oldest first. Only one waits at a time: a newer one cancels it and
 * answers for it as well. So a run is `independent` when it, or one that it replaced, was not started by the waiting job.
 */
export function starts(runs, pulses) {
  const done = [];
  let independent = false;
  for (const run of [...runs].sort((a, b) => time(a.created_at) - time(b.created_at) || a.id - b.id)) {
    if (run.conclusion === 'skipped') continue;
    independent ||= !byWatcher(run, pulses);
    if (run.conclusion === 'cancelled') continue;
    if (run.conclusion === 'success') done.push({ id: run.id, created: time(run.created_at), ended: time(run.updated_at), independent });
    independent = false; // a run that failed has used up the ones before it
  }
  return done;
}

/** The next run that began to work at or after `at`. `began` reads when a run got its machine. */
export async function next(at, list, began) {
  for (const run of list) {
    if (run.ended < at) continue;
    const start = await began(run);
    if (start >= at) return start;
  }
  return null;
}

/** The sums over all failures; a failure without a later start has no minutes and is counted apart. */
export function summary(rows) {
  const of = (key) => {
    const minutes = rows.map((r) => r[key]).filter((m) => m !== null);
    return { count: minutes.length, unanswered: rows.length - minutes.length, median: median(minutes), p90: percentile(minutes, 0.9) };
  };
  return { all: of('all'), independent: of('independent') };
}

const text = (minutes) => (minutes === null ? 'none' : minutes.toFixed(1));

export function format({ rows, sums }) {
  const line = (name, s) => `${name}: median ${text(s.median)}, 90th percentile ${text(s.p90)} minutes over ${s.count} failed runs${s.unanswered ? `, ${s.unanswered} without a later start` : ''}`;
  return [
    '| CI run | first failed job | ended | all starts (min) | without first-failure.yml (min) |', '| --- | --- | --- | ---: | ---: |',
    ...rows.map((r) => `| ${r.run} | ${r.job} | ${r.at} | ${text(r.all)} | ${text(r.independent)} |`),
    '', line('All starts', sums.all), line('Without first-failure.yml', sums.independent),
  ].join('\n');
}

/** Reads the runs with `get(path)` and measures the failures between `from` and `to`. */
export async function collect({ from, to, get }) {
  const list = (file) => listRuns(get, from - AROUND, to + AROUND, file);
  const [ci, orchestrator, pulses] = await Promise.all(['ci.yml', 'orchestrator.yml', 'pulse.yml'].map(list));
  // A run that a newer commit cancelled can have failed before: its repair was the newer commit
  const candidates = ci.filter((r) => r.event === 'pull_request' && ['failure', 'cancelled', 'timed_out'].includes(r.conclusion));
  const failures = (await inParallel(candidates, async (r) => ({ run: r.id, ...firstFailure(await jobsOf(get, r.id)) })))
    .filter((f) => f.at >= from && f.at < to).sort((a, b) => a.at - b.at);
  const done = starts(orchestrator, pulses);
  const known = new Map();
  const began = ({ id }) => {
    if (!known.has(id)) known.set(id, jobsOf(get, id).then((jobs) => Math.max(...jobs.map((j) => time(j.started_at)))));
    return known.get(id);
  };
  const minutes = (at, start) => (start === null ? null : (start - at) / MINUTE);
  const rows = await inParallel(failures, async ({ run, job, at }) => ({
    run, job, at: new Date(at).toISOString(),
    all: minutes(at, await next(at, done, began)),
    independent: minutes(at, await next(at, done.filter((s) => s.independent), began)),
  }));
  return { rows, sums: summary(rows) };
}

async function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(`${error.message}\nUsage: node tools/orchestrator/first-failure.mjs --from <ISO> --to <ISO> [--json]`);
    process.exitCode = 1;
    return;
  }
  const { api } = await import('./gh.mjs');
  const result = await collect({ from: args.from, to: args.to, get: (path) => api(path) });
  console.log(args.json ? JSON.stringify(result, null, 2) : format(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
