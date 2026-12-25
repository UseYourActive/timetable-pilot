import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { failureTitle, OWNER_TITLE, remedies, WATCHED } from './unstick.mjs';

const HOUR = 3_600_000;
const NOW = 1000 * HOUR;
const state = (extra = {}) => ({
  now: NOW, updates: [], maintenance: [], leftovers: [], workflows: [], openTitles: new Set(), closedAt: new Map(),
  readyTickets: 1, lastMerge: NOW - HOUR, ...extra,
});
const update = (extra = {}) => ({
  number: 41, createdAt: NOW - 5 * HOUR, conflicting: false, autoMerge: true, checks: 'success',
  analysis: { issue: 70, verdict: 'safe', closed: true }, analysisRunning: false, analysesToday: 1, ...extra,
});
const one = (extra) => remedies(state({ updates: [update(extra)] }))[0];

test('nothing to do when everything moves', () => {
  assert.deepEqual(remedies(state({ updates: [update()] })), []);
});

test('a missing analysis or a lost merge is analysed again, a few times a day, then becomes a ticket', () => {
  assert.equal(one({ analysis: null }).type, 'analyse');
  assert.equal(one({ autoMerge: false }).type, 'analyse');
  assert.equal(one({ analysis: null, analysesToday: 3 }).type, 'ticket');
  assert.equal(one({ analysis: null, analysisRunning: true }), undefined);
  assert.equal(one({ analysis: null, createdAt: NOW - 60_000 }), undefined);
});

test('a safe update with failing checks goes to a builder, but not while Dependabot resolves a conflict', () => {
  assert.deepEqual(one({ checks: 'failure', attempt: 1, run: 5 }), { type: 'rerun', run: 5, name: 'CI of #41' }); // perhaps only the network
  assert.deepEqual(one({ checks: 'failure', attempt: 2, run: 5 }), { type: 'needs-changes', pr: 41, issue: 70 });
  assert.equal(one({ checks: 'failure', conflicting: true }), undefined);
});

test('the PR of an update that a ticket finished is closed, not before', () => {
  const analysis = { issue: 70, verdict: 'needs-changes', closed: true };
  assert.equal(one({ analysis }).type, 'close-pr');
  assert.equal(one({ analysis: { ...analysis, closed: false }, checks: 'failure' }), undefined);
});

test('a failed workflow on main runs again once, then becomes one ticket until it is fixed', () => {
  const run = { id: 5, name: 'Nightly', conclusion: 'failure', attempt: 1, createdAt: NOW - HOUR, url: 'u' };
  const at = (extra, more) => remedies(state({ workflows: [{ ...run, ...extra }], ...more }));
  assert.equal(at({})[0].type, 'rerun');
  assert.equal(at({ attempt: 2 })[0].title, failureTitle('Nightly'));
  assert.deepEqual(at({ attempt: 2 }, { openTitles: new Set([failureTitle('Nightly')]) }), []);
  assert.deepEqual(at({ attempt: 2 }, { closedAt: new Map([[failureTitle('Nightly'), NOW]]) }), []);
  assert.deepEqual(at({ conclusion: 'success' }), []);
});

test('branches of closed PRs are deleted', () => {
  assert.deepEqual(remedies(state({ leftovers: ['dependabot/npm/x'] })), [{ type: 'delete-branch', branch: 'dependabot/npm/x' }]);
});

test('a scheduled PR that keeps failing is closed after a day', () => {
  const pr = { number: 9, checks: 'failure', createdAt: NOW - 25 * HOUR };
  assert.equal(remedies(state({ maintenance: [pr] }))[0].type, 'close-pr');
  assert.deepEqual(remedies(state({ maintenance: [{ ...pr, createdAt: NOW - HOUR }] })), []);
});

test('the owner is asked only when nothing was merged for two days, and once', () => {
  const lastMerge = NOW - 49 * HOUR;
  assert.equal(remedies(state({ lastMerge }))[0].type, 'owner');
  assert.deepEqual(remedies(state({ lastMerge, readyTickets: 0 })), []);
  assert.deepEqual(remedies(state({ lastMerge, openTitles: new Set([OWNER_TITLE]) })), []);
});

test('the watched workflows exist, and the runs of an analysis name their PR', () => {
  for (const file of WATCHED) assert.ok(existsSync(`.github/workflows/${file}`), file);
  assert.match(readFileSync('.github/workflows/dependency-analysis.yml', 'utf8'), /^run-name: .*PR \$\{\{ inputs\.pr \|\| github\.event\.pull_request\.number \}\}$/m);
});

test('the gate guard uses no outside action, so Dependabot never has a reason to change it', () => {
  assert.doesNotMatch(readFileSync('.github/workflows/gate-guard.yml', 'utf8'), /^\s*(?:- )?uses:/m);
});
