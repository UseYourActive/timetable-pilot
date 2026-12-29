import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { main, statusNumbers, statusPage, ticketOf, weekStart } from './status.mjs';

// Thursday 2026-12-24 12:00 UTC; its week starts on Monday 2026-12-21.
const NOW = new Date('2026-12-24T12:00:00Z');
const issue = (number, labels, extra = {}) => ({ number, title: `Ticket ${number}`, html_url: `https://x/${number}`, state: 'open', labels: labels.map((name) => ({ name })), ...extra });
const pr = (number, ticket, created, merged) => ({ number, head: { ref: `feature/${ticket}-x` }, created_at: created, merged_at: merged });

test('a week starts on Monday at midnight UTC', () => {
  assert.equal(new Date(weekStart(NOW.getTime())).toISOString(), '2026-12-21T00:00:00.000Z');
  assert.equal(new Date(weekStart(Date.parse('2026-12-21T00:00:00Z'))).toISOString(), '2026-12-21T00:00:00.000Z');
  assert.equal(new Date(weekStart(Date.parse('2026-12-27T23:59:00Z'))).toISOString(), '2026-12-21T00:00:00.000Z');
});

test('the ticket of a PR comes from its branch', () => {
  assert.equal(ticketOf({ head: { ref: 'feature/81-status-page' } }), 81);
  assert.equal(ticketOf({ head: { ref: 'dependabot/npm/x' } }), null);
});

test('tickets are sorted into finished, current, next and waiting for the owner', () => {
  const issues = [
    issue(1, [], { state: 'closed', closed_at: '2026-12-01T00:00:00Z', state_reason: 'completed' }),
    issue(2, [], { state: 'closed', closed_at: '2026-12-02T00:00:00Z', state_reason: 'not_planned' }),
    issue(3, ['epic'], { state: 'closed', closed_at: '2026-12-03T00:00:00Z' }),
    issue(4, ['agent:working', 'P2']),
    issue(5, ['agent:waiting', 'P1']),
    issue(6, ['agent:ready', 'P2']),
    issue(7, ['agent:ready', 'P0']),
    issue(8, ['needs-owner']),
    issue(9, ['agent:ready'], { pull_request: {} }),
  ];
  const n = statusNumbers({ issues, now: NOW });
  assert.deepEqual(n.counts, { finished: 1, current: 2, next: 2, owner: 1 });
  assert.deepEqual(n.current.map((t) => t.number), [5, 4]);
  assert.deepEqual(n.next.map((t) => t.number), [7, 6]);
  assert.deepEqual(n.owner.map((t) => t.number), [8]);
});

test('milestones show closed of all tickets, open ones first, empty ones left out', () => {
  const milestones = [
    { title: 'B', state: 'closed', open_issues: 0, closed_issues: 3 },
    { title: 'A', state: 'open', open_issues: 1, closed_issues: 3 },
    { title: 'C', state: 'open', open_issues: 0, closed_issues: 0 },
  ];
  const n = statusNumbers({ milestones, now: NOW });
  assert.deepEqual(n.milestones.map((m) => [m.title, m.closed, m.total]), [['A', 3, 4], ['B', 3, 3]]);
});

test('per week: merged PRs, median from the first run to the merge, repeated attempts', () => {
  const pulls = [
    // this week: ticket 10 started by a run 10 hours before the merge, the PR opened later
    pr(100, 10, '2026-12-22T08:00:00Z', '2026-12-22T10:00:00Z'),
    // this week: no run recorded, so the start is the opening of the PR
    pr(101, 11, '2026-12-23T00:00:00Z', '2026-12-23T04:00:00Z'),
    // the week before
    pr(102, 12, '2026-12-14T00:00:00Z', '2026-12-14T06:00:00Z'),
    // closed without a merge
    pr(103, 13, '2026-12-22T00:00:00Z', null),
  ];
  const runs = [
    { issue: 10, reason: 'start', startedAt: '2026-12-22T00:00:00Z', result: 'unfinished' },
    { issue: 10, reason: 'resume', startedAt: '2026-12-22T05:00:00Z', result: 'done' },
    { issue: 10, reason: 'checks-failed', startedAt: '2026-12-22T09:00:00Z', result: 'done' },
    { issue: 12, reason: 'resume', startedAt: '2026-12-14T02:00:00Z', result: 'rehearsal' },
  ];
  const n = statusNumbers({ pulls, runs, now: NOW, weeks: 3 });
  assert.deepEqual(n.weeks, [
    { week: '2026-12-07', merged: 0, medianHours: null, repeated: 0 },
    { week: '2026-12-14', merged: 1, medianHours: 6, repeated: 0 },
    { week: '2026-12-21', merged: 2, medianHours: 7, repeated: 2 },
  ]);
});

test('a week without merges has no median, and the page shows a dash', () => {
  const n = statusNumbers({ pulls: [], runs: [], now: NOW, weeks: 1 });
  assert.deepEqual(n.weeks, [{ week: '2026-12-21', merged: 0, medianHours: null, repeated: 0 }]);
  assert.match(statusPage(n), /\| 21&nbsp;Dec \| 0 \| – \| 0 \|/);
});

test('short medians are shown in minutes, long ones in days', () => {
  const week = (medianHours) => statusPage({ ...statusNumbers({ now: NOW, weeks: 1 }), weeks: [{ week: 'w', merged: 1, medianHours, repeated: 0 }] });
  assert.match(week(0.25), /\| w \| 1 \| 15 min \|/);
  assert.match(week(5.4), /\| w \| 1 \| 5 h \|/);
  assert.match(week(60), /\| w \| 1 \| 2\.5 d \|/);
});

test('a run record without a start counts by its end', () => {
  const runs = [{ issue: 10, reason: 'resume', startedAt: null, finishedAt: '2026-12-22T01:00:00Z', result: 'done' }];
  const pulls = [pr(100, 10, '2026-12-22T08:00:00Z', '2026-12-22T09:00:00Z')];
  const n = statusNumbers({ pulls, runs, now: NOW, weeks: 1 });
  assert.deepEqual(n.weeks, [{ week: '2026-12-21', merged: 1, medianHours: 8, repeated: 1 }]);
});

test('without run records the repeated attempts are missing, not zero', () => {
  const n = statusNumbers({ pulls: [], runs: null, now: NOW, weeks: 1 });
  assert.equal(n.weeks[0].repeated, null);
  assert.match(statusPage(n), /\| 21&nbsp;Dec \| 0 \| – \| – \|/);
});

test('the page lists the tickets, explains each number and escapes titles', () => {
  const issues = [issue(8, ['needs-owner'], { title: 'Pick a | b <now> \\| & c' })];
  const page = statusPage(statusNumbers({ issues, milestones: [{ title: 'M1', html_url: 'https://m', state: 'open', open_issues: 1, closed_issues: 1 }], now: NOW }));
  assert.match(page, /- \[#8\]\(https:\/\/x\/8\) Pick a \\\| b &lt;now&gt; \\\\\\\| &amp; c/);
  assert.match(page, /<progress value="1" max="2" aria-label="50%" style="width: 4.5em"><\/progress> 1\/2<\/span> \|/);
  for (const term of ['Finished', 'Being built', 'Next', 'Waits for the owner', 'Merged PRs', 'Median start to merge', 'Repeated attempts']) {
    assert.match(page, new RegExp(`\\*\\*${term}:\\*\\*`), term);
  }
});

test('braces in ticket and milestone titles are no Vue template code', () => {
  const issues = [issue(9, ['needs-owner'], { title: 'x {{ 1+1 }}' })];
  const milestones = [{ title: 'M {{ 7*191 }}', html_url: 'https://m', state: 'open', open_issues: 1, closed_issues: 0 }];
  const page = statusPage(statusNumbers({ issues, milestones, now: NOW }));
  assert.match(page, /\) x &#123;&#123; 1\+1 &#125;&#125;$/m);
  assert.match(page, /\[M &#123;&#123; 7\*191 &#125;&#125;\]/);
  assert.doesNotMatch(page, /[{}]/);
});

test('when GitHub does not answer the page says that the numbers are missing', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'status-')), 'status.md');
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network down'); };
  try {
    await main({ out, token: 'x', now: NOW });
  } finally {
    globalThis.fetch = original;
  }
  const page = readFileSync(out, 'utf8');
  assert.match(page, /The numbers are missing/);
  assert.match(page, /GitHub did not answer/);
});

test('without a token no request is made and the page says so', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'status-')), 'status.md');
  const original = globalThis.fetch;
  globalThis.fetch = async () => assert.fail('no request expected');
  try {
    await main({ out, token: '', now: NOW });
  } finally {
    globalThis.fetch = original;
  }
  assert.match(readFileSync(out, 'utf8'), /No GitHub token was given/);
});

test('the page says why each open ticket waits, how long, and when the decision is older than 30 minutes', () => {
  const waiting = {
    at: '2026-12-24T11:50:00.000Z',
    tickets: [{ issue: 280, title: 'Shorten {{ x }}', kind: 'same-file', reason: 'same file as PR #279: `tools/ci/changes.mjs`', also: [], state: '', since: '2026-12-24T09:50:00.000Z' }],
  };
  const page = statusPage(statusNumbers({ waiting, now: NOW }));
  assert.match(page, /<WaitingTickets src="https:\/\/raw\.githubusercontent\.com\/UseYourActive\/timetable-pilot\/agent-runs\/waiting\.json">/);
  assert.match(page, /_Decided at 2026-12-24 11:50 UTC\._/);
  assert.match(page, /\| \[#280\]\(.*\) Shorten &#123;&#123; x &#125;&#125; \| same file as PR #279: `tools\/ci\/changes.mjs` \| 2 h \|/);
  assert.doesNotMatch(page, /This is .* old/);
  const stale = statusPage(statusNumbers({ waiting: { ...waiting, at: '2026-12-24T11:00:00.000Z' }, now: NOW }));
  assert.match(stale, /::: warning This is 1 h old/);
  assert.match(statusPage(statusNumbers({ now: NOW })), /The last decision of the orchestrator could not be read/);
});

test('the page says since when the plan has no capacity and when the next try is', () => {
  const text = 'The plan has no capacity since 2026-12-24 08:00 UTC. Next try: about 2026-12-24 12:15 UTC, with one run.';
  const waiting = { at: '2026-12-24T11:50:00.000Z', limit: { since: '2026-12-24T08:00:00.000Z', nextTry: '2026-12-24T12:15:00.000Z', text }, tickets: [] };
  const page = statusPage(statusNumbers({ waiting, now: NOW }));
  assert.ok(page.includes(`::: warning The agents wait for the plan\n${text}\n:::`));
  assert.doesNotMatch(statusPage(statusNumbers({ waiting: { ...waiting, limit: null }, now: NOW })), /wait for the plan/);
  // The browser shows the newest record in place of the one of the build
  assert.match(readFileSync(new URL('../../site/.vitepress/theme/WaitingTickets.vue', import.meta.url), 'utf8'), /v-if="record\.limit"[\s\S]*\{\{ record\.limit\.text \}\}/);
});
