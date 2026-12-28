// Measures the pipelines (#326). Once a day it reads the runs of CI of the day before from the API of GitHub and
// keeps one small file per day on the data branch (`ci/<day>.json`): per job the run times and the waiting times for
// a free machine in seconds, the results, the jobs left out on purpose, repeated attempts, the time until `ci-ok`
// and the size of the caches. Then it compares the median of the last seven days of each job with its budget in
// ci-budgets.json and opens one ticket for a job above it.
// Collecting stays below MAX_REQUESTS requests a day: cancelled runs (replaced by a newer push) are counted from the
// list of runs without reading their jobs, and above the limit an even sample of the other runs is read.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/ci-times.mjs [--day YYYY-MM-DD] [--dry-run]
//        node tools/orchestrator/ci-times.mjs --summary [days] [--json]   (the numbers for the improver)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DAY = 86_400_000;
export const WORKFLOW = 'ci.yml';
export const GATE = 'ci-ok';
export const LABEL = 'slow-job';
/** Requests a day at most, everything included; GitHub allows 1000 an hour to the token of a workflow. */
export const MAX_REQUESTS = 200;
/** Kept free of the limit for the cache size, the data branch and the budget tickets. */
export const RESERVED = 12;
export const WEEK = 7;
/** A week counts as over budget only with this many days of numbers in it. */
export const MIN_DAYS = 5;
export const BUDGETS = new URL('./ci-budgets.json', import.meta.url);
const MARK = /<!-- ci-budget:([^>]*) -->/;

const time = (iso) => (typeof iso === 'string' ? Date.parse(iso) : NaN);
const seconds = (from, to) => {
  const s = (time(to) - time(from)) / 1000;
  return Number.isFinite(s) && s >= 0 ? Math.round(s) : null;
};

/** The name of a job; of a matrix job only its first value, `mutation-shard (planning-rest)`, so a budget can name it. */
export const jobName = (name) => String(name ?? 'unknown').replace(/ \(([^,)]*),[^)]*\)?$/, ' ($1)').replace(/\.\.\.$/, '');

/** The value below which `share` of the values lie, nearest rank; null without values. */
export function percentile(values, share) {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!list.length) return null;
  return list[Math.min(list.length - 1, Math.max(0, Math.ceil(share * list.length) - 1))];
}
export const median = (values) => percentile(values, 0.5);

/**
 * The runs whose jobs are read, within `limit` requests: every run that was not cancelled, or an even sample of
 * them when there are more. A cancelled run was replaced by a newer push; its jobs would only lower the medians.
 */
export function chooseRuns(runs, limit) {
  const wanted = runs.filter((r) => r.status === 'completed' && r.conclusion !== 'cancelled');
  if (wanted.length <= limit) return wanted;
  if (limit <= 0) return [];
  const step = wanted.length / limit;
  return Array.from({ length: limit }, (_, i) => wanted[Math.floor(i * step)]);
}

/**
 * The file of one day from the runs of that day and the jobs of the chosen runs (all attempts).
 * - Run time: start to end of a job on its machine. Waiting time: from the moment the job could start (its `needs`
 *   are done) to the moment a machine took it. Both only for jobs that ran to an end: a job left out on purpose
 *   (`skipped`, chosen by the changes job) or cancelled has no time that would mean anything.
 * - Until ci-ok: from the first job of an attempt to the end of its `ci-ok` job.
 */
export function dayRecord({ day, runs, jobsByRun, cache = null, requests = 0 }) {
  const jobs = {};
  const gate = [];
  let attempts = 0;
  for (const list of jobsByRun.values()) {
    const byAttempt = new Map();
    for (const j of list) byAttempt.set(j.run_attempt ?? 1, [...(byAttempt.get(j.run_attempt ?? 1) ?? []), j]);
    attempts += byAttempt.size;
    for (const own of byAttempt.values()) {
      const start = Math.min(...own.map((j) => time(j.created_at)).filter(Number.isFinite));
      for (const j of own) {
        const row = jobs[jobName(j.name)] ??= { run: [], wait: [], results: {} };
        const result = j.conclusion ?? j.status ?? 'unknown';
        row.results[result] = (row.results[result] ?? 0) + 1;
        if (!['success', 'failure'].includes(result)) continue;
        const run = seconds(j.started_at, j.completed_at);
        const wait = seconds(j.created_at, j.started_at);
        if (run !== null) row.run.push(run);
        if (wait !== null) row.wait.push(wait);
        if (jobName(j.name) === GATE && Number.isFinite(start)) {
          const total = seconds(new Date(start).toISOString(), j.completed_at);
          if (total !== null) gate.push(total);
        }
      }
    }
  }
  const conclusions = {};
  for (const r of runs) conclusions[r.conclusion ?? r.status ?? 'unknown'] = (conclusions[r.conclusion ?? r.status ?? 'unknown'] ?? 0) + 1;
  return {
    day,
    workflow: WORKFLOW,
    runs: {
      total: runs.length,
      read: jobsByRun.size,
      results: conclusions,
      attempts,
      repeated: attempts - jobsByRun.size,
    },
    gate,
    jobs,
    cache,
    requests,
  };
}

/** Per job over the given day files: median and 95th percentile of run and waiting time, results, how often left out. */
export function summarise(days) {
  const jobs = new Map();
  const gate = [];
  const runs = { total: 0, read: 0, repeated: 0, results: {} };
  for (const d of days) {
    if (!d || typeof d !== 'object' || !d.jobs) continue;
    gate.push(...(d.gate ?? []));
    runs.total += d.runs?.total ?? 0;
    runs.read += d.runs?.read ?? 0;
    runs.repeated += d.runs?.repeated ?? 0;
    for (const [k, v] of Object.entries(d.runs?.results ?? {})) runs.results[k] = (runs.results[k] ?? 0) + v;
    for (const [name, row] of Object.entries(d.jobs)) {
      const all = jobs.get(name) ?? { run: [], wait: [], results: {} };
      all.run.push(...(row.run ?? []));
      all.wait.push(...(row.wait ?? []));
      for (const [k, v] of Object.entries(row.results ?? {})) all.results[k] = (all.results[k] ?? 0) + v;
      jobs.set(name, all);
    }
  }
  return {
    days: days.length,
    runs,
    gate: { median: median(gate), p95: percentile(gate, 0.95), count: gate.length },
    jobs: [...jobs].sort(([a], [b]) => a.localeCompare(b)).map(([job, x]) => ({
      job,
      count: x.run.length,
      run: { median: median(x.run), p95: percentile(x.run, 0.95) },
      wait: { median: median(x.wait), p95: percentile(x.wait, 0.95) },
      results: x.results,
      leftOut: x.results.skipped ?? 0,
    })),
  };
}

const markOf = (body) => body?.match(MARK)?.[1] ?? null;

/**
 * Tickets to open: a job whose median run time over the last WEEK days (with at least MIN_DAYS days of numbers) is
 * above its budget in minutes. Never a second one while one for the job is open or was closed within a week, so a job
 * that stays slow gives one ticket, not one a day. `days` are day files, `tickets` earlier ones ({ state, body, closed_at }).
 */
export function overBudget({ days, budgets, tickets = [], now = new Date() }) {
  const today = now.toISOString().slice(0, 10);
  const from = new Date(now.getTime() - WEEK * DAY).toISOString().slice(0, 10);
  const week = days.filter((d) => d?.day >= from && d.day < today);
  if (week.length < MIN_DAYS) return [];
  const recent = new Set(tickets
    .filter((t) => t.state === 'open' || now.getTime() - time(t.closed_at) < WEEK * DAY)
    .map((t) => markOf(t.body)).filter(Boolean));
  const summary = summarise(week);
  const planned = [];
  for (const [job, minutes] of Object.entries(budgets)) {
    if (job.startsWith('$') || !Number.isFinite(minutes)) continue;
    const row = job === GATE ? { run: summary.gate, count: summary.gate.count } : summary.jobs.find((j) => j.job === job);
    if (!row?.count || row.run.median === null || row.run.median <= minutes * 60 || recent.has(job)) continue;
    planned.push(ticket(job, minutes, row, week));
  }
  return planned;
}

const min = (s) => (s === null || s === undefined ? '–' : `${(s / 60).toFixed(1)} min`);

function ticket(job, minutes, row, week) {
  const what = job === GATE ? `the time until \`${GATE}\`` : `the job \`${job}\``;
  return {
    title: `CI: ${job === GATE ? `time until ${GATE}` : `job ${job}`} is above its budget of ${minutes} min`,
    labels: [LABEL, 'type:bug', 'P2', 'role:backend-developer', 'agent:ready'],
    body: [
      '## Goal',
      `Bring ${what} of \`${WORKFLOW}\` back below its budget of ${minutes} minutes in \`tools/orchestrator/ci-budgets.json\`.`,
      '',
      '## Numbers',
      `Over ${week.length} days from ${week[0].day} to ${week.at(-1).day}: median ${min(row.run.median)}, 95th percentile ${min(row.run.p95)}, ${row.count} runs`
        + (row.wait ? `; waiting for a machine: median ${min(row.wait.median)}, 95th percentile ${min(row.wait.p95)}.` : '.'),
      'Jobs left out on purpose and cancelled ones are not counted. `node tools/orchestrator/ci-times.mjs --summary 7` prints the numbers of all jobs.',
      '',
      '## Acceptance criteria',
      `- [ ] The median of ${what} over a week is below ${minutes} minutes, shown by \`ci-times.mjs --summary 7\` or the timings of the PR`,
      '- [ ] No test, check or threshold is removed, skipped or weakened, and the budget is not raised without a reason in the PR',
      '',
      `<!-- ci-budget:${job} -->`,
    ].join('\n'),
  };
}

/** Collects one day with `call(path)` (the API of gh.mjs), counting every request. */
export async function collect({ day, call, limit = MAX_REQUESTS - RESERVED }) {
  let requests = 0;
  const get = async (path) => { requests += 1; return call(path); };
  const runs = [];
  for (let page = 1; requests < limit; page++) {
    const data = await get(`/{repo}/actions/workflows/${WORKFLOW}/runs?created=${day}&per_page=100&page=${page}`);
    runs.push(...(data?.workflow_runs ?? []));
    if ((data?.workflow_runs ?? []).length < 100) break;
  }
  const cache = await get('/{repo}/actions/cache/usage').catch(() => null);
  const jobsByRun = new Map();
  for (const run of chooseRuns(runs, limit - requests)) {
    // filter=all: the jobs of every attempt; a run of CI has fewer than 100 jobs
    const data = await get(`/{repo}/actions/runs/${run.id}/jobs?filter=all&per_page=100`);
    jobsByRun.set(run.id, data?.jobs ?? []);
  }
  return dayRecord({
    day, runs, jobsByRun, requests,
    cache: cache ? { bytes: cache.active_caches_size_in_bytes ?? null, count: cache.active_caches_count ?? null } : null,
  });
}

export const dayPath = (day) => `ci/${day}.json`;
export const readBudgets = (file = BUDGETS) => JSON.parse(readFileSync(file, 'utf8'));

/** The numbers for the improver: per job median and 95th percentile of run and waiting time in minutes. */
export function summaryText(summary, budgets = {}) {
  const lines = [
    `CI (${WORKFLOW}) over ${summary.days} day(s): ${summary.runs.total} runs, ${summary.runs.read} read, ${summary.runs.repeated} repeated attempts, results ${JSON.stringify(summary.runs.results)}`,
    `Until ${GATE}: median ${min(summary.gate.median)}, p95 ${min(summary.gate.p95)} (budget ${budgets[GATE] ?? '–'} min)`,
    '',
    '| Job | Runs | Run median | Run p95 | Wait median | Wait p95 | Budget | Left out | Results |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    ...summary.jobs.map((j) => `| ${j.job} | ${j.count} | ${min(j.run.median)} | ${min(j.run.p95)} | ${min(j.wait.median)} | ${min(j.wait.p95)} | ${budgets[j.job] ?? '–'} | ${j.leftOut} | ${Object.entries(j.results).map(([k, v]) => `${k} ${v}`).join(', ')} |`),
  ];
  return lines.join('\n');
}

export async function loadDays({ since, token = process.env.GH_TOKEN } = {}) {
  const { loadRecords } = await import('./run-store.mjs');
  return loadRecords({ token, since, dir: 'ci' }).filter((d) => d && typeof d === 'object' && typeof d.day === 'string');
}

async function main(argv) {
  const value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.includes('--summary')) {
    const days = Number(argv[argv.indexOf('--summary') + 1]) || WEEK;
    const since = new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
    const summary = summarise(await loadDays({ since }));
    console.log(argv.includes('--json') ? JSON.stringify(summary, null, 2) : summaryText(summary, readBudgets()));
    return;
  }
  const { all, api } = await import('./gh.mjs');
  const dryRun = argv.includes('--dry-run');
  const day = value('--day') ?? new Date(Date.now() - DAY).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`--day wants YYYY-MM-DD, not ${day}`);
  const record = await collect({ day, call: (path) => api(path) });
  console.log(`${day}: ${record.runs.total} runs, ${record.runs.read} read, ${record.requests} requests`);
  let requests = record.requests;
  if (!dryRun) {
    const { saveFile } = await import('./run-store.mjs');
    await saveFile(dayPath(day), record, `chore(ci): times of the pipelines on ${day}`);
    requests += 4;
  }
  const days = [...(await loadDays({ since: new Date(Date.now() - (WEEK + 1) * DAY).toISOString().slice(0, 10) })).filter((d) => d.day !== day), record];
  const tickets = (await all(`/{repo}/issues?state=all&labels=${LABEL}&since=${new Date(Date.now() - 30 * DAY).toISOString()}`)).filter((t) => !t.pull_request);
  requests += 1;
  const planned = overBudget({ days, budgets: readBudgets(), tickets });
  console.log(summaryText(summarise(days.filter((d) => d.day < new Date().toISOString().slice(0, 10)).slice(-WEEK)), readBudgets()));
  if (planned.length && !dryRun) await api('/{repo}/labels', { method: 'POST', body: { name: LABEL, color: 'fbca04' }, allow: [422] }); // 422: exists
  const { createIssue } = await import('./fields.mjs');
  for (const t of planned) {
    console.log(`Over budget: ${t.title}`);
    if (!dryRun) await createIssue(t);
  }
  console.log(`Requests: about ${requests + planned.length * 2} of ${MAX_REQUESTS}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
