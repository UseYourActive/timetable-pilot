import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  chooseRuns, collect, dayRecord, GATE, MAX_REQUESTS, median, overBudget, percentile, readBudgets, summarise, summaryText,
} from './ci-times.mjs';

// Recorded answers of the API of GitHub, shortened to the fields that are read.
const at = (minute) => new Date(Date.parse('2026-12-27T10:00:00Z') + minute * 60_000).toISOString();
const job = (name, created, started, completed, conclusion = 'success', attempt = 1) => ({
  name, run_attempt: attempt, status: 'completed', conclusion,
  created_at: at(created), started_at: at(started), completed_at: at(completed),
});
const NORMAL = [
  job('changes', 0, 0.5, 1),
  job('backend', 1, 3, 13), // waited 2 minutes for a machine, ran 10
  job('frontend', 1, 1.5, 5.5),
  job(GATE, 13, 13.5, 14),
];
const LEFT_OUT = [
  job('changes', 0, 0.5, 1),
  job('backend', 1, 1, 1, 'skipped'), // left out by the changes job: no machine, zero time
  job('frontend', 1, 1.5, 5.5),
  job(GATE, 5.5, 6, 6.5),
];
const CANCELLED_JOBS = [job('changes', 0, 0.5, 1), job('backend', 1, 2, 4, 'cancelled'), job(GATE, 4, 4.5, 5, 'failure')];
const REPEATED = [
  job('changes', 0, 0.5, 1), job('backend', 1, 2, 12, 'failure'), job(GATE, 12, 12.5, 13, 'failure'),
  job('changes', 60, 60.5, 61, 'success', 2), job('backend', 61, 62, 74, 'success', 2), job(GATE, 74, 74.5, 75, 'success', 2),
];
const RUNS = [
  { id: 1, status: 'completed', conclusion: 'success' },
  { id: 2, status: 'completed', conclusion: 'success' },
  { id: 3, status: 'completed', conclusion: 'cancelled' },
  { id: 4, status: 'completed', conclusion: 'success', run_attempt: 2 },
];
const JOBS = { 1: NORMAL, 2: LEFT_OUT, 3: CANCELLED_JOBS, 4: REPEATED };

/** A fake of the API that answers with the recorded runs and jobs and counts the requests. */
function fakeApi(runs = RUNS, jobs = JOBS) {
  const paths = [];
  const call = async (path) => {
    paths.push(path);
    if (path.includes('/workflows/ci.yml/runs')) {
      const page = Number(path.match(/[?&]page=(\d+)/)[1]);
      return { workflow_runs: runs.slice((page - 1) * 100, page * 100) };
    }
    if (path.endsWith('/cache/usage')) return { active_caches_size_in_bytes: 5e9, active_caches_count: 40 };
    const id = Number(path.match(/runs\/(\d+)\/jobs/)[1]);
    return { jobs: jobs[id] ?? NORMAL };
  };
  return { call, paths };
}

test('percentile and median use the nearest rank and ignore missing values', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 100], 0.95), 19);
  assert.equal(median([null, NaN]), null);
});

test('normal run: run time and waiting time for a machine are kept apart, and the time until ci-ok', async () => {
  const { call } = fakeApi([RUNS[0]]);
  const day = await collect({ day: '2026-12-27', call });
  assert.deepEqual(day.jobs.backend.run, [600]);
  assert.deepEqual(day.jobs.backend.wait, [120]);
  assert.deepEqual(day.jobs.frontend.wait, [30]);
  assert.deepEqual(day.gate, [14 * 60]);
  assert.deepEqual(day.cache, { bytes: 5e9, count: 40 });
  const s = summarise([day]);
  const backend = s.jobs.find((j) => j.job === 'backend');
  assert.equal(backend.run.median, 600);
  assert.equal(backend.wait.median, 120);
  assert.equal(s.gate.median, 840);
});

test('jobs left out on purpose do not lower the medians', () => {
  const day = dayRecord({ day: '2026-12-27', runs: RUNS.slice(0, 2), jobsByRun: new Map([[1, NORMAL], [2, LEFT_OUT]]) });
  assert.deepEqual(day.jobs.backend.run, [600], 'the skipped backend job adds no zero');
  assert.equal(day.jobs.backend.results.skipped, 1);
  const backend = summarise([day]).jobs.find((j) => j.job === 'backend');
  assert.equal(backend.run.median, 600);
  assert.equal(backend.leftOut, 1);
});

test('cancelled runs are counted from the list but their jobs are not read; cancelled jobs have no time', async () => {
  const { call, paths } = fakeApi();
  const day = await collect({ day: '2026-12-27', call });
  assert.ok(!paths.some((p) => p.includes('/runs/3/jobs')), 'no request for the jobs of the cancelled run');
  assert.equal(day.runs.total, 4);
  assert.equal(day.runs.read, 3);
  assert.equal(day.runs.results.cancelled, 1);
  const cancelled = dayRecord({ day: 'x', runs: [RUNS[2]], jobsByRun: new Map([[3, CANCELLED_JOBS]]) });
  assert.deepEqual(cancelled.jobs.backend.run, []);
  assert.equal(cancelled.jobs.backend.results.cancelled, 1);
});

test('a repeated run counts every attempt, and ci-ok is timed from the start of its own attempt', () => {
  const day = dayRecord({ day: 'x', runs: [RUNS[3]], jobsByRun: new Map([[4, REPEATED]]) });
  assert.equal(day.runs.attempts, 2);
  assert.equal(day.runs.repeated, 1);
  assert.deepEqual(day.jobs.backend.run, [600, 720]);
  assert.deepEqual(day.gate, [13 * 60, 15 * 60]);
  assert.deepEqual(day.jobs.backend.results, { failure: 1, success: 1 });
});

test(`collecting a busy day stays below ${MAX_REQUESTS} requests`, async () => {
  const runs = Array.from({ length: 650 }, (_, i) => ({ id: i + 10, status: 'completed', conclusion: i % 3 ? 'success' : 'cancelled' }));
  const { call, paths } = fakeApi(runs);
  const day = await collect({ day: '2026-12-27', call });
  assert.equal(day.requests, paths.length);
  assert.ok(paths.length < MAX_REQUESTS - 10, `${paths.length} requests, room left for the file and the tickets`);
  assert.equal(day.runs.total, 650);
  assert.ok(day.runs.read > 150, 'most of the requests read jobs');
});

test('a matrix job is named by its first value, as GitHub cuts long names', () => {
  const day = dayRecord({ day: 'x', runs: [], jobsByRun: new Map([[1, [
    job('mutation-shard (planning-rest, bg.tuvarna.timetable.planning.control.*, bg.tuvarna.timetable.plan...', 0, 1, 4),
    job('mutation-shard (others, a, b)', 0, 1, 3),
    job('mutation-shard', 0, 0, 0, 'skipped'),
  ]]]) });
  assert.deepEqual(Object.keys(day.jobs).sort(), ['mutation-shard', 'mutation-shard (others)', 'mutation-shard (planning-rest)']);
});

test('chooseRuns takes an even sample when there are more runs than requests', () => {
  const runs = Array.from({ length: 10 }, (_, i) => ({ id: i, status: 'completed', conclusion: 'success' }));
  assert.deepEqual(chooseRuns(runs, 5).map((r) => r.id), [0, 2, 4, 6, 8]);
  assert.deepEqual(chooseRuns(runs, 0), []);
  assert.equal(chooseRuns([{ id: 1, status: 'in_progress' }], 5).length, 0);
});

const week = (minutes, days = 7, end = '2026-12-28') => Array.from({ length: days }, (_, i) => ({
  day: new Date(Date.parse(`${end}T00:00:00Z`) - (days - i) * 86_400_000).toISOString().slice(0, 10),
  runs: { total: 1, read: 1, repeated: 0, results: { success: 1 } },
  gate: [minutes * 60 + 120],
  jobs: { backend: { run: [minutes * 60], wait: [30], results: { success: 1 } } },
}));
const NOW = new Date('2026-12-28T06:00:00Z');

test('a job over its budget for a week opens one ticket, not one per day', () => {
  const budgets = { backend: 10, [GATE]: 30 };
  const [ticket, ...rest] = overBudget({ days: week(12), budgets, now: NOW });
  assert.equal(rest.length, 0);
  assert.match(ticket.title, /backend.*10 min/);
  assert.ok(ticket.labels.includes('slow-job') && ticket.labels.includes('agent:ready'));
  assert.match(ticket.body, /<!-- ci-budget:backend -->/);
  assert.match(ticket.body, /median 12\.0 min/);
  // The next days: the open ticket, or one closed less than a week ago, keeps a second one away
  const next = new Date('2026-12-29T06:00:00Z');
  assert.deepEqual(overBudget({ days: week(12, 7, '2026-12-29'), budgets, tickets: [{ state: 'open', body: ticket.body }], now: next }), []);
  assert.deepEqual(overBudget({ days: week(12, 7, '2026-12-29'), budgets, tickets: [{ state: 'closed', body: ticket.body, closed_at: '2026-12-25T00:00:00Z' }], now: next }), []);
  // Still slow a week after it was closed: a new one
  assert.equal(overBudget({ days: week(12, 7, '2026-12-29'), budgets, tickets: [{ state: 'closed', body: ticket.body, closed_at: '2026-12-20T00:00:00Z' }], now: next }).length, 1);
});

test('no ticket for a slow day or two, a job within its budget, or a week with too few days of numbers', () => {
  const budgets = { backend: 10 };
  const days = week(8);
  days[5].jobs.backend.run = [30 * 60];
  days[6].jobs.backend.run = [30 * 60];
  assert.deepEqual(overBudget({ days, budgets, now: NOW }), [], 'median of the week stays at 8 minutes');
  assert.deepEqual(overBudget({ days: week(12, 4), budgets, now: NOW }), [], 'only four days of numbers');
  assert.deepEqual(overBudget({ days: week(9), budgets, now: NOW }), []);
});

test('the time until ci-ok has a budget of its own', () => {
  const [ticket] = overBudget({ days: week(9), budgets: { backend: 10, [GATE]: 10 }, now: NOW });
  assert.match(ticket.title, /time until ci-ok/);
});

test('the budget file names known jobs with minutes, and the summary for the improver shows them', () => {
  const budgets = readBudgets();
  assert.ok(Number.isFinite(budgets[GATE]), 'ci-ok has a budget');
  for (const [job, minutes] of Object.entries(budgets)) if (!job.startsWith('$')) assert.ok(minutes > 0, job);
  const text = summaryText(summarise(week(12)), { backend: 10 });
  assert.match(text, /\| backend \| 7 \| 12\.0 min \| 12\.0 min \| 0\.5 min \| 0\.5 min \| 10 \|/);
});

/** The names that need a budget: every job of ci.yml, and instead of a job with shards each `job (shard)` of its matrix. */
function timedJobs(yaml) {
  const body = yaml.split(/^jobs:\n/m)[1] ?? '';
  return [...body.matchAll(/^ {2}([\w-]+):[^\n]*\n([\s\S]*?)(?=^ {2}[\w-]+:|(?![\s\S]))/gm)].flatMap(([, name, text]) => {
    const shards = [...text.matchAll(/^ +- (?:\{ *)?shard: *([\w-]+)/gm)].map((m) => `${name} (${m[1]})`);
    return shards.length ? shards : [name];
  });
}

/** What does not fit between ci.yml and the budgets, one line per key that is missing or not needed. */
function budgetProblems(yaml, budgets) {
  const names = timedJobs(yaml);
  const keys = Object.keys(budgets).filter((k) => k !== '$comment');
  return [
    ...names.filter((n) => !keys.includes(n)).map((n) => `"${n}" of ci.yml has no budget: add it to tools/orchestrator/ci-budgets.json, a little above its median`),
    ...keys.filter((k) => !names.includes(k)).map((k) => `"${k}" has a budget but is no job or shard of ci.yml: remove it from tools/orchestrator/ci-budgets.json`),
  ];
}

const CI = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('every job and shard of ci.yml has a budget, and every budget a job or shard', () => {
  assert.ok(timedJobs(CI).includes(GATE), 'the jobs were read');
  assert.ok(timedJobs(CI).filter((n) => n.startsWith('mutation-shard (')).length > 1, 'the shards were read');
  const problems = budgetProblems(CI, readBudgets());
  assert.deepEqual(problems, [], problems.join('\n'));
});

// Every shard pays the build and the coverage of all tests again, and a server change waits for backend anyway (#580).
test('there are at most nine mutation shards, and none has a budget above that of backend', () => {
  const budgets = readBudgets();
  const shards = timedJobs(CI).filter((n) => n.startsWith('mutation-shard ('));
  assert.ok(shards.length > 1 && shards.length <= 9, `${shards.length} shards`);
  for (const s of shards) assert.ok(budgets[s] <= budgets.backend, s);
});

test('a job or shard without a budget and a budget without a job are named', () => {
  const budgets = readBudgets();
  const withJob = `${CI.trimEnd()}\n  invented-job:\n    runs-on: ubuntu-latest\n    steps: []\n`;
  assert.deepEqual(budgetProblems(withJob, budgets).map((p) => p.match(/^"([^"]+)" of ci\.yml has no budget/)?.[1]), ['invented-job']);
  const withShard = CI.replace(/^( +- \{ shard: )/m, '$1invented-shard }\n$1');
  assert.deepEqual(budgetProblems(withShard, budgets).map((p) => p.match(/^"([^"]+)" of ci\.yml has no budget/)?.[1]), ['mutation-shard (invented-shard)']);
  const extra = { ...budgets, 'gone-job': 3, 'mutation-shard (gone-shard)': 4 };
  assert.deepEqual(budgetProblems(CI, extra).map((p) => p.match(/^"([^"]+)" has a budget but/)?.[1]), ['gone-job', 'mutation-shard (gone-shard)']);
});
