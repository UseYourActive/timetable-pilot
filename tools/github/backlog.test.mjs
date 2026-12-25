import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { HISTORY, MILESTONES, TICKETS } from './backlog.mjs';
import { fullPath, historyBody, ordered, refPath, ticketBody } from './bootstrap.mjs';
import { DETAILS, HISTORY_DETAILS } from './details.mjs';
import { dependencies } from '../orchestrator/decide.mjs';

test('every ticket is complete and its role exists', () => {
  assert.equal(new Set(TICKETS.map((x) => x.key)).size, TICKETS.length);
  assert.equal(new Set([...TICKETS, ...HISTORY].map((x) => x.title)).size, TICKETS.length + HISTORY.length);
  for (const x of TICKETS) {
    assert.ok(x.criteria.length >= 2, x.key);
    assert.ok(MILESTONES[x.milestone], x.key);
    assert.ok(x.role === null || existsSync(`agents/roles/${x.role}.md`), x.role);
  }
});

test('dependencies come first and are readable by the orchestrator', () => {
  const order = ordered(TICKETS);
  const numbers = new Map(order.map((x, i) => [x.key, i + 1]));
  for (const x of order) {
    assert.ok(x.deps.every((d) => numbers.get(d) < numbers.get(x.key)), x.key);
    assert.deepEqual(dependencies(ticketBody(x, numbers)), x.deps.map((d) => numbers.get(d)));
  }
});

test('the annotation features that are still open are all covered', () => {
  const text = TICKETS.map((x) => x.goal).join(' ');
  for (const id of ['F2', 'F3', 'F6', 'F8', 'F9', 'F10', 'F11', 'F12', 'F14', 'F15']) assert.match(text, new RegExp(`\\b${id}\\b`), id);
});

test('every ticket has enough detail to build from', () => {
  assert.deepEqual(Object.keys(DETAILS).sort(), TICKETS.map((x) => x.key).sort());
  const numbers = new Map(TICKETS.map((x, i) => [x.key, i + 1]));
  const later = new Set(['compose.yaml', 'README.md']); // created by an earlier ticket
  for (const x of TICKETS) {
    const details = DETAILS[x.key];
    const body = ticketBody(x, numbers);
    for (const section of ['Goal', 'Why', 'Current state', 'In scope', 'Out of scope', 'Suggested steps', 'Acceptance criteria', 'Tests', 'Where to look', 'References']) {
      assert.match(body, new RegExp(`^## ${section}\\n\\S`, 'm'), `${x.key}: ${section}`);
    }
    assert.ok(x.goal.length > 60, `${x.key}: the goal says too little`);
    assert.ok(body.length > 1500, `${x.key} is too thin`);
    assert.ok(details.scope.length >= 2 && details.steps.length >= 3 && details.tests.length >= 1, x.key);
    for (const f of details.files) assert.ok(later.has(f) || existsSync(fullPath(f)), `${x.key}: ${f}`);
    for (const ref of details.refs) assert.ok(existsSync(refPath(ref)), `${x.key}: ${ref}`);
  }
});

test('history tickets say what was done', () => {
  assert.equal(HISTORY_DETAILS.length, HISTORY.length);
  HISTORY.forEach((x, i) => assert.ok(HISTORY_DETAILS[i].length >= 3 && historyBody(x, i).includes(x.commits[0]), x.title));
});
