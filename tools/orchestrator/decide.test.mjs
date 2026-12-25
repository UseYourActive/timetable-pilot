import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, dependencies, issueOfBranch, requiredReviews } from './decide.mjs';

const NOW = 10_000_000;
const issue = (number, labels = ['agent:ready'], extra = {}) => ({
  number, labels, body: '', milestone: 1, updatedAt: 0, trusted: true, ...extra,
});
const pr = (extra = {}) => ({
  number: 50, branch: 'feature/7-login', checks: 'success', files: ['docs/a.md'], reviews: {},
  sameFailureCount: 0, conflicting: false, behind: false, ...extra,
});
const state = (extra = {}) => ({
  enabled: true, agentRunning: false, now: NOW, issues: [], prs: [], closedIssues: new Set(), ...extra,
});

test('does nothing when switched off, busy or idle', () => {
  const issues = [issue(1)];
  assert.equal(decide(state({ issues, enabled: false })), null);
  assert.equal(decide(state({ issues, agentRunning: true })), null);
  assert.equal(decide(state()), null);
});

test('starts the most urgent ready ticket whose dependencies are closed', () => {
  const issues = [
    issue(1, ['agent:ready', 'P2']),
    issue(2, ['agent:ready', 'P0'], { body: 'Depends on: #9' }),
    issue(3, ['agent:ready', 'P1', 'role:frontend-developer']),
    issue(4, ['P0']),
  ];
  assert.deepEqual(decide(state({ issues })), {
    type: 'run', role: 'frontend-developer', issue: 3, pr: null, reason: 'start',
  });
  assert.equal(decide(state({ issues, closedIssues: new Set([9]) })).issue, 2);
});

test('a failing PR goes back to its builder, then to the debugger, and never gives up', () => {
  const issues = [issue(7, ['agent:working', 'role:solver-engineer'])];
  const at = (sameFailureCount) => decide(state({ issues, prs: [pr({ checks: 'failure', sameFailureCount })] }));
  assert.equal(at(0).role, 'solver-engineer');
  assert.equal(at(1).role, 'solver-engineer');
  assert.equal(at(2).role, 'debugger');
  assert.equal(at(500).role, 'debugger');
});

test('waits for pending checks and starts no second ticket meanwhile', () => {
  const issues = [issue(7, ['agent:working']), issue(8)];
  assert.equal(decide(state({ issues, prs: [pr({ checks: 'pending' })] })), null);
});

test('reviews, returns requested changes, updates and merges', () => {
  const issues = [issue(7, ['agent:working'])];
  const next = (extra) => decide(state({ issues, prs: [pr(extra)] }));
  assert.equal(next({}).role, 'code-reviewer');
  assert.equal(next({ reviews: { 'code-reviewer': 'failure' } }).reason, 'changes-requested');
  const reviews = { 'code-reviewer': 'success' };
  assert.equal(next({ reviews, behind: true }).type, 'update-branch');
  assert.deepEqual(next({ reviews }), { type: 'merge', pr: 50, issue: 7 });
});

test('conflicts are fixed before anything else on the PR', () => {
  const action = decide(state({ issues: [issue(7)], prs: [pr({ conflicting: true, checks: 'pending' })] }));
  assert.equal(action.reason, 'merge-conflict');
});

test('a ticket out of tokens rests, then resumes', () => {
  const at = (updatedAt) => decide(state({ issues: [issue(7, ['agent:waiting'], { updatedAt })] }));
  assert.equal(at(NOW - 60_000), null);
  assert.equal(at(NOW - 31 * 60_000).reason, 'resume');
});

test('only trusted ideas become tickets', () => {
  assert.equal(decide(state({ issues: [issue(1, ['idea'], { trusted: false })] })), null);
  assert.equal(decide(state({ issues: [issue(1, ['idea'])] })).role, 'ticket-writer');
});

test('ignores PRs from branches that are not tickets', () => {
  assert.equal(decide(state({ prs: [pr({ branch: 'dependabot/npm/x' })] })), null);
});

test('PRs of scheduled agents are reviewed and merged too', () => {
  const own = { branch: 'maintenance/docs-keeper-2027-01-04' };
  assert.equal(decide(state({ prs: [pr(own)] })).role, 'code-reviewer');
  const reviews = { 'code-reviewer': 'success' };
  assert.deepEqual(decide(state({ prs: [pr({ ...own, reviews })] })), { type: 'merge', pr: 50, issue: null });
});

test('risky and visual changes need extra reviews', () => {
  assert.deepEqual(requiredReviews(['docs/a.md']), ['code-reviewer']);
  assert.deepEqual(requiredReviews(['.github/workflows/ci.yml']), ['code-reviewer', 'security-reviewer']);
  assert.deepEqual(requiredReviews(['frontend/src/App.tsx']), ['code-reviewer', 'ui-tester']);
  assert.deepEqual(requiredReviews(['frontend/src/App.test.tsx']), ['code-reviewer']);
});

test('parses branches and dependencies', () => {
  assert.equal(issueOfBranch('feature/12-x'), 12);
  assert.equal(issueOfBranch('main'), null);
  assert.deepEqual(dependencies('Text #3\nDepends on: #1, #2'), [1, 2]);
});

test('a proposed idea is judged first, and only an accepted one gets tickets', () => {
  const action = (labels, extra) => decide(state({ issues: [issue(1, labels, extra)] }));
  assert.deepEqual([action(['idea:proposed']).role, action(['idea:proposed']).reason], ['idea-judge', 'judge']);
  assert.equal(action(['idea:proposed'], { trusted: false }), null);
  assert.equal(action(['idea', 'improvement']).role, 'ticket-writer');
});

test('an interrupted idea goes back to its own role, not to a developer', () => {
  const at = (label) => decide(state({ issues: [issue(1, [label, 'agent:waiting'])] }));
  assert.deepEqual([at('idea').role, at('idea').reason], ['ticket-writer', 'idea']);
  assert.deepEqual([at('idea:proposed').role, at('idea:proposed').reason], ['idea-judge', 'judge']);
});

test('a PR that fails for more than a day pauses between attempts and lets other tickets go on', () => {
  const HOUR = 3_600_000;
  const now = 1000 * HOUR;
  const at = (age, touched, extra) => decide(state({
    now,
    issues: [issue(7, ['agent:working'], { updatedAt: now - touched * HOUR }), issue(8)],
    prs: [pr({ checks: 'failure', createdAt: now - age * HOUR, updatedAt: now - touched * HOUR, ...extra })],
  }));
  assert.equal(at(2, 1).issue, 7);
  assert.equal(at(30, 1).issue, 8);
  assert.equal(at(30, 4).issue, 7);
  assert.equal(at(30, 1, { checks: 'success' }).role, 'code-reviewer');
});
