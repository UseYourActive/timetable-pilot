import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as epics from './epics.mjs';
import * as security from './security-tickets.mjs';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const HOUR = 3_600_000;
const alert = (number, extra = {}) => ({ number, rule: 'js/bad-tag-filter', name: 'Bad HTML filtering regexp', severity: 'high', file: 'tools/a.mjs', line: 4, message: 'm', url: 'u', ...extra });
const tickets = (alerts, earlier = []) => security.plan({ now: NOW, alerts, tickets: earlier });

test('alerts of one rule become one ticket; every rule gets its own, the most serious first', () => {
  const planned = tickets([alert(1, { rule: 'js/minor', severity: 'medium' }), alert(2), alert(4), alert(5, { rule: 'js/worst', severity: 'critical', file: 'frontend/src/A.tsx' })]);
  assert.deepEqual(planned.map((t) => [t.labels[2], security.alertsOf(t.body)]), [['P0', [5]], ['P1', [2, 4]], ['P2', [1]]]);
  assert.ok(planned[0].labels.includes('role:frontend-developer'));
  assert.ok(planned[1].labels.includes('agent:ready'));
});

test('an alert gets a second ticket only when it is still open a day after the first was closed', () => {
  const [{ body }] = tickets([alert(2)]);
  assert.deepEqual(tickets([alert(2)], [{ state: 'open', body }]), []);
  assert.deepEqual(tickets([alert(2)], [{ state: 'closed', body, closedAt: NOW - HOUR }]), []);
  assert.equal(tickets([alert(2)], [{ state: 'closed', body, closedAt: NOW - 25 * HOUR }]).length, 1);
});

const issue = (number, extra = {}) => ({ number, id: number * 10, title: `t${number}`, state: 'open', labels: [], milestone: null, body: '', ...extra });
const epicOf = (extra) => epics.epicTitleOf(issue(1000, extra));

test('label and title decide before the milestone', () => {
  assert.equal(epicOf({ labels: ['security'], milestone: 'M4 Exams' }), 'Epic: code quality and security');
  assert.equal(epicOf({ title: '[deps] jsdom' }), 'Epic: dependency updates');
  assert.equal(epicOf({ milestone: 'M4 Exams' }), 'Epic: exam schedules');
  assert.equal(epics.epicTitleOf(issue(52, { milestone: 'M1 Annotation architecture' })), 'Epic: timetables that are measurably good and fast');
  assert.equal(epicOf({}), null);
});

test('tickets without an epic are linked once; the choice of the ticket writer stays', () => {
  const exams = issue(200, { title: 'Epic: exam schedules', labels: ['epic'], state: 'closed' });
  const own = issue(201, { title: 'Epic: messages', labels: ['epic'] });
  const issues = [exams, own, issue(1, { milestone: 'M4 Exams' }), issue(2, { milestone: 'M4 Exams' }), issue(3), issue(4, { labels: ['idea'] })];
  const found = epics.plan({ now: NOW, issues, children: new Map([[200, []], [201, [2]]]) });
  assert.deepEqual(found.link, [{ epic: 200, issue: 1, id: 10, reopen: true }]);
  assert.deepEqual(found.orphans, [3]);
  assert.equal(found.create.length, epics.EPICS.length - 1);
});

test('an epic closes a day after its last ticket, a standing one never, an empty one never', () => {
  const closed = (number, hours) => issue(number, { state: 'closed', closedAt: NOW - hours * HOUR });
  const epic = (number, body = '') => issue(number, { title: `Epic: ${number}`, labels: ['epic'], body });
  const issues = [epic(100), epic(101), epic(102, epics.STANDING), epic(103), epic(104), closed(1, 30), closed(2, 2), closed(3, 30), issue(4)];
  const children = new Map([[100, [1]], [101, [2]], [102, [3]], [103, []], [104, [4]]]);
  assert.deepEqual(epics.plan({ now: NOW, issues, children }).close, [100]);
});

test('every epic gives the whole picture, and the files it links exist', () => {
  for (const e of epics.EPICS) {
    const body = epics.epicBody(e, 'o/r');
    assert.deepEqual(epics.gaps(body), [], e.title);
    assert.equal(body.includes(epics.STANDING), Boolean(e.standing), e.title);
    for (const [, path] of body.matchAll(/o\/r\/blob\/main\/([^)#]+)/g)) assert.ok(existsSync(path), `${e.title}: ${path}`);
    assert.ok(!body.includes('{main}'));
  }
});

test('an epic with only a goal is incomplete', () => {
  assert.equal(epics.gaps('## Goal\nx').length, epics.SECTIONS.length - 1);
  const short = epics.SECTIONS.map((s) => `## ${s}\nshort`).join('\n\n');
  assert.deepEqual(epics.gaps(short), ['The whole picture: 1 words, at least 50']);
  assert.equal(epics.gaps(null).length, epics.SECTIONS.length);
});

test('the template and the form ask for the same sections', () => {
  const template = readFileSync('docs/templates/epic.md', 'utf8');
  assert.deepEqual([...template.matchAll(/^## (.+?)\r?$/gm)].map((m) => m[1]), epics.SECTIONS);
  const form = readFileSync('.github/ISSUE_TEMPLATE/epic.yml', 'utf8');
  assert.deepEqual([...form.matchAll(/^ {6}label: "(.+)"\r?$/gm)].map((m) => m[1]), epics.SECTIONS);
});
