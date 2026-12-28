import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideLanding, mainIsRed, trainMembers, trainText } from './train.mjs';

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

/**
 * Plays the orchestrator and CI against decideLanding until nothing is left to do (#368). Every run of the checks, on a
 * train or on one PR brought up to date, counts as one test run. `bad`: PRs that fail alone; `together`: pairs that
 * pass alone and fail together (they need the same tests); `conflicts`: pairs that change the same lines.
 */
function play(numbers, { bad = [], together = [], conflicts = [], red = () => false } = {}) {
  const main = ['start'];
  const prs = new Map(numbers.map((n) => [n, { number: n, sha: sha(n), base: 0, checks: 'success', testedWith: [] }]));
  const fails = (set) => set.some((n) => bad.includes(n)) || together.some(([a, b]) => set.includes(a) && set.includes(b));
  const clash = (a, b) => conflicts.some((pair) => pair.includes(a) && pair.includes(b));
  const log = { runs: 0, merged: [], back: [], landedUntested: [] };
  let train = null;
  let commits = 100;
  const merge = (n) => {
    const pr = prs.get(n);
    // Everything in main must have been part of the test that made it green
    if (main.some((m) => m !== 'start' && !pr.testedWith.includes(m))) log.landedUntested.push(n);
    main.push(n);
    log.merged.push(n);
    prs.delete(n);
  };
  for (let step = 0; step < 100; step++) {
    const mainRed = red(main, step);
    const approved = [...prs.values()].filter((p) => p.checks === 'success')
      .map((p) => ({ number: p.number, sha: p.sha, behind: p.base < main.length, issue: p.number + 100 }));
    const testing = [...prs.values()].some((p) => p.checks === 'pending');
    const current = train && { number: 90, branch: 'landing/1', members: train.members, checks: train.checks, onMain: train.base === main.length };
    const actions = decideLanding(approved, current, testing, mainRed);
    if (mainRed && log.merged.length) log.mergedOnRed = true;
    if (!actions.length && !testing && !(train?.checks === 'pending') && !mainRed) return log;
    if (mainRed && step > 20) return log;
    for (const action of actions) {
      if (action.type === 'start-train') {
        const joined = [];
        for (const m of action.members) if (!joined.some((j) => clash(j.number, m.number))) joined.push(m);
        train = { members: joined, base: main.length, checks: 'pending' };
        log.runs++;
      } else if (action.type === 'drop-train') train = null;
      else if (action.type === 'merge-train') {
        action.members.forEach((m) => merge(m.number));
        train = null;
      } else if (action.type === 'merge') merge(action.pr);
      else if (action.type === 'update-branch') {
        Object.assign(prs.get(action.pr), { sha: String(commits++).padStart(40, '0'), base: main.length, checks: 'pending' });
        log.runs++;
      }
    }
    // A PR that changes the same lines as one in main goes back to its builder
    for (const pr of prs.values()) {
      if (main.some((m) => clash(m, pr.number))) {
        prs.delete(pr.number);
        log.back.push(pr.number);
      }
    }
    // CI finishes everything that was started
    if (train?.checks === 'pending') {
      const set = [...main.slice(1), ...train.members.map((m) => m.number)];
      train.checks = fails(set) || red(main, step) ? 'failure' : 'success';
      if (train.checks === 'success') train.members.forEach((m) => { prs.get(m.number).testedWith = set; });
    }
    for (const pr of prs.values()) {
      if (pr.checks !== 'pending') continue;
      const set = [...main.slice(1), pr.number];
      if (fails(set) || red(main, step)) {
        prs.delete(pr.number);
        log.back.push(pr.number);
      } else Object.assign(pr, { checks: 'success', testedWith: set });
    }
  }
  throw new Error('the landing never ends');
}

const seven = [1, 2, 3, 4, 5, 6, 7];

test('seven approved, independent PRs are merged with at most three test runs', () => {
  const log = play(seven);
  assert.deepEqual(log.merged, seven);
  assert.ok(log.runs <= 3, `${log.runs} test runs`);
  assert.deepEqual(log.landedUntested, []);
});

test('two PRs that need the same tests are never merged without a test of both together', () => {
  // 2 and 5 pass alone, fail together: 2 lands, 5 is tested on top of it and goes back to its builder
  const log = play(seven, { together: [[2, 5]] });
  assert.deepEqual(log.landedUntested, []);
  assert.deepEqual(log.back, [5]);
  assert.deepEqual(log.merged, [1, 2, 3, 4, 6, 7]);
  // Two that work together are merged after one common test
  const fine = play([1, 2]);
  assert.deepEqual([fine.merged, fine.runs, fine.landedUntested], [[1, 2], 1, []]);
});

test('two PRs that change the same file are never merged without a test of both together', () => {
  // Conflicting lines: the second stays out of the train and goes back to its builder once the first has landed
  const log = play(seven, { conflicts: [[3, 6]] });
  assert.deepEqual(log.landedUntested, []);
  assert.deepEqual(log.back, [6]);
  assert.deepEqual(log.merged, [1, 2, 3, 4, 5, 7]);
});

test('when a common test fails, the PR that causes it goes back to its builder and the others still get merged', () => {
  for (const culprit of seven) {
    const log = play(seven, { bad: [culprit] });
    assert.deepEqual(log.back, [culprit], `culprit #${culprit}`);
    assert.deepEqual(log.merged, seven.filter((n) => n !== culprit), `culprit #${culprit}`);
    assert.deepEqual(log.landedUntested, []);
  }
});

test('a red main stops all merging until it is green', () => {
  // Red for good: nothing lands, no train starts, and no PR is blamed for main's fault
  const stuck = play(seven, { red: () => true });
  assert.deepEqual([stuck.merged, stuck.back, stuck.runs], [[], [], 0]);
  // Red for the first five looks: nothing starts before it is green, then all of them land
  const later = play(seven, { red: (main, step) => step < 5 });
  assert.deepEqual([later.merged, later.back, later.runs, later.mergedOnRed], [seven, [], 1, undefined]);
  // A train that is waiting is neither merged nor blamed while main is red
  const waiting = [approved(1), approved(2)];
  assert.deepEqual(decideLanding(waiting, train([1, 2]), false, true), []);
  assert.deepEqual(decideLanding(waiting, train([1, 2], { checks: 'failure' }), false, true), []);
  assert.deepEqual(decideLanding(waiting, null, false, true), []);
  // An outdated train is still given up
  assert.deepEqual(decideLanding(waiting, train([1, 2], { onMain: false }), false, true), drop);
  // Only the repair lands: green on top of the red main
  assert.deepEqual(decideLanding([approved(1), approved(2, { behind: false })], null, false, true), [{ type: 'merge', pr: 2, issue: 102 }]);
});

test('the newest finished run of CI on main decides whether main is red', () => {
  for (const conclusion of ['failure', 'timed_out', 'startup_failure']) assert.equal(mainIsRed({ conclusion }), true, conclusion);
  for (const conclusion of ['success', 'cancelled', 'skipped']) assert.equal(mainIsRed({ conclusion }), false, conclusion);
  assert.equal(mainIsRed(undefined), false, 'no run yet');
});

test('on a red main the repair lands first, also when main has moved since', () => {
  const others = [approved(1), approved(2, { behind: false })];
  const own = (behind) => approved(9, { repairs: true, behind });
  assert.deepEqual(decideLanding([...others, own(false)], null, false, true), [{ type: 'merge', pr: 9, issue: 109 }]);
  assert.deepEqual(decideLanding([...others, own(true)], null, false, true), [{ type: 'update-branch', pr: 9 }]);
  assert.deepEqual(decideLanding([...others, own(true)], null, true, true), []);
});
