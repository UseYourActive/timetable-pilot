import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCases, requirementStatus, renderCases, fillResults } from './results.mjs';

const reqs = {
  functional: [{ id: 'ФИ-01' }, { id: 'ФИ-02' }, { id: 'ФИ-03', withdrawn: 'merged' }],
  nonfunctional: [{ id: 'НФИ-01' }],
};
const tc = (id, requirements, status = 'изпълнено') => ({
  id, requirements, status, kind: 'k', preconditions: 'p', input: 'i', steps: 's', expected: 'e', actual: 'a', evidence: ['x'],
});
const yes = () => true;

test('a requirement without test case or reason fails the check', () => {
  const errors = validateCases(reqs, { cases: [tc('ТС-01', ['ФИ-01'])], untested: { 'НФИ-01': 'needs hardware' } }, yes);
  assert.deepEqual(errors, ['ФИ-02: no test case and no reason why it was not tested']);
});

test('withdrawn requirements need nothing; a reason counts as covered', () => {
  const errors = validateCases(reqs, { cases: [tc('ТС-01', ['ФИ-01', 'ФИ-02'])], untested: { 'НФИ-01': 'reason' } }, yes);
  assert.deepEqual(errors, []);
});

test('fields, numbers, statuses, requirements and evidence are checked', () => {
  const bad = { ...tc('TC-1', ['ФИ-09'], 'maybe'), actual: '' };
  const errors = validateCases(reqs, { cases: [bad, tc('ТС-02', ['ФИ-01', 'ФИ-02', 'НФИ-01'])], untested: { 'НФИ-01': '' } }, (p) => p !== 'x');
  assert.ok(errors.includes('TC-1: number does not match ТС-NN'));
  assert.ok(errors.includes('TC-1: missing actual'));
  assert.ok(errors.includes('TC-1: unknown status maybe'));
  assert.ok(errors.includes('TC-1: unknown requirement ФИ-09'));
  assert.ok(errors.includes('ТС-02: evidence x does not exist'));
  assert.ok(errors.includes('НФИ-01: untested needs a reason'));
});

test('a requirement takes the worst status of its cases', () => {
  const cases = { cases: [tc('ТС-01', ['ФИ-01']), tc('ТС-02', ['ФИ-01'], 'частично')] };
  assert.equal(requirementStatus('ФИ-01', cases), 'частично');
  assert.equal(requirementStatus('ФИ-02', cases), 'непроверено');
});

test('the traceability table lists every active requirement once', () => {
  const blocks = renderCases(reqs, { cases: [tc('ТС-01', ['ФИ-01'])], untested: {}, trace: { 'ФИ-01': { decision: 'ADR 0008', component: 'planning' } } });
  const rows = blocks.trace.split('\n').slice(2);
  assert.deepEqual(rows.map((r) => r.split(' | ')[0].slice(2)), ['ФИ-01', 'ФИ-02', 'НФИ-01']);
  assert.match(rows[0], /ADR 0008 \| planning \| ТС-01 \| изпълнено/);
  const { text, found } = fillResults('a\n<!-- results:trace -->\nold\n<!-- /results:trace -->\n', blocks);
  assert.deepEqual(found, ['trace']);
  assert.ok(text.includes('| ФИ-02 |') && !text.includes('old'));
});
