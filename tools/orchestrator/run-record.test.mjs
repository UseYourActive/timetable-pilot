import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatSummary, median, recordOf, recordPath, summarise, usageOf } from './run-record.mjs';

const log = (result, extra = []) => JSON.stringify([
  { type: 'system', subtype: 'init', model: 'model-a' },
  ...extra,
  {
    type: 'result', subtype: 'success', num_turns: 12, duration_ms: 600_000, total_cost_usd: 1.5,
    usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200 },
    result,
  },
]);

const base = {
  role: 'backend-developer', issue: '93', pr: '', reason: 'start', mode: 'build', runId: '42', attempt: '1',
  startedAt: '2026-12-20T10:00:00Z', finishedAt: '2026-12-20T10:40:00Z', planOutcome: 'success', backupOutcome: 'skipped',
};

test('a full log gives turns, tokens and model time', () => {
  const usage = usageOf(log('ok'));
  assert.equal(usage.turns, 12);
  assert.equal(usage.modelMs, 600_000);
  assert.deepEqual(usage.tokens, { input: 100, output: 50, cacheRead: 1000, cacheWrite: 200, total: 1350 });
  assert.equal(usage.model, 'model-a');
  assert.equal(usage.noCapacity, false);
});

test('a missing or broken log gives a record with unknown values, not an error', () => {
  for (const logs of [[], [''], ['{not json'], ['[]'], ['[{"type":"result"}]'], [null, undefined]]) {
    const r = recordOf({ ...base, logs, planOutcome: 'failure', result: null, startedAt: undefined });
    assert.equal(r.turns, null);
    assert.equal(r.tokens, null);
    assert.equal(r.durationMs, null);
    assert.equal(r.startedAt, null);
    assert.equal(r.result, 'crashed');
    assert.equal(r.role, 'backend-developer');
  }
  assert.deepEqual(usageOf(undefined).turns, null);
});

test('the record names role, ticket, reason, duration, turns, tokens and result', () => {
  const r = recordOf({ ...base, logs: [log('ok')], result: { done: true }, changed: true });
  assert.equal(r.role, 'backend-developer');
  assert.equal(r.issue, 93);
  assert.equal(r.pr, null);
  assert.equal(r.reason, 'start');
  assert.equal(r.durationMs, 40 * 60_000);
  assert.equal(r.turns, 12);
  assert.equal(r.tokens.total, 1350);
  assert.equal(r.key, 'plan');
  assert.equal(r.result, 'done');
  assert.equal(recordPath(r), 'runs/2026-12-20/42-1.json');
});

test('plan and backup key logs add up', () => {
  const limit = JSON.stringify([{ type: 'result', is_error: true, num_turns: 3, result: "You've hit your session limit" }]);
  const r = recordOf({ ...base, logs: [limit, log('ok')], planOutcome: 'failure', backupOutcome: 'success', result: { done: true }, changed: true });
  assert.equal(r.turns, 15);
  assert.equal(r.tokens.total, 1350);
  assert.equal(r.key, 'backup');
});

test('how runs end: finished, out of tokens, crashed, changed nothing', () => {
  const limit = JSON.stringify([{ type: 'result', is_error: true, result: 'Claude usage limit reached' }]);
  const end = (extra) => recordOf({ ...base, ...extra }).result;
  assert.equal(end({ result: { done: true }, changed: false }), 'done');
  assert.equal(end({ result: { done: false }, changed: true }), 'unfinished');
  assert.equal(end({ result: { done: false }, changed: false }), 'no-change');
  assert.equal(end({ result: null, planOutcome: 'failure', logs: [limit] }), 'out-of-tokens');
  assert.equal(end({ result: null, planOutcome: 'failure', logs: [log('error')] }), 'crashed');
  assert.equal(end({ result: null, planOutcome: 'cancelled' }), 'crashed');
  assert.equal(end({ mode: 'review', result: { approve: false } }), 'changes-requested');
  assert.equal(end({ mode: 'review', result: { approve: true } }), 'approved');
  assert.equal(end({ mode: 'ideas', result: { ideas: [] } }), 'done');
  assert.equal(end({ result: null, rehearsal: true }), 'rehearsal');
});

test('median', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, null, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('summary of runs that finished, ran out of tokens, crashed or changed nothing', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const at = (day, extra) => ({ role: 'backend-developer', reason: 'start', finishedAt: `2026-12-${day}T10:00:00Z`, durationMs: 60_000, tokens: { total: 10 }, ...extra });
  const records = [
    at(24, { result: 'done', durationMs: 10 * 60_000 }),
    at(24, { result: 'out-of-tokens', durationMs: 50 * 60_000 }),
    at(23, { result: 'unfinished', reason: 'resume', durationMs: 20 * 60_000 }),
    at(23, { result: 'crashed', durationMs: null, tokens: null }),
    at(22, { result: 'no-change', durationMs: 5 * 60_000 }),
    at(21, { result: 'done', reason: 'changes-requested', durationMs: 30 * 60_000 }),
    at(10, { result: 'done' }), // older than 7 days
    at(24, { result: 'rehearsal' }), // never counted
    at(24, { role: 'code-reviewer', reason: 'review-needed', result: 'changes-requested', durationMs: 4 * 60_000 }),
    null,
    { role: 'x' }, // no time: skipped
  ];
  const rows = summarise(records, { now });
  assert.deepEqual(rows.map((r) => r.role), ['backend-developer', 'code-reviewer']);
  const [dev, reviewer] = rows;
  assert.equal(dev.runs, 6);
  assert.equal(dev.medianDurationMs, 20 * 60_000);
  assert.equal(dev.firstAttempts, 4);
  assert.equal(dev.firstAttemptFinished, 0.25);
  assert.equal(dev.rework, 1);
  assert.equal(dev.tokens, 50);
  assert.deepEqual(dev.results, { done: 2, 'out-of-tokens': 1, unfinished: 1, crashed: 1, 'no-change': 1 });
  assert.equal(reviewer.firstAttemptFinished, 1);

  const text = formatSummary(rows);
  assert.match(text, /\| backend-developer \| 6 \| 20\.0 min \| 25 % \(4\) \| 1 \| 50 \|/);
  assert.match(text, /crashed 1, done 2, no-change 1, out-of-tokens 1, unfinished 1/);
  assert.equal(formatSummary([]), 'No agent runs recorded in the last 7 days.');
});

test('the record keeps the time per phase, failed and repeated commands; a broken log leaves them empty', () => {
  const step = (key, name, input, failed = false) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: key, name, input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: key, is_error: failed }] } },
  ];
  const steps = [...step('a', 'Read', { file_path: 'a.md' }), ...step('b', 'Bash', { command: 'node --test x' }, true), ...step('c', 'Bash', { command: 'node --test x' })];
  const r = recordOf({ ...base, modelStartedAt: '2026-12-20T10:10:00Z', logs: [log('ok', steps)], result: { done: true }, changed: true });
  assert.deepEqual(r.phasesMs, { preparation: 600_000, reading: 200_000, changing: 0, checking: 400_000, handingIn: 20 * 60_000 });
  assert.equal(r.failedCommands, 1);
  assert.equal(r.repeatedCommands, 1);
  assert.equal(r.timelineEstimated, true);
  const broken = recordOf({ ...base, logs: ['{not json'], result: null, planOutcome: 'failure' });
  assert.equal(broken.failedCommands, 0);
  assert.equal(broken.phasesMs.reading, null);
});

test('the summary shows per role which phase takes most time', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const run = (role, phasesMs, extra = {}) => ({ role, reason: 'start', result: 'done', finishedAt: '2026-12-24T10:00:00Z', durationMs: 1, phasesMs, failedCommands: 2, repeatedCommands: 1, ...extra });
  const rows = summarise([
    run('backend-developer', { preparation: 1, reading: 10, changing: 5, checking: 30, handingIn: 4 }),
    run('backend-developer', { preparation: 1, reading: 20, changing: 5, checking: 1, handingIn: 4 }),
    run('code-reviewer', { preparation: 5, reading: 50, changing: 0, checking: 10, handingIn: 5 }),
    run('old-record', undefined, { failedCommands: undefined, repeatedCommands: undefined }),
  ], { now });
  const by = Object.fromEntries(rows.map((r) => [r.role, r]));
  assert.equal(by['backend-developer'].slowestPhase, 'checking');
  assert.equal(by['backend-developer'].phasesMs.reading, 30);
  assert.equal(by['backend-developer'].failedCommands, 4);
  assert.equal(by['backend-developer'].repeatedCommands, 2);
  assert.equal(by['code-reviewer'].slowestPhase, 'reading');
  assert.equal(by['old-record'].slowestPhase, null);
  assert.equal(by['old-record'].failedCommands, null);
  const text = formatSummary(rows);
  assert.match(text, /Most time in \| Failed commands \| Repeated commands \|/);
  assert.match(text, /\| backend-developer \|.*\| checking \(38 %\) \| 4 \| 2 \|/);
  assert.match(text, /\| code-reviewer \|.*\| reading \(71 %\) \| 2 \| 1 \|/);
  assert.match(text, /\| old-record \|.*\| \? \| \? \| \? \|/);
});
