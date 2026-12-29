import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCases, requirementStatus, renderCases, fillResults, niceAxis, percent, hardMatches } from './results.mjs';
import { readFileSync } from 'node:fs';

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

test('axis steps are round numbers, so a grid line never sits at 12.5 labelled 13', () => {
  assert.deepEqual(niceAxis(45), { max: 50, step: 10 });
  assert.deepEqual(niceAxis(100), { max: 100, step: 20 });
  assert.deepEqual(niceAxis(4123), { max: 5000, step: 1000 });
  assert.deepEqual(niceAxis(3), { max: 3, step: 1 });
  for (const v of [1, 7, 29, 45, 256, 871, 1900, 3517, 18722]) {
    const { max, step } = niceAxis(v);
    assert.ok(max >= v && max / step <= 5 && Number.isInteger(step), `${v}: ${max}/${step}`);
  }
});

test('percent keeps one decimal', () => {
  assert.equal(percent(1251, 1559), 80.2);
  assert.equal(percent(30, 30), 100);
});

test('ТС-01 quotes the stored benchmark runs and is met only with 0 hard at every seed', () => {
  const load = (path) => JSON.parse(readFileSync(new URL(`../../thesis/${path}`, import.meta.url), 'utf8'));
  const [first, second] = [1, 2].map((n) => load(`data/5-benchmark-sample-${n}.json`).runs);
  const scores = (runs) => runs.map((r) => r.score);
  const tc01 = load('test-cases.json').cases.find((c) => c.id === 'ТС-01');
  for (const score of scores(first)) assert.ok(tc01.actual.includes(score.replaceAll('-', '−')), score);
  const met = first.every((r) => r.hard === 0) && scores(first).join() === scores(second).join();
  assert.equal(tc01.status === 'изпълнено', met);
});

test('hard matches of the stored whole-university runs agree with the per-rule count of OfficialScoreRun', () => {
  const m = JSON.parse(readFileSync(new URL('../../thesis/data/5-measurements.json', import.meta.url), 'utf8'));
  const counts = (variant) => m.university.runs.filter((r) => r.variant === variant).map(hardMatches);
  assert.deepEqual(counts('previous'), [24, 24, 25]);
  assert.deepEqual(counts('current'), [13, 13, 13]);
  const seed0 = m.university.runs.find((r) => r.seed === 0 && r.variant === 'current');
  const perRule = m.official.rules.filter((r) => r.level === 'hard').reduce((a, r) => a + r.generated, 0);
  assert.equal(hardMatches(seed0), perRule);
});
