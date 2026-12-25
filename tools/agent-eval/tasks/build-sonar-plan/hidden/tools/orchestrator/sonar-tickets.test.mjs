import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromSonar, keysOf, MAX_OPEN, MAX_PER_TICKET, plan } from './sonar-tickets.mjs';

let next = 0;
const finding = (extra = {}) => ({
  key: `k${++next}`, rule: 'java:S1192', severity: 'MEDIUM', file: 'timetable-app/src/main/java/A.java', line: 3, message: 'Define a constant', ...extra,
});

test('findings of one rule become one ticket, listed with file and line', () => {
  const [ticket, ...rest] = plan({ findings: [finding({ line: 9 }), finding({ line: 4 })], tickets: [] });
  assert.equal(rest.length, 0);
  assert.match(ticket.title, /java:S1192/);
  assert.ok(ticket.body.indexOf('A.java:4') < ticket.body.indexOf('A.java:9'));
  assert.deepEqual(ticket.labels, ['sonarqube', 'type:bug', 'P2', 'role:backend-developer', 'agent:ready']);
});

test('the most serious first', () => {
  const titles = plan({
    findings: [
      finding({ rule: 'java:LOW', severity: 'LOW' }), finding({ rule: 'java:LOW', severity: 'LOW' }),
      finding({ rule: 'java:BLOCK', severity: 'BLOCKER' }),
      finding({ rule: 'java:MID', severity: 'MEDIUM' }),
      finding({ rule: 'java:HIGH', severity: 'HIGH' }),
    ],
    tickets: [],
  }).map((t) => t.title.match(/rule (\S+):/)[1]);
  assert.deepEqual(titles, ['java:BLOCK', 'java:HIGH', 'java:MID']);
});

test('never more than three open', () => {
  const findings = ['a', 'b', 'c', 'd', 'e'].map((rule) => finding({ rule }));
  assert.equal(MAX_OPEN, 3);
  assert.equal(plan({ findings, tickets: [] }).length, 3);
  assert.equal(plan({ findings, tickets: [{ state: 'open', body: '' }, { state: 'closed', body: '' }] }).length, 2);
  assert.deepEqual(plan({ findings, tickets: [1, 2, 3].map(() => ({ state: 'open', body: '' })) }), []);
});

test('no finding twice, whether its ticket is open or closed', () => {
  const a = finding();
  const b = finding({ rule: 'java:S100' });
  const [first] = plan({ findings: [a], tickets: [] });
  assert.deepEqual(keysOf(first.body), [a.key]);
  assert.deepEqual(plan({ findings: [a], tickets: [{ state: 'closed', body: first.body }] }), []);
  const again = plan({ findings: [a, b], tickets: [{ state: 'open', body: first.body }] });
  assert.equal(again.length, 1);
  assert.deepEqual(keysOf(again[0].body), [b.key]);
});

test('client findings go to the frontend developer, large groups are split', () => {
  const client = plan({ findings: [finding({ rule: 'typescript:S6481', file: 'frontend/src/App.tsx' })], tickets: [] })[0];
  assert.ok(client.labels.includes('role:frontend-developer'));
  assert.match(client.title, /in the client/);
  const many = Array.from({ length: MAX_PER_TICKET + 1 }, () => finding());
  const split = plan({ findings: many, tickets: [] });
  assert.deepEqual(split.map((t) => keysOf(t.body).length), [MAX_PER_TICKET, 1]);
});

test('a finding from SonarQube Cloud keeps its most serious impact and a path from the repository root', () => {
  const issue = {
    key: 'X', rule: 'java:S2', severity: 'MINOR', component: 'proj:timetable-app/src/B.java', line: 7, message: 'm',
    impacts: [{ softwareQuality: 'MAINTAINABILITY', severity: 'LOW' }, { softwareQuality: 'RELIABILITY', severity: 'HIGH' }],
  };
  assert.deepEqual(fromSonar(issue, 'proj'), { key: 'X', rule: 'java:S2', severity: 'HIGH', line: 7, file: 'timetable-app/src/B.java', message: 'm' });
  assert.equal(fromSonar({ ...issue, impacts: undefined }, 'proj').severity, 'MINOR');
});
