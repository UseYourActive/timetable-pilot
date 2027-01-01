import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decideAll, decideWithReasons } from './decide.mjs';
import { describe, freshness, waitingRecord, waitingTable, worthWriting } from './waiting.mjs';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const MIN = 60_000;
const issue = (number, labels = ['agent:ready'], extra = {}) => ({
  number, labels, body: `## Where to look\n- \`src/${number}.ts\``, milestone: 1, updatedAt: 0, trusted: true, epic: true, ...extra,
});
const pr = (extra = {}) => ({
  number: 50, branch: 'feature/7-login', checks: 'success', files: ['docs/a.md'], reviews: {}, createdAt: NOW - 60 * MIN,
  updatedAt: NOW - 60 * MIN, sameFailureCount: 0, conflicting: false, behind: false, ...extra,
});
const state = (extra = {}) => ({ enabled: true, running: [], now: NOW, slots: 3, issues: [], prs: [], closedIssues: new Set(), ...extra });
/** The reasons of one ticket. */
const of = (s, number) => decideWithReasons(s).reasons.find((r) => r.issue === number).reasons;
const first = (s, number) => of(s, number)[0];

test('every open ticket that is not an epic appears exactly once, and the decision is the one of decideAll', () => {
  const s = state({
    slots: 2,
    issues: [issue(1), issue(2, ['epic']), issue(3, ['agent:working']), issue(4, ['agent:blocked']), issue(5, []), issue(6), issue(7, ['agent:working'])],
    prs: [pr()],
    running: [{ role: 'backend-developer', issue: 3, pr: null }],
  });
  const { actions, reasons } = decideWithReasons(s);
  assert.deepEqual(actions, decideAll(s));
  assert.deepEqual(reasons.map((r) => r.issue), [1, 3, 4, 5, 6, 7]);
  for (const r of reasons) assert.ok(r.reasons.length >= 1, `#${r.issue} has a reason`);
  assert.deepEqual(decideWithReasons(state({ enabled: false, issues: [issue(1)] })), { actions: [], reasons: [] });
});

test('running: an agent works on it', () => {
  const s = state({ issues: [issue(3, ['agent:working'])], running: [{ role: 'backend-developer', issue: 3, pr: null }] });
  assert.deepEqual(first(s, 3), { kind: 'running', role: 'backend-developer', pr: null });
  assert.equal(describe(first(s, 3)), 'running: backend-developer');
});

test('next: it starts in this decision', () => {
  const r = first(state({ issues: [issue(1)] }), 1);
  assert.equal(r.kind, 'next');
  assert.equal(describe(r), 'next: backend-developer starts to start');
  assert.equal(describe(first(state({ issues: [issue(7, ['agent:working'])], prs: [pr()] }), 7)), 'next: code-reviewer starts for a review');
});

test('waits for ticket X: an open dependency', () => {
  const r = first(state({ issues: [issue(1, ['agent:ready'], { body: 'Depends on: #9, #10' })], closedIssues: new Set([10]) }), 1);
  assert.deepEqual(r, { kind: 'waits-for', issues: [9] });
  assert.equal(describe(r), 'waits for ticket #9');
});

test('same file as PR Y: names the file and the PR that holds it', () => {
  const s = state({
    issues: [issue(7, ['agent:working']), issue(8, ['agent:ready'], { body: '## Where to look\n- `tools/ci/changes.mjs`' })],
    prs: [pr({ checks: 'pending', files: ['tools/ci/changes.mjs'] })],
  });
  const r = first(s, 8);
  assert.deepEqual(r, { kind: 'same-file', file: 'tools/ci/changes.mjs', pr: 50 });
  assert.equal(describe(r), 'same file as PR #50: `tools/ci/changes.mjs`');
});

test('same file as a ticket: one that is in work without a PR, or a more urgent one that waits as well', () => {
  const body = '## Where to look\n- `src/shared.ts`';
  const s = state({
    issues: [issue(3, ['agent:working'], { body }), issue(4, ['agent:ready'], { body })],
    running: [{ role: 'backend-developer', issue: 3, pr: null }],
  });
  assert.deepEqual(first(s, 4), { kind: 'same-file', file: 'src/shared.ts', issue: 3 });
  const s2 = state({
    issues: [issue(5, ['agent:ready', 'P1'], { body: '## Where to look\n- `src/a.ts`\n- `src/shared.ts`' }), issue(6, ['agent:ready', 'P2'], { body }), issue(7, ['agent:working'])],
    prs: [pr({ checks: 'pending', files: ['src/a.ts'] })],
  });
  assert.deepEqual(first(s2, 5), { kind: 'same-file', file: 'src/a.ts', pr: 50 });
  assert.deepEqual(first(s2, 6), { kind: 'same-file', file: 'src/shared.ts', issue: 5, earlier: true });
});

test('no free place: the places for agents are taken, or enough PRs wait', () => {
  const busy = [1, 2, 3].map((n) => ({ role: `r${n}`, issue: 90 + n, pr: null }));
  const r = first(state({ issues: [issue(1)], running: busy }), 1);
  assert.deepEqual(r, { kind: 'no-free-place', slots: 3, limit: 'agents', count: 3 });
  assert.equal(describe(r), 'no free place: all 3 places for agents are taken');
  const waiting = [1, 2, 3, 4, 5].map((n) => pr({ number: 50 + n, branch: `feature/${20 + n}-x`, checks: 'pending', files: [`src/x${n}.ts`] }));
  assert.equal(describe(first(state({ issues: [issue(1)], prs: waiting }), 1)), 'no free place: 5 PRs wait for their checks');
  // A PR that needs a run while all places are taken
  const rework = first(state({ issues: [issue(7, ['agent:working'])], prs: [pr({ checks: 'failure' })], running: busy }), 7);
  assert.equal(describe(rework), 'no free place for its next run to repair failed checks');
});

test('plan limit until about: a resting ticket says when it is tried again', () => {
  const r = first(state({ issues: [issue(1, ['agent:waiting'], { updatedAt: NOW - 10 * MIN })] }), 1);
  assert.deepEqual(r, { kind: 'resting', cause: 'limit', until: NOW + 20 * MIN });
  assert.equal(describe(r), 'plan limit or a stop: rests until about 12:20 UTC');
  const crashes = new Map([['1/-', { role: 'backend-developer', issue: 1, pr: null, count: 1, last: NOW - 4 * MIN }]]);
  assert.equal(describe(first(state({ issues: [issue(1)], crashes }), 1)), 'pauses after a crashed run until about 12:06 UTC');
});

test('needs the owner, no epic, blocked, not ready and ideas', () => {
  assert.equal(describe(first(state({ issues: [issue(1, ['needs-owner'])] }), 1)), 'needs the owner');
  assert.equal(describe(first(state({ issues: [issue(1, ['agent:ready'], { epic: false })] }), 1)), 'no epic yet: ticket upkeep gives it one');
  const blocked = state({ issues: [issue(1, ['agent:blocked'])], running: [{ role: 'ticket-writer', issue: 99, pr: null }] });
  assert.equal(describe(first(blocked, 1)), 'blocked: waits for the ticket writer to correct it');
  assert.equal(describe(first(state({ issues: [issue(1, [])] }), 1)), 'not ready: no `agent:ready` label');
  const ideas = state({ issues: [issue(1, ['idea']), issue(2, ['idea'])] });
  assert.equal(first(ideas, 1).kind, 'next');
  assert.equal(describe(first(ideas, 2)), 'idea: waits for its turn, one idea at a time');
});

test('a ticket with a PR says what the PR waits for', () => {
  const at = (extra) => describe(first(state({ issues: [issue(7, ['agent:working'])], prs: [pr(extra)] }), 7));
  assert.equal(at({ checks: 'pending' }), 'PR #50 waits for its checks');
  const old = { createdAt: NOW - 30 * 3_600_000, updatedAt: NOW - 60 * MIN, checks: 'failure' };
  assert.equal(at(old), 'PR #50 is older than a day and pauses until about 14:00 UTC');
});

test('an approved PR says how many tickets wait for its files', () => {
  const waitingFor = (count, extra = {}) => {
    const held = Array.from({ length: count }, (_, i) => issue(600 + i, ['agent:ready'], { body: '## Where to look\n- `src/held.ts`' }));
    const prs = [pr({ number: 491, files: ['src/held.ts'], reviews: { 'code-reviewer': 'success' }, ...extra }),
      pr({ number: 480, branch: 'feature/6-x', reviews: { 'code-reviewer': 'success' }, checks: 'pending' })];
    // PR #480 is tested alone, so nothing lands in this decision
    const s = state({ issues: [issue(6, ['agent:working']), issue(7, ['agent:working']), ...held], prs });
    return waitingRecord(decideWithReasons(s).reasons, { now: NOW }).tickets.find((t) => t.issue === 7).reason;
  };
  assert.equal(waitingFor(20), 'PR #491 is approved and waits to be merged; 20 tickets wait for its files');
  assert.equal(waitingFor(1), 'PR #491 is approved and waits to be merged; 1 ticket waits for its files');
  assert.equal(waitingFor(0), 'PR #491 is approved and waits to be merged; no ticket waits for its files');
  assert.equal(waitingFor(20, { createdAt: NOW - 25 * 60 * MIN }), 'PR #491 is approved and waits to be merged; no ticket waits for its files', 'an old PR holds no files');
});

test('a ticket with several reasons appears once, with the first as its reason and the others as well', () => {
  const s = state({
    issues: [issue(1, ['agent:ready', 'agent:blocked', 'needs-owner'], { body: 'Depends on: #9' }), issue(9, ['agent:working'])],
    running: [{ role: 'ticket-writer', issue: 70, pr: null }],
  });
  const reasons = decideWithReasons(s).reasons.filter((r) => r.issue === 1);
  assert.equal(reasons.length, 1);
  assert.deepEqual(reasons[0].reasons.map((r) => r.kind), ['blocked', 'waits-for', 'needs-owner']);
  const record = waitingRecord(reasons, { now: NOW });
  assert.equal(record.tickets[0].reason, 'blocked: waits for the ticket writer to correct it');
  assert.deepEqual(record.tickets[0].also, ['waits for ticket #9', 'needs the owner']);
  assert.match(waitingTable(record), /blocked: waits for the ticket writer to correct it \(also: waits for ticket #9; needs the owner\)/);
});

test('the recorded example of 2026-12-27: #280 waits for the file of the PR of #196, which waits for its builder', () => {
  const { state: raw } = JSON.parse(readFileSync(new URL('./fixtures/decision-2026-12-27.json', import.meta.url)));
  const time = (x) => Date.parse(x);
  const s = {
    ...raw, now: time(raw.now), closedIssues: new Set(raw.closedIssues),
    issues: raw.issues.map((i) => ({ ...i, updatedAt: time(i.updatedAt) })),
    prs: raw.prs.map((p) => ({ ...p, createdAt: time(p.createdAt), updatedAt: time(p.updatedAt) })),
  };
  const { reasons } = decideWithReasons(s);
  const record = waitingRecord(reasons, { now: s.now, titles: new Map(raw.issues.map((i) => [i.number, i.title])) });
  const line = (n) => record.tickets.find((t) => t.issue === n).reason;
  assert.equal(line(196), 'no free place for its next run for requested changes');
  assert.equal(line(280), 'same file as PR #279: `tools/ci/changes.mjs`');
  assert.equal(record.tickets.some((t) => t.issue === 159), false, 'the epic is left out');
  const table = waitingTable(record);
  assert.match(table, /\[#196\]\(.*\) Shorten the backend checks .* \| no free place for its next run for requested changes \|/);
  assert.match(table, /\[#280\]\(.*\) Shorten the container job .* \| same file as PR #279: `tools\/ci\/changes.mjs` \|/);
});

test('since: a ticket keeps the time from which its reason holds, until the reason changes', () => {
  const reasons = (kind) => [{ issue: 1, reasons: [{ kind, issues: [9] }] }];
  const one = waitingRecord(reasons('waits-for'), { now: NOW });
  assert.equal(one.tickets[0].since, new Date(NOW).toISOString());
  const two = waitingRecord(reasons('waits-for'), { now: NOW + 40 * MIN, previous: one });
  assert.equal(two.tickets[0].since, one.tickets[0].since);
  assert.match(waitingTable(two), /\| 40 min \|$/);
  const three = waitingRecord(reasons('needs-owner'), { now: NOW + 50 * MIN, previous: two });
  assert.equal(three.tickets[0].since, new Date(NOW + 50 * MIN).toISOString());
});

test('the record is written when it changed or every 10 minutes, and says when it is older than 30 minutes', () => {
  const reasons = [{ issue: 1, reasons: [{ kind: 'needs-owner' }] }];
  const one = waitingRecord(reasons, { now: NOW });
  assert.equal(worthWriting(one, null), true);
  assert.equal(worthWriting(waitingRecord(reasons, { now: NOW + 5 * MIN, previous: one }), one), false);
  assert.equal(worthWriting(waitingRecord(reasons, { now: NOW + 10 * MIN, previous: one }), one), true);
  assert.equal(worthWriting(waitingRecord([{ issue: 1, reasons: [{ kind: 'blocked' }] }], { now: NOW + MIN, previous: one }), one), true);
  assert.equal(freshness(one, NOW + 30 * MIN), '_Decided at 2026-12-28 12:00 UTC._');
  assert.match(freshness(one, NOW + 31 * MIN), /^::: warning This is 31 min old\n/);
});

test('waits until a date: a "Not before:" line in the future', () => {
  const r = first(state({ issues: [issue(1, ['agent:ready'], { body: 'Not before: 2027-01-01' })] }), 1);
  assert.deepEqual(r, { kind: 'not-before', until: Date.UTC(2027, 0, 1) });
  assert.equal(describe(r), 'waits until 2027-01-01 00:00 UTC (line `Not before:`)');
  assert.equal(first(state({ issues: [issue(1, ['agent:ready'], { body: 'Not before: 2026-12-28' })] }), 1).kind, 'next');
});

test('a PR that only the gate guard rejects: the table names the PR and the guard, also while the ticket rests', () => {
  const held = (rest) => pr({ checks: 'failure', guard: { alone: true, held: true, rest } });
  for (const labels of [['needs-owner'], ['agent:waiting']]) {
    const s = state({ issues: [issue(7, labels, { updatedAt: NOW })], prs: [held('success')] });
    assert.deepEqual(of(s, 7).map(describe), ['needs the owner: only `gate-guard` rejects PR #50, and a builder found nothing to change']);
    assert.match(waitingTable(waitingRecord(decideWithReasons(s).reasons, { now: NOW })), /only `gate-guard` rejects PR #50/);
  }
  assert.match(describe(first(state({ issues: [issue(7, [])], prs: [held('pending')] }), 7)), /^PR #50 waits for its other checks; `gate-guard` rejects it/);
});
