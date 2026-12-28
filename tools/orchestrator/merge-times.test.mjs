import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approvedAt, format, median, waitingTimes } from './merge-times.mjs';

const status = (context, state, at) => ({ context, state, created_at: at });

test('a PR is approved by its newest successful review, whatever came before', () => {
  const statuses = [
    status('agent-review/code-reviewer', 'failure', '2026-12-28T01:00:00Z'),
    status('agent-review/code-reviewer', 'success', '2026-12-28T02:00:00Z'),
    status('agent-review/security-reviewer', 'success', '2026-12-28T02:10:00Z'),
    status('gate-guard', 'success', '2026-12-28T03:00:00Z'),
  ];
  assert.equal(approvedAt(statuses), Date.parse('2026-12-28T02:10:00Z'));
  assert.equal(approvedAt([status('gate-guard', 'success', '2026-12-28T03:00:00Z')]), null, 'no review');
});

test('the median of an odd and an even number of waiting times', () => {
  assert.equal(median([30, 1, 10]), 10);
  assert.equal(median([30, 1, 10, 20]), 15);
  assert.equal(median([]), null);
});

test('the waiting time runs from approval to merge, in whole minutes, and PRs without reviews do not count', () => {
  const result = waitingTimes([
    { number: 1, mergedAt: '2026-12-28T02:40:00Z', statuses: [status('agent-review/code-reviewer', 'success', '2026-12-28T02:10:00Z')] },
    { number: 2, mergedAt: '2026-12-28T02:15:30Z', statuses: [status('agent-review/code-reviewer', 'success', '2026-12-28T02:10:00Z')] },
    { number: 3, mergedAt: '2026-12-28T02:15:00Z', statuses: [] },
  ]);
  assert.deepEqual(result.rows.map((r) => r.minutes), [30, 6, null]);
  assert.equal(result.median, 18);
  assert.match(format(result), /Median: 18 minutes over 2 PRs/);
  assert.match(format(result), /\| #3 \| 2026-12-28T02:15:00Z \| no review \|/);
});
