import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decideWithReasons } from './decide.mjs';
import { BLOCKED_MARK } from './run-result.mjs';
import {
  circlesOf, handedKeys, handOvers, likeness, rejectedCriteria, reviewOf, repetitionsOf, SAME_REASON, waitGraph,
} from './circles.mjs';

const issue = (number, labels = ['agent:working']) => ({ number, labels });
const pr = (number, ticket, extra = {}) => ({ number, branch: `feature/${ticket}-x`, reviews: {}, ...extra });
const BOT = 'timetable-builder[bot]';
const byBot = (body) => ({ user: { login: BOT }, body });
const CRITERION = 'The checks take at most 5 minutes';
let id = 0;
/** A review as GitHub returns it, with the table of finish.mjs (criteria.mjs, verdictTable). */
const review = (text, { sha = `sha${id}`, rows = [[CRITERION, 'rejected', 'The median is 7 min, above 5.']], verdict = 'changes requested' } = {}) => {
  id++;
  const table = ['| Criterion | Verdict | How it was checked |', '| --- | --- | --- |', ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
  return {
    id, commit_id: sha, submitted_at: new Date(Date.UTC(2026, 11, 27, 0, id)).toISOString(),
    body: `**code-reviewer: ${verdict}**\n\n${text}\n\n## Acceptance criteria\n\n${table}`,
  };
};
const rejections = (byPr) => new Map(Object.entries(byPr).map(([n, list]) => [Number(n), list.map((r) => reviewOf(r, Number(n)))]));

/** The recorded case: the state of 2026-12-27 15:00 and the two newest reviews of PR 279 (fixtures/decision-2026-12-27.json). */
function recorded() {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/decision-2026-12-27.json', import.meta.url)));
  const time = (x) => Date.parse(x);
  const s = {
    ...raw.state, now: time(raw.state.now), closedIssues: new Set(raw.state.closedIssues),
    issues: raw.state.issues.map((i) => ({ ...i, updatedAt: time(i.updatedAt) })),
    prs: raw.state.prs.map((p) => ({ ...p, createdAt: time(p.createdAt), updatedAt: time(p.updatedAt) })),
  };
  return { state: s, reviews: rejections({ 279: raw.reviews['279'] }) };
}

test('a review of an agent is read with its verdict and its rejected criteria, escaped pipes included', () => {
  const r = reviewOf(review('Named #9.', { rows: [['A \\| B', 'rejected', 'why \\| not'], ['C', 'confirmed', 'ok']] }), 50);
  assert.equal(r.reviewer, 'code-reviewer');
  assert.deepEqual(r.criteria, [{ criterion: 'A | B', how: 'why | not' }]);
  assert.equal(r.rejected, true);
  assert.equal(reviewOf(review('fine', { verdict: 'approved' }), 50).rejected, false);
  assert.equal(reviewOf({ id: 1, body: 'A comment of a person' }, 50), null);
  assert.deepEqual(rejectedCriteria('no table'), []);
});

test('two tickets: a rejection that names the other ticket, which waits for the files of the PR', () => {
  const state = { issues: [issue(1), issue(2, ['agent:ready'])], prs: [pr(50, 1, { reviews: { 'code-reviewer': 'failure' } })] };
  const reasons = [{ issue: 2, reasons: [{ kind: 'same-file', file: 'ci.yml', pr: 50 }] }];
  const edges = waitGraph(reasons, state, rejections({ 50: [review('The rest belongs to #2, which is still open.')] }));
  assert.deepEqual(edges.map((e) => [e.from, e.to, e.kind]), [[2, 1, 'same-file'], [1, 2, 'rejection']]);
  const [circle] = circlesOf(edges);
  assert.deepEqual(circle.tickets, [1, 2]);
});

test('three tickets: depends on, same file and a rejection close a circle; a ticket outside it is left out', () => {
  const state = {
    issues: [issue(1), issue(2), issue(3), issue(4, ['agent:ready']), issue(9, ['epic'])],
    prs: [pr(50, 1, { reviews: { 'code-reviewer': 'failure' } })],
  };
  const reasons = [
    { issue: 2, reasons: [{ kind: 'waits-for', issues: [3] }] },
    { issue: 3, reasons: [{ kind: 'same-file', file: 'a.ts', pr: 50 }] },
    { issue: 4, reasons: [{ kind: 'same-file', file: 'b.ts', issue: 3 }] },
  ];
  const circles = circlesOf(waitGraph(reasons, state, rejections({ 50: [review('Needs #2 first; see the epic #9.')] })));
  assert.equal(circles.length, 1);
  assert.deepEqual(circles[0].tickets, [1, 2, 3]);
  assert.deepEqual(circles[0].edges.map((e) => `${e.from}>${e.to}`), ['1>2', '2>3', '3>1']);
  const [handed] = handOvers({ circles, repetitions: [] }, () => new Set());
  assert.equal(handed.issue, 1, 'the ticket whose PR is rejected for another one');
  assert.ok(handed.comment.startsWith(BLOCKED_MARK));
  for (const part of ['## Criterion', '## Reason', '## Proof', '## Proposal', '#1 waits for #2', '#2 waits for #3', '#3 waits for #1']) {
    assert.ok(handed.comment.includes(part), part);
  }
});

test('no circle: waiting in one direction only is no circle', () => {
  const state = { issues: [issue(1), issue(2), issue(3)], prs: [pr(50, 1)] };
  const reasons = [
    { issue: 2, reasons: [{ kind: 'same-file', file: 'a.ts', pr: 50 }] },
    { issue: 3, reasons: [{ kind: 'waits-for', issues: [2] }, { kind: 'same-file', file: 'a.ts', issue: 2 }] },
  ];
  const edges = waitGraph(reasons, state, new Map());
  assert.equal(edges.length, 3);
  assert.deepEqual(circlesOf(edges), []);
  assert.deepEqual(handOvers({ circles: circlesOf(edges), repetitions: [] }, () => new Set()), []);
});

test('a ticket that waits for a PR which is moving on is not reported', () => {
  const issues = [issue(1), issue(2, ['agent:ready'])];
  const reasons = [{ issue: 2, reasons: [{ kind: 'same-file', file: 'ci.yml', pr: 50 }] }];
  const rejected = rejections({ 50: [review('The rest belongs to #2.')] });
  const found = (prState, byPr = rejected) => circlesOf(waitGraph(reasons, { issues, prs: [pr(50, 1, prState)] }, byPr));
  assert.equal(found({ reviews: { 'code-reviewer': 'failure' } }).length, 1, 'still rejected on its newest commit');
  assert.deepEqual(found({ reviews: {} }), [], 'a new commit that is not reviewed yet');
  assert.deepEqual(found({ reviews: { 'code-reviewer': 'success' } }), [], 'approved');
  const approvedLater = new Map([[50, [...rejected.get(50), reviewOf(review('fine', { verdict: 'approved' }), 50)]]]);
  assert.deepEqual(found({ reviews: { 'code-reviewer': 'failure' } }, approvedLater), [], 'the newest review is no rejection');
  const otherTicket = rejections({ 50: [review('The median is above 5 min; nothing else is named.')] });
  assert.deepEqual(found({ reviews: { 'code-reviewer': 'failure' } }, otherTicket), [], 'rejected, but not for the waiting ticket');
});

test('the same circle is handed over once, and again only when it changed', () => {
  const state = { issues: [issue(1), issue(2), issue(3)], prs: [pr(50, 1, { reviews: { 'code-reviewer': 'failure' } })] };
  const byPr = rejections({ 50: [review('Belongs to #2.')] });
  const two = circlesOf(waitGraph([{ issue: 2, reasons: [{ kind: 'same-file', file: 'a', pr: 50 }] }], state, byPr));
  const first = handOvers({ circles: two, repetitions: [] }, () => new Set());
  assert.equal(first.length, 1);
  // The comment of the first hand-over is on the ticket now
  const comments = new Map([[first[0].issue, [byBot('other'), byBot(first[0].comment)]]]);
  const handed = (n) => handedKeys(comments.get(n) ?? [], BOT);
  assert.deepEqual(handOvers({ circles: two, repetitions: [] }, handed), [], 'the same circle again');
  const sameAgain = circlesOf(waitGraph([{ issue: 2, reasons: [{ kind: 'same-file', file: 'b', pr: 50 }] }], state, byPr));
  assert.deepEqual(handOvers({ circles: sameAgain, repetitions: [] }, handed), [], 'another file of the same PR is the same circle');
  const three = circlesOf(waitGraph([
    { issue: 2, reasons: [{ kind: 'waits-for', issues: [3] }] },
    { issue: 3, reasons: [{ kind: 'same-file', file: 'a', pr: 50 }] },
  ], state, rejections({ 50: [review('Belongs to #2.')] })));
  assert.deepEqual(three[0].tickets, [1, 2, 3]);
  assert.equal(handOvers({ circles: three, repetitions: [] }, handed).length, 1, 'a changed circle is handed over again');
});

test('a hand-over mark that the bot did not write does not stop the hand-over', () => {
  const state = { issues: [issue(1), issue(2)], prs: [pr(50, 1, { reviews: { 'code-reviewer': 'failure' } })] };
  const reasons = [{ issue: 2, reasons: [{ kind: 'same-file', file: 'a', pr: 50 }] }];
  const circles = circlesOf(waitGraph(reasons, state, rejections({ 50: [review('Belongs to #2.')] })));
  const [{ key, comment }] = handOvers({ circles, repetitions: [] }, () => new Set());
  const after = (...comments) => handOvers({ circles, repetitions: [] }, () => handedKeys(comments, BOT)).length;
  const mark = `<!-- handed-over: ${key} -->`;
  assert.equal(after({ user: { login: 'stranger' }, body: mark }), 1, 'only the mark, from another user');
  assert.equal(after({ user: { login: 'stranger' }, body: comment }), 1, 'the whole comment copied by another user');
  assert.equal(after({ user: null, body: comment }), 1, 'a deleted user');
  assert.equal(after(byBot(`Progress notes quoting ${mark}`), byBot(`${BLOCKED_MARK}\n**Blocked:** quoting\n${mark}`)), 1, 'a mark quoted by the bot');
  assert.equal(after(byBot(comment)), 0, 'the hand-over of the bot');
});

test('a PR rejected again for the same criterion and the same reason is a repetition, with both rejections', () => {
  const byPr = rejections({
    50: [review('No.', { sha: 'a1', rows: [[CRITERION, 'rejected', 'Ran the runs: the median is 7.4 min, above 5. The README table lacks a row.']] }),
      review('No.', { sha: 'b2', rows: [[CRITERION, 'rejected', 'Ran the runs again: the median is 6.9 min, above 5. The README table lacks a row.']] })],
  });
  const prs = [pr(50, 1, { reviews: { 'code-reviewer': 'failure' } })];
  const [found] = repetitionsOf(prs, byPr);
  assert.equal(found.criterion, CRITERION);
  assert.equal(found.rejections.length, 2);
  const [handed] = handOvers({ circles: [], repetitions: [found] }, () => new Set());
  assert.equal(handed.issue, 1);
  assert.match(handed.comment, /median is 7\.4 min[\s\S]*median is 6\.9 min/);
  assert.deepEqual(handOvers({ circles: [], repetitions: [found] }, () => handedKeys([byBot(handed.comment)], BOT)), [], 'once');
  assert.deepEqual(repetitionsOf([pr(50, 1, { reviews: {} })], byPr), [], 'a new commit since: the PR moves on');
});

test('a rejection for a new reason does not count as a repetition', () => {
  const twice = (first, second, shas = ['a1', 'b2']) => repetitionsOf([pr(50, 1, { reviews: { 'code-reviewer': 'failure' } })], rejections({
    50: [review('No.', { sha: shas[0], rows: [[CRITERION, 'rejected', first]] }), review('No.', { sha: shas[1], rows: [[CRITERION, 'rejected', second]] })],
  }));
  assert.deepEqual(twice(
    'The mutation shard planning-service took 5m13s, with its PIT step alone at 4m49s.',
    'All shards are at most 5 min, so the timing holds. But the README has no row for this run, and the PR body has no measurements.',
  ), []);
  assert.deepEqual(repetitionsOf([pr(50, 1, { reviews: { 'code-reviewer': 'failure' } })], rejections({
    50: [review('No.', { sha: 'a1', rows: [['Another criterion', 'rejected', 'The median is 7.4 min, above 5.']] }),
      review('No.', { sha: 'b2', rows: [[CRITERION, 'rejected', 'The median is 7.4 min, above 5.']] })],
  })), [], 'a criterion rejected for the first time');
  assert.deepEqual(twice('The median is 7.4 min, above 5.', 'The median is 7.4 min, above 5.', ['a1', 'a1']), [], 'no new commit in between: no attempt');
});

test('the recorded case #196 and #280 is found with both tickets in the report', () => {
  const { state, reviews } = recorded();
  const { reasons } = decideWithReasons(state);
  const circles = circlesOf(waitGraph(reasons, state, reviews));
  assert.equal(circles.length, 1);
  assert.deepEqual(circles[0].tickets, [196, 280]);
  const repetitions = repetitionsOf(state.prs, reviews);
  assert.deepEqual(repetitions.map((r) => r.issue), [196], 'the criterion of the median was rejected again for the same reason');
  const handed = handOvers({ circles, repetitions }, () => new Set());
  assert.equal(handed.length, 1, 'one hand-over per ticket at a time');
  assert.equal(handed[0].issue, 196);
  assert.match(handed[0].comment, /the tickets #196, #280 wait for each other/);
  assert.match(handed[0].comment, /#280 waits for #196: #280 changes `tools\/ci\/changes\.mjs`, which PR #279 of #196 changes/);
  assert.match(handed[0].comment, /#196 waits for #280: the code-reviewer rejected PR #279 of #196 naming #280/);
});

test('likeness: the same reason with other numbers is alike, another reason is not', () => {
  const a = 'Ran gh run list on the branch. HEAD 814bf9a took 6.9 min, with container 6.2 min. The median is 7.4 min, above 5, and the README table says the goal is not reached.';
  const b = 'Ran gh run list on the branch. 52086099146 (head 122cd00) went 7.4 min, with backend at 6.1 min. The median is 7.4 min, above 5. The README table lacks the two newest runs.';
  assert.ok(likeness(a, b) >= SAME_REASON, `${likeness(a, b)}`);
  assert.ok(likeness(a, 'The page has no heading for screen readers.') < SAME_REASON);
  assert.equal(likeness('', ''), 1);
});
