import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { HISTORY, MILESTONES, TICKETS } from './backlog.mjs';
import { ordered, ticketBody } from './bootstrap.mjs';
import { dependencies } from '../orchestrator/decide.mjs';

test('every ticket is complete and its role exists', () => {
  assert.equal(new Set(TICKETS.map((x) => x.key)).size, TICKETS.length);
  assert.equal(new Set([...TICKETS, ...HISTORY].map((x) => x.title)).size, TICKETS.length + HISTORY.length);
  for (const x of TICKETS) {
    assert.ok(x.criteria.length >= 2, x.key);
    assert.ok(MILESTONES[x.milestone], x.key);
    assert.ok(existsSync(`agents/roles/${x.role}.md`), x.role);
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
