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

