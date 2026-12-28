import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideLanding, trainMembers, trainText } from './train.mjs';

const sha = (n) => String(n).padStart(40, '0');
const approved = (n, extra = {}) => ({ number: n, sha: sha(n), behind: true, issue: n + 100, ...extra });
const train = (numbers, extra = {}) => ({
  number: 90, branch: 'landing/1', members: numbers.map((n) => ({ number: n, sha: sha(n) })), checks: 'success', onMain: true, ...extra,
});
const drop = [{ type: 'drop-train', pr: 90, branch: 'landing/1' }];

test('seven approved PRs need one test run, not seven', () => {
  const seven = [1, 2, 3, 4, 5, 6, 7].map((n) => approved(n));
  const [start, ...rest] = decideLanding(seven, null, false);
  assert.equal(start.type, 'start-train');
  assert.deepEqual(start.members.map((m) => m.number), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(rest, []);
  assert.deepEqual(decideLanding(seven, train([1, 2, 3, 4, 5, 6, 7], { checks: 'pending' }), false), []);
  const [merge] = decideLanding(seven, train([1, 2, 3, 4, 5, 6, 7]), false);
  assert.equal(merge.type, 'merge-train');
  assert.deepEqual(merge.members[0], { number: 1, sha: sha(1), issue: 101 });
  assert.equal(merge.members.length, 7);
});

test('a train has at most eight PRs', () => {
  assert.equal(decideLanding(Array.from({ length: 12 }, (_, n) => approved(n + 1)), null, false)[0].members.length, 8);
});

test('one approved PR, or one that has the newest main already, needs no train', () => {
  assert.deepEqual(decideLanding([], null, false), []);
  assert.deepEqual(decideLanding([approved(1)], null, false), [{ type: 'update-branch', pr: 1 }]);
  assert.deepEqual(decideLanding([approved(1), approved(2, { behind: false })], null, false), [{ type: 'merge', pr: 2, issue: 102 }]);
});

test('nothing starts while an approved PR is tested alone', () => {
  assert.deepEqual(decideLanding([approved(1), approved(2)], null, true), []);
});

test('only what was tested is merged: any other commit ends the train', () => {
  const both = [approved(1), approved(2)];
  for (const checks of ['pending', 'success', 'failure']) {
    assert.deepEqual(decideLanding(both, train([1, 2], { checks, onMain: false }), false), drop, 'main has moved');
    assert.deepEqual(decideLanding([approved(1), approved(2, { sha: sha(9) })], train([1, 2], { checks }), false), drop, 'a new commit');
    assert.deepEqual(decideLanding([approved(1)], train([1, 2], { checks }), false), drop, 'no longer approved, or merged already');
  }
  assert.deepEqual(decideLanding(both, train([]), false), drop, 'a text without members');
});

test('a PR approved later does not stop the train, but does not travel with it either', () => {
  const [merge] = decideLanding([approved(1), approved(2), approved(3)], train([1, 2]), false);
  assert.deepEqual(merge.members.map((m) => m.number), [1, 2]);
});

test('when they fail together, the oldest is tested alone, so the others never wait for a bad one for good', () => {
  const failed = train([1, 2, 3], { checks: 'failure' });
  assert.deepEqual(decideLanding([approved(1), approved(2), approved(3)], failed, false), [{ type: 'update-branch', pr: 1 }]);
  // Its new commit is being tested: the train is over, and nothing else starts
  assert.deepEqual(decideLanding([approved(2), approved(3)], failed, true), drop);
  assert.deepEqual(decideLanding([approved(2), approved(3)], null, true), []);
  // It was the bad one and went back to its builder: the others go on together
  assert.equal(decideLanding([approved(2), approved(3)], null, false)[0].type, 'start-train');
});

test('the text of the train names its PRs and closes no ticket', () => {
  const members = [{ number: 344, sha: sha(1) }, { number: 9, sha: sha(2) }];
  assert.deepEqual(trainMembers(trainText(members)), members);
  assert.doesNotMatch(trainText(members), /\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\b/i);
  assert.deepEqual(trainMembers('- #5 at main\nText #6 at ' + sha(3)), []);
  assert.deepEqual(trainMembers(null), []);
});
