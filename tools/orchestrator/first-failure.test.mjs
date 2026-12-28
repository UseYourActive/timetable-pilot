import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byWatcher, collect, firstFailure, format, next, percentile, starts, summary } from './first-failure.mjs';

const at = (clock) => `2026-12-28T${clock}:00Z`;
const ms = (clock) => Date.parse(at(clock));
let id = 0;
const run = (created, conclusion, { event = 'workflow_run', ended = created, type = 'Bot' } = {}) => ({
  id: ++id, event, conclusion, status: 'completed', created_at: at(created), updated_at: at(ended), actor: { type },
});
const job = (name, conclusion, ended) => ({ name, conclusion, started_at: at('09:00'), completed_at: ended && at(ended) });
const dispatch = { event: 'workflow_dispatch' };

test('the first failed job is the one that ended first, among those the orchestrator judges', () => {
  const jobs = [
    job('backend', 'failure', '10:09'), job('docs', 'timed_out', '10:04'), job('tools', 'success', '10:01'), job('e2e', 'cancelled', '10:02'),
    job('mutation-shard (a)', 'failure', '10:03'), job('ci-ok', 'failure', '10:02'), job('thesis', null, null),
  ];
  assert.deepEqual(firstFailure(jobs), { job: 'docs', at: ms('10:04') });
  assert.equal(firstFailure([job('tools', 'success', '10:01'), job('ci-ok', 'failure', '10:02')]), null);
});

test('a manual start counts as one of the waiting job, unless a person or a pulse made it', () => {
  const pulses = [{ updated_at: at('10:15') }];
  assert.equal(byWatcher(run('10:05', 'success', dispatch), pulses), true);
  assert.equal(byWatcher(run('10:14', 'success', dispatch), pulses), false);
  assert.equal(byWatcher(run('10:16', 'success', dispatch), pulses), true, 'after the pulse');
  assert.equal(byWatcher(run('10:05', 'success', { ...dispatch, type: 'User' }), pulses), false);
  assert.equal(byWatcher(run('10:05', 'success'), pulses), false);
});

test('a run answers for those it replaced, a failed one uses them up', () => {
  const list = starts([
    run('10:30', 'success', dispatch), // after the failed one: only the waiting job
    run('10:00', 'cancelled'), run('10:01', 'success', dispatch), // replaced a start by CI
    run('10:10', 'success', dispatch),
    run('10:20', 'cancelled'), run('10:21', 'failure', dispatch),
    run('10:40', 'skipped'), run('10:41', 'success', dispatch),
  ], []);
  assert.deepEqual(list.map((s) => [s.created, s.independent]), [[ms('10:01'), true], [ms('10:10'), false], [ms('10:30'), false], [ms('10:41'), false]]);
});

test('a run that waited in the queue when the job failed counts from the moment it began', async () => {
  const list = [
    { began: ms('09:50'), ended: ms('09:55') },
    { began: ms('10:00'), ended: ms('10:06') }, // was at work already
    { began: ms('10:07'), ended: ms('10:09') },
  ];
  const began = async (r) => r.began;
  assert.equal(await next(ms('10:03'), list, began), ms('10:07'));
  assert.equal(await next(ms('10:08'), list, began), null);
});

test('median and 90th percentile leave out a failure without a later start, but count it', () => {
  const rows = [...Array.from({ length: 10 }, (_, i) => ({ all: i + 1, independent: 2 * (i + 1) })), { all: 3, independent: null }];
  const { all, independent } = summary(rows);
  assert.deepEqual(all, { count: 11, unanswered: 0, median: 5, p90: 9 });
  assert.deepEqual(independent, { count: 10, unanswered: 1, median: 11, p90: 18 });
  assert.equal(percentile([], 0.9), null);
  assert.equal(percentile([4], 0.9), 4);
  assert.deepEqual(summary([]).all, { count: 0, unanswered: 0, median: null, p90: null });
});

test('the failed runs of pull requests in the stretch are measured with and without the waiting job', async () => {
  const pr = { event: 'pull_request' };
  const ci = [run('10:00', 'failure', pr), run('10:00', 'cancelled', pr), run('10:00', 'cancelled', pr), run('10:00', 'failure', { event: 'push' }), run('09:00', 'failure', pr)];
  const orchestrator = [run('10:06', 'success', { ...dispatch, ended: '10:07' }), run('10:12', 'success', { ended: '10:13' })];
  const jobs = new Map([
    [ci[0].id, [job('docs', 'failure', '10:05')]], [ci[1].id, [job('tools', 'failure', '10:10')]], [ci[2].id, [job('tools', 'cancelled', '10:10')]],
    [ci[3].id, [job('docs', 'failure', '10:05')]], [ci[4].id, [job('docs', 'failure', '09:05')]],
    ...orchestrator.map((r) => [r.id, [{ name: 'decide', started_at: r.created_at }]]),
  ]);
  const get = async (path) => {
    const [, one] = path.match(/runs\/(\d+)\/jobs/) ?? [];
    if (one) return { jobs: jobs.get(Number(one)) };
    const runs = path.includes('/ci.yml/') ? ci : path.includes('/orchestrator.yml/') ? orchestrator : [];
    return { total_count: runs.length, workflow_runs: runs };
  };
  const result = await collect({ from: ms('10:00'), to: ms('11:00'), get });
  assert.deepEqual(result.rows.map((r) => [r.run, r.job, r.all, r.independent]), [[ci[0].id, 'docs', 1, 7], [ci[1].id, 'tools', 2, 2]]);
  const text = format(result);
  assert.match(text, /\| docs \| 2026-12-28T10:05:00\.000Z \| 1\.0 \| 7\.0 \|/);
  assert.match(text, /All starts: median 1\.5, 90th percentile 2\.0 minutes over 2 failed runs/);
  assert.match(text, /Without first-failure\.yml: median 4\.5, 90th percentile 7\.0 minutes/);
});
