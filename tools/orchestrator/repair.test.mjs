import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hanging, healthOf } from './health.mjs';
import { needsAgent, summary, ticketBody } from './repair.mjs';

const NOW = Date.parse('2026-12-28T22:17:00Z');
const run = (minutes, conclusion = 'success', status = 'completed') => ({
  id: minutes, name: 'x', status, conclusion: status === 'completed' ? conclusion : null, created_at: new Date(NOW - minutes * 60_000).toISOString(),
});
const running = (extra = {}) => ({
  pulse: [run(5, null, 'waiting'), run(20)], orchestrator: [run(2), run(17)], main: [run(60)], agents: [run(1, null, 'in_progress'), run(9)], ...extra,
});
const ids = (runs) => healthOf(runs, NOW).findings.map((f) => f.id);

test('while everything runs, nothing is found', () => {
  assert.deepEqual(healthOf(running(), NOW), { level: 'ok', findings: [] });
});

test('the standstill of 2026-12-28 is seen', () => {
  const runs = running({ pulse: [run(310, 'failure'), run(326)], orchestrator: [284, 286, 289].map((m) => run(m, 'failure')), agents: [run(300, 'failure'), run(303)] });
  assert.equal(healthOf(runs, NOW).level, 'stopped');
  assert.deepEqual(ids(runs), ['pulse-stopped', 'orchestrator-fails', 'agents-quiet']);
});

test('a cancelled run says nothing, and one failure is no standstill', () => {
  assert.deepEqual(ids(running({ orchestrator: [run(1, 'cancelled'), run(2, 'failure'), run(3, 'cancelled'), run(12)] })), []);
  assert.deepEqual(ids(running({ orchestrator: [run(90)] })), ['orchestrator-silent']);
});

test('between two beats of the clock there is no alarm, but runs that hang are found and cancelled', () => {
  assert.deepEqual(ids(running({ pulse: [run(16)] })), []);
  const hung = running({ pulse: [run(200, null, 'in_progress')], orchestrator: [run(30, null, 'in_progress'), run(31)] });
  assert.deepEqual(ids(hung), ['pulse-hangs', 'orchestrator-hangs']);
  assert.deepEqual(hanging(hung, NOW).map((r) => r.id), [200, 30]);
  assert.deepEqual(hanging(running(), NOW), []);
});

test('a red main and quiet agents are only a warning; five crashes in a row are not', () => {
  assert.equal(healthOf(running({ main: [run(3, 'cancelled'), run(9, 'failure')] }), NOW).level, 'warning');
  assert.equal(healthOf(running({ agents: [run(200)] }), NOW).level, 'warning');
  assert.deepEqual(ids(running({ agents: [1, 2, 3, 4, 5].map((m) => run(m, 'failure')) })), ['agents-crash']);
});

test('an agent is sent only when it did not help, or the owner says what is wrong', () => {
  const before = { findings: [] };
  assert.equal(needsAgent({ problem: '', works: true, before }), false);
  assert.equal(needsAgent({ problem: '', works: false, before }), true);
  assert.equal(needsAgent({ problem: 'PRs are not merged', works: true, before }), true);
});

test('the ticket quotes every line of the owner, and the summary says plainly how it ended', () => {
  const health = healthOf(running({ main: [run(9, 'failure')] }), NOW);
  assert.match(ticketBody({ problem: 'one\n## two', before: health, after: health, run: 'url' }), /> one\n> ## two\n/);
  const say = (extra) => summary({ before: health, after: health, done: ['x'], works: true, ticket: null, on: true, ...extra });
  assert.match(say(), /^# It works again\n[\s\S]*Still to watch/);
  assert.match(say({ works: false, ticket: 9 }), /^# Not repaired yet\n[\s\S]*#9/);
  assert.match(say({ on: false }), /^# The agents are switched off\n/);
});

test('the browser can load the rules, and the text of the owner never becomes part of a script', () => {
  assert.doesNotMatch(readFileSync(new URL('./health.mjs', import.meta.url), 'utf8'), /^import /m);
  const yaml = readFileSync('.github/workflows/repair.yml', 'utf8');
  assert.match(yaml, /PROBLEM: \$\{\{ inputs\.problem \}\}/);
  for (const line of yaml.split('\n').filter((l) => /^\s+(- )?run:/.test(l))) assert.doesNotMatch(line, /inputs/);
});
