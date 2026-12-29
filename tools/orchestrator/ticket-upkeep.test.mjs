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

test('a repaired Scorecard alert gets no second ticket before Scorecard has looked at main again (#839)', () => {
  // #467 was closed after the only scan, and a day later #839 asked for the same repair again.
  const pinned = alert(28, { tool: security.SCORECARD, rule: 'PinnedDependenciesID', severity: 'medium', file: 'frontend/Dockerfile' });
  const [{ body }] = tickets([pinned]);
  const closed = { state: 'closed', body, closedAt: NOW - 48 * HOUR };
  const after = (scannedAt, a = pinned) => security.plan({ now: NOW, alerts: [a], tickets: [closed], scannedAt }).length;
  assert.equal(after(NOW - 50 * HOUR), 0, 'the scan is older than the repair');
  assert.equal(after(NOW - HOUR), 1, 'a scan after the repair still finds it');
  assert.equal(after(NOW - 50 * HOUR, alert(28)), 1, 'CodeQL looks at main after each merge and does not wait');
});

test('low alerts of the extended rules get P3, after all others, and at most three are open at once', () => {
  const low = (n, severity) => alert(n, { rule: `js/low-${n}`, severity });
  const planned = tickets([low(1, 'low'), low(2, 'note'), low(3, 'recommendation'), low(4, 'low'), alert(9)]);
  assert.deepEqual(planned.map((t) => t.labels[2]), ['P1', 'P3', 'P3', 'P3']);
  assert.equal(security.LOW_OPEN, 3);
  const open = { state: 'open', body: '<!-- code-scanning:99 -->', labels: ['security', 'P3'] };
  assert.deepEqual(tickets([low(1, 'low'), low(2, 'low')], [open, open]).map((t) => security.alertsOf(t.body)), [[1]]);
  assert.deepEqual(tickets([low(1, 'low'), alert(9)], [open, open, open]).map((t) => t.labels[2]), ['P1']);
  assert.equal(tickets([low(1, 'low')], [{ ...open, state: 'closed', closedAt: NOW - 25 * HOUR }]).length, 1);
});

test('Scorecard alerts become tickets like those of CodeQL, except the checks we decided against (#332)', () => {
  const card = (number, rule, severity = 'high') => alert(number, { tool: security.SCORECARD, rule, name: rule, severity, file: '.github/workflows/ci.yml' });
  const planned = tickets([card(1, 'TokenPermissionsID'), card(2, 'CodeReviewID'), card(3, 'BranchProtectionID'), card(4, 'MaintainedID', 'low'), card(5, 'TokenPermissionsID')]);
  assert.deepEqual(planned.map((t) => security.alertsOf(t.body)), [[1, 5]]);
  assert.match(planned[0].body, /OpenSSF Scorecard reports 2 open alert/);
  assert.match(planned[0].body, /ossf\/scorecard\/blob\/main\/docs\/checks\.md \(the check `TokenPermissions`\)/);
  assert.ok(planned[0].labels.includes('P1') && planned[0].labels.includes('agent:ready'));
  // A CodeQL rule of the same name is not left out: only Scorecard's checks are accepted
  assert.equal(tickets([alert(6, { rule: 'CodeReviewID' })]).length, 1);
  for (const [check, reason] of Object.entries(security.SCORECARD_ACCEPTED)) {
    assert.match(check, /^[A-Za-z]+ID$/);
    assert.ok(reason.length > 40, `${check} has a reason`);
  }
});

test('fromGitHub keeps the tool of the alert, CodeQL when GitHub names none', () => {
  const raw = (tool) => ({
    number: 7, tool, html_url: 'u', rule: { id: 'TokenPermissionsID', description: 'd', security_severity_level: 'high' },
    most_recent_instance: { location: { path: 'a.yml', start_line: 1 }, message: { text: 'm' } },
  });
  assert.equal(security.fromGitHub(raw({ name: 'Scorecard' })).tool, 'Scorecard');
  assert.equal(security.fromGitHub(raw(undefined)).tool, 'CodeQL');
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

test('a ticket an agent left without labels is found after an hour; those of people are left alone', () => {
  const byAgent = (number, hours, extra = {}) => issue(number, { byAgent: true, createdAt: NOW - hours * HOUR, ...extra });
  const issues = [byAgent(1, 2), byAgent(2, 0.5), byAgent(3, 2, { labels: ['agent:ready'] }), byAgent(4, 2, { state: 'closed' }), byAgent(5, 2, { byAgent: false })];
  assert.deepEqual(epics.plan({ now: NOW, issues, children: new Map() }).unlabelled, [1]);
  assert.match(readFileSync('.github/workflows/ticket-upkeep.yml', 'utf8'), /epics\.mjs\r?\n\s+env:\r?\n\s+GH_TOKEN: .+\r?\n\s+AGENT_BOT: /);
});

test('a ticket that fits nowhere gets a home after ten minutes, a finished one too', () => {
  const rest = issue(300, { title: epics.REST, labels: ['epic'] });
  const found = epics.plan({ now: NOW, issues: [rest, issue(1, { createdAt: NOW - HOUR }), issue(2, { createdAt: NOW - 60_000 }), issue(3, { state: 'closed', createdAt: 1 })], children: new Map([[300, []]]) });
  assert.deepEqual(found.link.map((l) => [l.epic, l.issue]), [[300, 1], [300, 3]]);
  assert.deepEqual(found.orphans, [2]);
});

test('an epic knows for which tickets its text was written', () => {
  const text = epics.epicBody(epics.EPICS[0], 'o/r');
  const tickets = [{ number: 1, state: 'open' }, { number: 2, state: 'closed' }];
  const body = epics.stored(text, tickets, true);
  assert.deepEqual(epics.outdated(body, tickets), []);
  assert.ok(body.includes(epics.STANDING));
  assert.equal(epics.stored(body, tickets, true), body, 'storing twice changes nothing');
  assert.match(epics.outdated(body, [{ number: 1, state: 'closed' }, tickets[1], { number: 3, state: 'open' }]).join(), /#1x #3$/);
  assert.match(epics.outdated(body, [tickets[0]]).join(), /left: #2x/);
  assert.equal(epics.outdated(text, tickets).length, 1, 'never stored: every ticket is new');
});

test('finished ideas and the early history have an epic, an open idea waits for the ticket writer', () => {
  assert.equal(epics.epicTitleOf(issue(2, { labels: ['retrospective'], milestone: 'History' })), 'Epic: the first version (before tickets)');
  const rest = issue(300, { title: epics.REST, labels: ['epic'] });
  const found = epics.plan({ now: NOW, issues: [rest, issue(1, { state: 'closed', labels: ['idea:proposed'] }), issue(4, { labels: ['idea'] })], children: new Map([[300, []]]) });
  assert.deepEqual(found.link.map((l) => l.issue), [1]);
  assert.deepEqual(found.orphans, []);
});
