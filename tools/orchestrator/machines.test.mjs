import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { collect, format, load, matrixName, parseArgs, readWaiting, report, runsToRead, sample, spans } from './machines.mjs';

const at = (clock) => `2026-12-28T${clock}:00Z`;
const ms = (clock) => Date.parse(at(clock));
const STRETCH = { from: ms('10:00'), to: ms('11:00') };
const NOW = Date.parse('2026-12-29T00:00Z');

let id = 0;
const run = (path = 'ci.yml', extra = {}) => ({
  id: ++id, path: `.github/workflows/${path}`, status: 'completed', conclusion: 'success', created_at: at('10:00'), updated_at: at('10:30'), ...extra,
});
const job = (name, created, started, completed, extra = {}) => ({
  name, status: 'completed', conclusion: 'success', runner_id: 7, created_at: at(created), started_at: at(started), completed_at: completed && at(completed), ...extra,
});
const numbers = (jobs, extra = {}) => {
  const r = run();
  return report({ stretch: STRETCH, runs: [r], jobsByRun: new Map([[r.id, jobs]]), mergedPrs: 2, waiting: { problem: 'none' }, ...extra });
};

test('a job counts only with its part inside the stretch', () => {
  const r = numbers([
    job('early', '09:30', '09:40', '10:05'),
    job('late', '10:50', '10:52', '11:30'),
    job('around', '09:00', '09:10', '12:00'),
    job('before', '09:00', '09:10', '10:00'),
    job('after', '11:00', '11:00', '11:10'),
  ]);
  assert.deepEqual(r.jobs.map((j) => [j.job, j.minutes]), [['around', 60], ['late', 8], ['early', 5]]);
  assert.equal(r.total.jobs, 3);
  assert.equal(r.total.minutes, 73);
});

test('a job that still runs or still waits lasts until the end of the stretch', () => {
  const open = { status: 'in_progress', conclusion: null };
  assert.deepEqual(spans(job('a', '10:30', '10:40', null, open), STRETCH), { busy: [ms('10:40'), ms('11:00')], waiting: [ms('10:30'), ms('10:40')] });
  const queued = { status: 'queued', conclusion: null, runner_id: null };
  assert.deepEqual(spans(job('a', '10:30', '10:30', null, queued), STRETCH), { busy: null, waiting: [ms('10:30'), ms('11:00')] });
  assert.deepEqual(spans(job('a', '10:30', '10:30', null, { ...queued, status: 'pending' }), STRETCH), { busy: null, waiting: null });
});

test('skipped jobs and jobs cancelled before they had a machine count no minutes, a cancelled job that ran counts', () => {
  const r = numbers([
    job('skipped', '10:00', '10:00', '10:20', { conclusion: 'skipped', runner_id: null }),
    job('queued', '10:00', '10:00', '10:15', { conclusion: 'cancelled', runner_id: 0 }),
    job('ran', '10:20', '10:20', '10:27', { conclusion: 'cancelled' }),
  ]);
  assert.deepEqual(r.jobs.map((j) => [j.job, j.jobs, j.minutes]), [['ran', 1, 7]]);
  // The one cancelled in the queue waited 15 of 60 minutes
  assert.deepEqual(r.waiting, { average: 0.25, max: 1 });
});

test('two jobs of 10 minutes that overlap for 5 are at most 2 busy machines', () => {
  const r = numbers([job('a', '10:00', '10:00', '10:10'), job('b', '10:05', '10:05', '10:15')]);
  assert.deepEqual(r.busy, { average: 20 / 60, max: 2 });
});

test('a job that GitHub copies into the next attempt of its run counts once, a repeated job counts again', () => {
  const first = job('changes', '10:00', '10:05', '10:10');
  // The copy has a new time of creation, after its own start, and the machine and times of the original
  const copy = { ...first, created_at: at('10:30') };
  const failed = job('backend', '10:10', '10:10', '10:20', { conclusion: 'failure', runner_id: 8 });
  const repeated = job('backend', '10:30', '10:32', '10:42', { runner_id: 9 });
  for (const jobs of [[first, failed, copy, repeated], [repeated, copy, failed, first]]) {
    const r = numbers(jobs);
    assert.deepEqual(r.jobs.map((j) => [j.job, j.jobs, j.minutes]), [['backend', 2, 20], ['changes', 1, 5]]);
    assert.equal(r.busy.max, 1);
    // 5 minutes before the original and 2 before the repeated job
    assert.deepEqual(r.waiting, { average: 7 / 60, max: 1 });
  }
});

test('a machine that ends one job and starts the next at the same moment is one machine', () => {
  assert.equal(load([[ms('10:10'), ms('10:20')], [ms('10:00'), ms('10:10')]], STRETCH).max, 1);
  assert.deepEqual(load([], STRETCH), { average: 0, max: 0 });
});

test('a matrix is one line, the same job of two workflows is two', () => {
  assert.equal(matrixName('mutation-shard (planning-rest, bg.tuvarna.timetable.planning.con...'), 'mutation-shard');
  const [ci, agent] = [run('ci.yml'), run('agent.yml')];
  const r = report({
    stretch: STRETCH, runs: [ci, agent], mergedPrs: 0, waiting: { problem: 'none' },
    jobsByRun: new Map([
      [ci.id, [job('run (a, b)', '10:00', '10:00', '10:10'), job('run (c)', '10:00', '10:00', '10:20')]],
      [agent.id, [job('run', '10:00', '10:00', '10:10')]],
    ]),
  });
  assert.deepEqual(r.jobs.map((j) => [j.workflow, j.job, j.jobs, j.minutes, j.share]), [['ci.yml', 'run', 2, 30, 0.75], ['agent.yml', 'run', 1, 10, 0.25]]);
  assert.equal(r.minutesPerPr, null);
  assert.match(format(r), /no PR was merged/);
});

test('machine minutes per merged PR', () => {
  assert.equal(numbers([job('a', '10:00', '10:00', '10:30')]).minutesPerPr, 15);
});

test('runs left out as a whole or finished before the stretch are not read', () => {
  const runs = [
    run('a.yml'), run('b.yml', { conclusion: 'skipped' }), run('c.yml', { updated_at: at('09:59') }),
    run('d.yml', { status: 'in_progress', conclusion: null, updated_at: at('09:59') }),
  ];
  assert.deepEqual(runsToRead(runs, STRETCH).map((r) => r.path.at(-5)), ['a', 'd']);
});

test('the sample is even over the workflows, and without need for one every run is read', () => {
  const runs = Array.from({ length: 1200 }, (_, i) => run(i % 4 ? 'ci.yml' : 'agent.yml'));
  const { chosen, scale } = sample(runs, 600);
  assert.equal(scale, 2);
  assert.equal(new Set(chosen).size, 600);
  assert.equal(chosen.filter((r) => r.path.endsWith('agent.yml')).length, 150);
  assert.deepEqual(sample(runs.slice(0, 600), 600), { chosen: runs.slice(0, 600), scale: 1 });
});

/** The API with `runs`, one job of 10 minutes per run, 3 merged PRs and one version of waiting.json. */
function fakeApi(runs, { waiting } = {}) {
  const calls = [];
  const call = async (path) => {
    calls.push(path);
    if (path.includes('/jobs?')) return { jobs: [job('build', '10:00', '10:05', '10:15')] };
    if (path.startsWith('/search/')) return { total_count: 3 };
    if (path.includes('/commits?')) return waiting === undefined ? [] : [{ sha: 'abc' }];
    if (path.includes('/contents/')) return { content: Buffer.from(waiting).toString('base64') };
    const [, from, to, page] = /created=(.+?)\.\.(.+?)&per_page=100&page=(\d+)/.exec(path);
    const inside = runs.filter((r) => Date.parse(r.created_at) >= Date.parse(from) && Date.parse(r.created_at) <= Date.parse(to));
    return { total_count: inside.length, workflow_runs: inside.slice(0, 1000).slice((page - 1) * 100, page * 100) };
  };
  return { call, calls };
}

test('above 600 runs an even sample is read and the sums are scaled', async () => {
  // More than the 1000 runs that GitHub lists at once
  const runs = Array.from({ length: 1200 }, (_, i) => run('ci.yml', { created_at: at(i % 2 ? '08:00' : '10:00') }));
  const { call, calls } = fakeApi(runs);
  const r = await collect({ stretch: STRETCH, repo: 'o/n', call });
  assert.equal(calls.filter((c) => c.includes('/jobs?')).length, 600);
  assert.deepEqual(r.runs, { toRead: 1200, read: 600, scale: 2 });
  assert.equal(r.total.jobs, 1200);
  assert.equal(r.total.minutes, 12_000);
  assert.equal(r.minutesPerPr, 4000);
  assert.deepEqual(r.busy, { average: 200, max: 1200 });
  assert.equal(r.jobs[0].share, 1);
  assert.equal(r.requests, calls.length);
  assert.match(format(r), /Even sample: 600 of 1200 runs read, numbers multiplied by 2\.00/);
  assert.match(format(r), new RegExp(`Requests: ${calls.length}$`));
});

const RECORD = { at: at('10:59'), tickets: [
  { issue: 1, kind: 'same-file', reason: 'same file as PR #9: `a.md`' },
  { issue: 2, kind: 'same-file', reason: 'same file as ticket #8: `b.md`' },
  { issue: 3, kind: 'same-file', reason: 'same file as PR #9: `c.md`' },
  { issue: 4, kind: 'pr', reason: 'PR #9 waits for its checks' },
] };

test('tickets that wait for a file, per PR, from the last waiting.json before the end', async () => {
  const { call, calls } = fakeApi([run()], { waiting: JSON.stringify(RECORD) });
  const r = await collect({ stretch: STRETCH, repo: 'o/n', call });
  assert.deepEqual(r.held, { at: at('10:59'), by: [{ by: 'PR #9', tickets: [1, 3] }, { by: 'ticket #8', tickets: [2] }] });
  assert.ok(calls.some((c) => c.includes('path=waiting.json&until=2026-12-28T11:00:00Z')));
  assert.match(format(r), /\| PR #9 \| 2 \| #1 #3 \|/);
});

test('without a readable waiting.json a line says so and the other numbers still come', async () => {
  for (const [waiting, says] of [[undefined, /no waiting\.json before/], ['{ broken', /cannot be read/], ['{}', /has no tickets/]]) {
    const r = await collect({ stretch: STRETCH, repo: 'o/n', call: fakeApi([run()], { waiting }).call });
    assert.match(format(r), /Tickets that wait for a file: unknown, /);
    assert.match(format(r), says);
    assert.equal(r.total.minutes, 10);
  }
  assert.match((await readWaiting(async () => { throw new Error('GET: 500'); }, STRETCH.to)).problem, /500/);
});

test('the dates of the stretch', () => {
  const parse = (...argv) => parseArgs(argv, NOW);
  assert.deepEqual(parse('--from', '2026-12-28T10:00Z', '--to', '2026-12-28T13:00+02:00', '--json'), { ...STRETCH, json: true });
  assert.throws(() => parse('--to', '2026-12-28T10:00Z'), /--from is missing/);
  assert.throws(() => parse('--from', '--to', '2026-12-28T10:00Z'), /--from is missing/);
  assert.throws(() => parse('--from', '2026-12-28T10:00Z'), /--to is missing/);
  for (const wrong of ['yesterday', '2026-12-28', '2026-12-28T10:00', '2026-02-30T10:00Z', '2026-13-01T10:00Z', '2026-12-28T25:00Z']) {
    assert.throws(() => parse('--from', wrong, '--to', '2026-12-28T11:00Z'), /--from wants a date/, wrong);
  }
  for (const to of ['2026-12-28T09:00Z', '2026-12-28T10:00Z']) assert.throws(() => parse('--from', '2026-12-28T10:00Z', '--to', to), /--to must be after --from/);
  assert.throws(() => parse('--from', '2026-12-30T10:00Z', '--to', '2026-12-30T11:00Z'), /future/);
  assert.equal(parse('--from', '2026-12-28T10:00Z', '--to', '2026-12-30T11:00Z').to, NOW);
});

test('a wrong stretch ends with a message and exit code 1', () => {
  const script = fileURLToPath(new URL('./machines.mjs', import.meta.url));
  for (const [args, says] of [
    [[], /--from is missing/], [['--from', 'x', '--to', at('10:00')], /--from wants a date/],
    [['--from', at('11:00'), '--to', at('10:00')], /--to must be after --from/],
  ]) {
    const { status, stderr } = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stderr, says);
    assert.match(stderr, /Usage:/);
  }
});
