import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decideAll, decideWithReasons } from './decide.mjs';
import { afterLimit, afterSuccess, limitOf, limitText, phaseOf, PROBE_MINUTES, resetIn, RETRY_MINUTES, STALE_MINUTES, startTry } from './limit.mjs';
import { due, REGULAR } from './pulse.mjs';
import { recordOf } from './run-record.mjs';
import { describe, limitNotice, waitingRecord, worthWriting } from './waiting.mjs';

const MIN = 60_000;
const NOW = Date.parse('2026-12-27T08:00:00Z');
const at = (minutes) => NOW + minutes * MIN;
const iso = (minutes) => new Date(at(minutes)).toISOString();
const ticket = (number, extra = {}) => ({
  number, title: `Ticket ${number}`, labels: ['agent:waiting', 'role:backend-developer'], body: `## Where to look\n- \`src/${number}.ts\``,
  milestone: 1, epic: true, updatedAt: NOW, trusted: true, ...extra,
});
const state = (extra) => ({ enabled: true, running: [], slots: 10, issues: [], prs: [], closedIssues: new Set(), ...extra });
const failed = (result, extra = {}) => JSON.stringify([{ type: 'system', subtype: 'init' }, { type: 'result', subtype: 'success', is_error: true, result, ...extra }]);

/** The orchestrator, the agents and `limit.json` as they work together (run.mjs, finish.mjs), on a clock of the test. */
function rehearsal(numbers) {
  const world = { limit: null, issues: numbers.map((n) => ticket(n)), running: [] };
  return {
    world,
    wake(minute) {
      const runs = decideAll(state({ ...world, now: at(minute) })).filter((a) => a.type === 'run');
      for (const a of runs) {
        if (a.probe) world.limit = startTry(world.limit, a, at(minute));
        world.running.push({ role: a.role, issue: a.issue, pr: a.pr });
        const issue = world.issues.find((i) => i.number === a.issue);
        Object.assign(issue, { labels: ['agent:working', 'role:backend-developer'], updatedAt: at(minute) });
      }
      return runs.map((a) => a.issue);
    },
    finish(number, minute, { log, modelStarted = minute - 1 } = {}) {
      const found = log && limitOf([log], at(minute));
      if (found) world.limit = afterLimit(world.limit, { now: at(minute), reset: found.reset });
      if (!log) world.limit = afterSuccess(world.limit, { now: at(minute), modelStartedAt: at(modelStarted) });
      world.running = world.running.filter((r) => r.issue !== number);
      if (log) Object.assign(world.issues.find((i) => i.number === number), { labels: ['agent:waiting', 'role:backend-developer'], updatedAt: at(minute) });
      else world.issues = world.issues.filter((i) => i.number !== number);
    },
  };
}
const LIMIT_LOG = failed("You've hit your weekly limit · resets 8pm (UTC)");

test('rehearsal: during a limit with four waiting tickets one run starts per try, for twelve hours', () => {
  const { world, wake, finish } = rehearsal([1, 2, 3, 4]);
  world.limit = afterLimit(null, { now: NOW });
  const tries = [];
  for (let minute = 1; minute < 12 * 60; minute += 5) {
    const started = wake(minute);
    assert.ok(started.length <= 1, `${started.length} runs at minute ${minute}`);
    if (!started.length) continue;
    tries.push(minute);
    assert.deepEqual(wake(minute + 1), [], 'the others wait for the try');
    finish(started[0], minute + 2, { log: LIMIT_LOG });
    assert.deepEqual(wake(minute + 3), [], 'the try met the limit');
  }
  assert.ok(tries.length >= 18 && tries.length <= 24, `${tries.length} tries`);
  assert.equal(world.limit.since, iso(0), 'since stays the first time');
});

test('rehearsal: after the first success the other three start at the next wake-up', () => {
  const { world, wake, finish } = rehearsal([1, 2, 3, 4]);
  // The others went to rest only just now, so their own 30 minutes are not over either
  world.limit = afterLimit(null, { now: NOW, reset: at(4) });
  const [first, ...more] = wake(6);
  assert.deepEqual(more, []);
  finish(first, 10);
  assert.equal(phaseOf(world.limit, at(10)), 'over');
  assert.deepEqual(wake(10), [1, 2, 3, 4].filter((n) => n !== first));
});

test('rehearsal: a try that works longer than a limit takes to show frees the others before it ends', () => {
  const { wake, world } = rehearsal([1, 2, 3, 4]);
  world.limit = afterLimit(null, { now: NOW, reset: at(4) });
  assert.equal(wake(6).length, 1);
  assert.deepEqual(wake(6 + PROBE_MINUTES - 1), []);
  assert.equal(wake(6 + PROBE_MINUTES).length, 3);
});

test('the usual number of agents still holds after the limit', () => {
  const limit = { ...afterLimit(null, { now: NOW }), endedAt: iso(20) };
  assert.equal(decideAll(state({ now: at(21), slots: 2, limit, issues: [1, 2, 3, 4].map((n) => ticket(n)) })).length, 2);
});

test('PRs count too: three reviews of one PR are one try, and landing goes on', () => {
  const limit = afterLimit(null, { now: NOW });
  const pr = (number, extra) => ({
    number, branch: `feature/${number}-x`, checks: 'success', files: [`tools/x${number}.mjs`, 'frontend/src/A.tsx'], reviews: {}, createdAt: NOW, updatedAt: NOW,
    sameFailureCount: 0, conflicting: false, behind: false, ...extra,
  });
  const done = pr(51, { files: ['docs/a.md'], reviews: { 'code-reviewer': 'success' } });
  const decided = (minute) => decideAll(state({ now: at(minute), limit, issues: [ticket(50), ticket(51)], prs: [pr(50), done] })).map((a) => a.role ?? a.type);
  assert.deepEqual(decided(10), ['merge']);
  assert.deepEqual(decided(RETRY_MINUTES), ['merge', 'code-reviewer']);
});

test('a PR older than a day does not pause three hours more because the limit stopped its repair', () => {
  const old = { number: 50, branch: 'feature/1-x', checks: 'failure', files: ['src/1.ts'], reviews: {}, createdAt: at(-3000), updatedAt: at(-300), sameFailureCount: 0, conflicting: false, behind: false };
  const limit = { ...afterLimit(null, { now: NOW }), endedAt: iso(40) };
  const decided = (l) => decideAll(state({ now: at(41), limit: l, issues: [ticket(1)], prs: [old] })).length;
  assert.equal(decided(limit), 1);
  assert.equal(decided(null), 0);
});

test('a crash for another reason is not taken for the limit', () => {
  const crashes = [
    '', '{broken', '[]',
    failed('Internal error: tool failed'),
    failed('API Error: 500', { num_turns: 429, duration_ms: 529 }),
    failed('API Error: 529 overloaded_error'),
    failed('invalid api key'),
    failed('Reached the usage limit of turns', { subtype: 'error_max_turns' }),
    JSON.stringify([{ type: 'assistant', message: 'usage limit reached' }]), // cancelled while it wrote about a limit
    JSON.stringify([{ type: 'result', is_error: false, result: 'weekly limit handled' }]),
    JSON.stringify([{ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning' } }, { type: 'result', is_error: true, result: 'API Error: 429' }]),
  ];
  for (const log of crashes) assert.equal(limitOf([log, undefined], NOW), null, log);
  // finish.mjs changes the state only for an answer or a limit
  const finish = readFileSync(new URL('./finish.mjs', import.meta.url), 'utf8');
  assert.match(finish, /if \(!result && !found\) return;/);
  assert.equal(recordOf({ mode: 'build', result: null, planOutcome: 'failure', logs: [crashes[3]] }).result, 'crashed');
});

test('the limit is read from the last message of the log, of the plan or of the backup key', () => {
  for (const text of ["You've hit your session limit", 'Claude usage limit reached', "You've reached your Opus limit", "You're out of extra usage"]) {
    assert.deepEqual(limitOf([failed(text)], NOW), { reset: null }, text);
  }
  assert.deepEqual(limitOf([LIMIT_LOG, failed('Credit balance is too low')], NOW), { reset: Date.parse('2026-12-27T20:00:00Z') });
  const event = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: at(90) / 1000 } };
  assert.deepEqual(limitOf([JSON.stringify([event, { type: 'result', is_error: true, result: 'API Error: 429' }])], NOW), { reset: at(90) });
});

test('the time of the reset', () => {
  const read = (text) => { const ms = resetIn(text, NOW); return ms && new Date(ms).toISOString().slice(0, 16); };
  assert.equal(read('resets 3:45pm (UTC)'), '2026-12-27T15:45');
  assert.equal(read('resets 7am'), '2026-12-28T07:00', 'already past today');
  assert.equal(read('resets 12am (UTC)'), '2026-12-28T00:00');
  assert.equal(read('resets Dec 28, 9pm (UTC)'), '2026-12-28T21:00');
  assert.equal(read('resets Jan 2 at 9am (UTC)'), '2027-01-02T09:00');
  assert.equal(read('usage limit reached|1798400000'), new Date(1_798_400_000_000).toISOString().slice(0, 16));
  for (const text of ['', 'resets soon', 'resets 9pm (Europe/Sofia)', 'resets 25pm', 'resets Foo 3, 9pm']) assert.equal(read(text), null, text);
  assert.deepEqual(limitOf([failed('usage limit reached|1000000000')], NOW), { reset: null }, 'a time in the past is no reset');
});

test('the next try is after half an hour, or right after an earlier reset; a later reset does not stop the tries', () => {
  assert.equal(afterLimit(null, { now: NOW }).nextTry, iso(30));
  assert.equal(afterLimit(null, { now: NOW, reset: at(10) }).nextTry, iso(11));
  assert.equal(afterLimit(null, { now: NOW, reset: at(600) }).nextTry, iso(30));
});

test('when the state is older than the next try, it holds nothing back', () => {
  const limit = afterLimit(null, { now: NOW });
  const started = (l, minute) => decideAll(state({ now: at(minute), limit: l, issues: [1, 2, 3, 4].map((n) => ticket(n)) })).length;
  assert.equal(started(limit, RETRY_MINUTES - 1), 0);
  assert.equal(started(limit, RETRY_MINUTES), 1, 'the try is due');
  assert.equal(started(limit, RETRY_MINUTES + STALE_MINUTES), 4, 'nobody made the try');
  const trying = startTry(limit, { role: 'debugger', issue: 9, pr: null }, at(RETRY_MINUTES));
  assert.equal(started(trying, RETRY_MINUTES + PROBE_MINUTES - 1), 0);
  assert.equal(started(trying, RETRY_MINUTES + PROBE_MINUTES), 4, 'the try left no answer');
  for (const broken of [null, {}, { nextTry: 'x' }, []]) assert.equal(phaseOf(broken, NOW), 'over');
  assert.equal(afterLimit(limit, { now: at(600) }).since, iso(600), 'a limit long after counts from its own start');
});

test('a run that began before the limit does not end it, and an ended state is left alone', () => {
  const limit = afterLimit(null, { now: NOW });
  assert.equal(afterSuccess(limit, { now: at(1), modelStartedAt: at(-20) }), limit);
  assert.equal(afterSuccess(limit, { now: at(1), modelStartedAt: NaN }), limit);
  assert.equal(afterSuccess(null, { now: at(1), modelStartedAt: NOW }), null);
  const ended = afterSuccess(limit, { now: at(33), modelStartedAt: at(31) });
  assert.equal(ended.endedAt, iso(33));
  assert.equal(afterSuccess(ended, { now: at(40), modelStartedAt: at(35) }), ended);
  assert.equal(startTry(ended, { role: 'debugger' }, at(41)), ended);
});

test('no regular role starts while the limit lasts; the other regular work does', () => {
  const regular = REGULAR.filter((x) => ['improver', undefined].includes(x.role));
  const names = (limit, minute) => due({ now: at(minute), last: new Map(), regular, limit }).map((x) => x.role ?? x.file);
  const limit = afterLimit(null, { now: NOW });
  assert.ok(!names(limit, 5).includes('improver'));
  assert.ok(names(limit, 5).includes('unstick.yml'));
  assert.ok(names({ ...limit, endedAt: iso(4) }, 5).includes('improver'));
});

test('the notice says since when the limit holds and when the next try is, and every ticket says what it waits for', () => {
  const limit = afterLimit(null, { now: NOW, reset: at(720) });
  const issues = [1, 2, 3, 4].map((n) => ticket(n));
  const recordAt = (minute, l, previous = null) => {
    const s = state({ now: at(minute), limit: l, issues });
    return waitingRecord(decideWithReasons(s).reasons, { now: s.now, limit: l, previous });
  };
  const one = recordAt(5, limit);
  assert.equal(one.limit.text, 'The plan has no capacity since 2026-12-27 08:00 UTC. Next try: about 2026-12-27 08:30 UTC, with one run. The plan names 2026-12-27 20:00 UTC as its reset.');
  assert.deepEqual(one.tickets.map((t) => t.reason), Array(4).fill('the plan has no capacity: the next try is about 08:30 UTC, with one run'));
  assert.match(limitNotice(one), /^::: warning The agents wait for the plan\nThe plan has no capacity since 2026-12-27 08:00 UTC\./);
  const trying = startTry(limit, { role: 'backend-developer', issue: 1, pr: null }, at(31));
  assert.match(limitText(trying, at(32)), /Next try: running since 2026-12-27 08:31 UTC with ticket #1; .* by about 2026-12-27 08:46 UTC\./);
  assert.equal(describe({ kind: 'limit', trying: trying.trying }), 'the plan has no capacity: waits for the try with ticket #1');
  assert.equal(worthWriting({ ...one, limit: null }, one), true, 'a change of the limit is written at once');
  assert.equal(recordAt(5, null).limit, null);
  assert.equal(limitNotice(recordAt(5, null)), '');
});
