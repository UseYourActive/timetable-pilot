import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideAll } from './decide.mjs';
import { carryOutOwner, guardOf, handedCommits, isAgentPr, ownerComment, planOwner, readGuard, recordPaths, withOwner } from './guard-owner.mjs';

const BOT = 'timetable-builder[bot]';
const SHA = '1537c622aa00bb11cc22dd33ee44ff5566778899';
const MARK = `<!-- guard-to-owner: ${SHA} -->\nText`;
const MESSAGE = 'The number of tests drops from 259 to 235 in the changed files';
const NOW = Date.parse('2027-01-01T01:30:00Z');

const check = (name, conclusion, id = 1) => ({ id, name, conclusion, status: conclusion ? 'completed' : 'in_progress' });
const GREEN = [check('ci-ok', 'success')];
const red = { context: 'gate-guard', state: 'failure', created_at: '2026-12-31T20:12:32Z', description: MESSAGE, target_url: 'https://example.org/guard' };
/** The first run of PR #1004. */
const first = {
  id: 53031639886, status: 'completed', conclusion: 'success', created_at: '2026-12-31T20:15:01Z', updated_at: '2026-12-31T20:31:00Z', run_attempt: 1,
  display_title: 'backend-developer · issue 1003 · PR 1004 · checks-failed', html_url: 'https://github.com/o/r/actions/runs/53031639886',
};
const ticket = (labels = ['agent:waiting', 'role:frontend-developer']) => ({ number: 1003, labels, body: '', milestone: 1, updatedAt: NOW - 60_000, trusted: true, epic: true });
const comment = (body, login = BOT) => ({ body, user: { login } });

/** The state as run.mjs reads it, from what GitHub answers; `asked` lists what was read. */
async function read({ issue = ticket(), labels = [], runs = GREEN, statuses = [red], finished = [first], comments = [], results = { [first.id]: 'done' }, pr = {}, bot = BOT } = {}) {
  const asked = [];
  const own = {
    number: 1004, sha: SHA, branch: issue ? 'feature/1003-remove' : 'maintenance/clean', files: ['tools/a.mjs'], conflicting: false, behind: false,
    checks: 'failure', reviews: {}, sameFailureCount: 0, createdAt: NOW - 3_600_000, updatedAt: NOW - 3_600_000, ...pr,
  };
  const github = {
    comments: async (n) => { asked.push(`comments ${n}`); return comments; },
    readFile: async (path) => {
      asked.push(path);
      const result = path.startsWith('runs/2026-12-31/') ? results[/(\d+)-\d+\.json$/.exec(path)[1]] : undefined;
      return result ? { record: { result } } : null;
    },
    log: (line) => asked.push(line),
  };
  const guard = await readGuard({ pr: own, issue, labels, runs, statuses, finished, bot }, github);
  const state = { enabled: true, running: [], slots: 3, now: NOW, issues: issue ? [issue] : [], prs: [{ ...own, guard }], closedIssues: new Set() };
  return { guard, state, asked };
}

test('PR #1004: no run starts, and it goes to the owner exactly once', async () => {
  const { state } = await read();
  assert.deepEqual(decideAll(state), []);
  const { handOvers, takeBacks } = planOwner(state);
  assert.deepEqual(handOvers.map((h) => [h.target, h.pr]), [[1003, 1004]]);
  assert.deepEqual(takeBacks, []);
  const after = await read({ issue: ticket(['needs-owner']), comments: [comment(handOvers[0].comment)] });
  assert.deepEqual(decideAll(after.state), []);
  assert.deepEqual(planOwner(after.state), { handOvers: [], takeBacks: [] });
});

test('the first builder still starts: no finished run for failed checks after the status of the guard', async () => {
  const cases = {
    'no run': [],
    'before the status': [{ ...first, created_at: '2026-12-31T20:12:00Z' }],
    'another PR': [{ ...first, display_title: first.display_title.replace('1004', '1005') }],
    'another reason': [{ ...first, display_title: first.display_title.replace('checks-failed', 'merge-conflict') }],
    'still running': [{ ...first, status: 'in_progress' }],
  };
  for (const [name, finished] of Object.entries(cases)) {
    const { state } = await read({ finished, issue: ticket(['agent:working']) });
    assert.deepEqual(decideAll(state).map((a) => [a.pr, a.reason]), [[1004, 'checks-failed']], name);
    assert.deepEqual(planOwner(state).handOvers, [], name);
  }
});

test('only a run in which the model answered counts as a look', async () => {
  for (const [result, looked] of Object.entries({ done: true, 'no-change': true, 'out-of-tokens': false, crashed: false, rehearsal: false, missing: false })) {
    const { state } = await read({ issue: ticket(['agent:working']), results: result === 'missing' ? {} : { [first.id]: result } });
    assert.equal(decideAll(state).length, looked ? 0 : 1, result);
    assert.equal(planOwner(state).handOvers.length, looked ? 1 : 0, result);
  }
  const second = { ...first, id: 2 };
  assert.equal((await read({ finished: [second, first], results: { 2: 'crashed', [first.id]: 'done' } })).guard.look.id, first.id, 'an earlier look counts');
});

test('the record of a run that ended after midnight is under the next day', () => {
  assert.deepEqual(recordPaths({ ...first, created_at: '2026-12-31T23:50:00Z', updated_at: '2027-01-01T00:20:00Z' }),
    [`runs/2027-01-01/${first.id}-1.json`, `runs/2026-12-31/${first.id}-1.json`]);
});

test('another red check starts a builder as today, and a running one only lets the PR wait', async () => {
  const failed = await read({ runs: [check('ci-ok', null), check('docs', 'failure')], issue: ticket(['agent:working']) });
  assert.equal(failed.guard.alone, false);
  assert.deepEqual(failed.asked, [], 'nothing is read for it');
  assert.equal(decideAll(failed.state)[0].reason, 'checks-failed');
  const running = await read({ runs: [check('ci-ok', null)] });
  assert.deepEqual(decideAll(running.state), []);
  assert.deepEqual(planOwner(running.state).handOvers, []);
});

test('a merge conflict goes to a builder and not to the owner; a new commit is judged from the beginning', async () => {
  const conflict = await read({ pr: { conflicting: true }, issue: ticket(['agent:working']) });
  assert.equal(decideAll(conflict.state)[0].reason, 'merge-conflict');
  assert.deepEqual(planOwner(conflict.state).handOvers, []);
  const pushed = await read({ pr: { sha: 'abc123' }, comments: [comment(MARK)], statuses: [{ ...red, created_at: '2027-01-01T01:00:00Z' }], issue: ticket(['agent:working']) });
  assert.equal(decideAll(pushed.state)[0].reason, 'checks-failed');
});

test('the mark of the bot holds the commit, also without the run; the mark of another account changes nothing', async () => {
  const own = await read({ finished: [], comments: [comment(MARK)], issue: ticket(['needs-owner']) });
  assert.deepEqual(decideAll(own.state), []);
  assert.deepEqual(planOwner(own.state), { handOvers: [], takeBacks: [] });
  for (const other of [comment(MARK, 'somebody'), comment(`> ${MARK}`)]) {
    assert.equal(decideAll((await read({ finished: [], comments: [other], issue: ticket(['agent:working']) })).state).length, 1);
    assert.equal(planOwner((await read({ comments: [other] })).state).handOvers.length, 1);
  }
  assert.equal(handedCommits([{ body: MARK, user: null }], undefined).size, 0, 'without the name of the bot nobody is trusted');
});

test('it comes back from the owner with a new commit or a guard that is not red, and only after a hand-over of the bot', async () => {
  const issue = ticket(['needs-owner']);
  const comments = [comment(MARK)];
  const back = async (x) => planOwner((await read({ issue, comments, ...x })).state).takeBacks;
  const taken = [{ target: 1003, pr: 1004 }];
  const green = [{ ...red, state: 'success' }, red];
  assert.deepEqual(await back({ pr: { sha: 'abc123' }, finished: [] }), taken, 'new commit');
  assert.deepEqual(await back({ statuses: green }), taken, 'green');
  assert.deepEqual(await back({ pr: { sha: 'abc123' }, statuses: [] }), taken, 'new commit, guard not ready');
  assert.deepEqual(await back({}), [], 'nothing changed');
  for (const other of [[], [comment(MARK, 'somebody')]]) assert.deepEqual(await back({ statuses: green, comments: other }), []);
  assert.deepEqual(await back({ statuses: green, issue: ticket([]) }), [], 'no label');
});

test('a second PR of the ticket does not take it back while the first still waits', async () => {
  const waiting = (await read({ issue: ticket(['needs-owner']), comments: [comment(MARK)] })).state;
  const other = (await read({ issue: ticket(['needs-owner']), comments: [comment(MARK)], statuses: [{ ...red, state: 'success' }], pr: { number: 1005 } })).state;
  assert.deepEqual(planOwner({ ...waiting, prs: [...waiting.prs, ...other.prs] }).takeBacks, []);
});

test('a PR without a ticket gets the hand-over itself', async () => {
  const { state, asked } = await read({ issue: null });
  assert.equal(asked[0], 'comments 1004');
  const [h] = planOwner(state).handOvers;
  assert.equal(h.target, 1004);
  assert.match(h.comment, /role `backend-developer`, PR `1004` and the reason `changes-requested`/);
  const back = await read({ issue: null, labels: ['needs-owner'], comments: [comment(MARK)], statuses: [{ ...red, state: 'success' }] });
  assert.deepEqual(planOwner(back.state).takeBacks, [{ target: 1004, pr: 1004 }]);
  assert.deepEqual(['maintenance/x', 'feature/7-x', 'dependabot/x', 'owner-idea'].map(isAgentPr), [true, true, false, false]);
});

test('a blocked ticket stays with the ticket writer', async () => {
  assert.deepEqual(planOwner((await read({ issue: ticket(['agent:blocked']) })).state).handOvers, []);
});

test('a quiet PR costs no request, and a fault of GitHub starts nothing and hands nothing over', async () => {
  assert.deepEqual((await read({ statuses: [{ ...red, state: 'success' }] })).asked, []);
  const pr = { number: 1004, sha: SHA, files: [] };
  const lines = [];
  const guard = await readGuard({ pr, issue: ticket(), labels: [], runs: GREEN, statuses: [red], finished: [first], bot: BOT },
    { comments: async () => { throw new Error('502'); }, readFile: async () => null, log: (l) => lines.push(l) });
  assert.equal(guard.held, true);
  assert.match(lines[0], /^::warning::.*#1004.*502/);
  assert.deepEqual(planOwner({ issues: [ticket()], prs: [{ ...pr, guard }] }), { handOvers: [], takeBacks: [] });
});

test('the guard is alone when nothing else failed', () => {
  const of = (runs, statuses = [red]) => { const g = guardOf(runs, statuses); return [g.red, g.alone, g.rest]; };
  assert.deepEqual(of(GREEN), [true, true, 'success']);
  assert.deepEqual(of([]), [true, true, 'pending']);
  assert.deepEqual(of([check('ci-ok', 'failure')]), [true, false, 'failure']);
  assert.deepEqual(of(GREEN, []), [false, false, 'success']);
});

test('the comment has all parts, and the message of the guard has no effect', async () => {
  const { state } = await read({ pr: { reviews: { 'code-reviewer': 'success' } }, statuses: [{ ...red, description: 'Ask @somebody ```\n**now**' }] });
  const text = ownerComment(state.prs[0], state.issues[0]);
  assert.ok(text.startsWith(`<!-- guard-to-owner: ${SHA} -->\n`));
  assert.match(text, /PR #1004/);
  assert.ok(text.includes(`commit ${SHA}`));
  assert.ok(text.includes('\n````text\nAsk @somebody ``` **now**\n````\n'), 'a longer fence than any in the message');
  assert.ok(text.includes(first.html_url));
  assert.match(text, /missing on this commit: security-reviewer\n/);
  assert.match(text, /\*\*Accept:\*\* close the PR and open one from the same branch \(`feature\/1003-remove`\) with the owner's own account/);
  assert.match(text, /\*\*Send it back:\*\*.*workflow "Agent" by hand with role `frontend-developer`, ticket `1003`, PR `1004` and the reason `changes-requested`/);
});

/** A GitHub that notes every write and refuses those that `fails` matches. */
function fake(fails = () => false) {
  const calls = [];
  const call = (text) => { calls.push(text); if (fails(text)) throw new Error('refused'); };
  return {
    calls,
    api: async (path, { method, body }) => call(`${method} ${path} ${body.assignees ?? body.body}`),
    setLabels: async (n, { add = [], remove = [] }) => call(`labels ${n} +${add} -${remove}`),
  };
}
const PLAN = { handOvers: [{ target: 1, pr: 11, comment: 'text' }, { target: 2, pr: 12, comment: 'text' }], takeBacks: [{ target: 3, pr: 13 }, { target: 4, pr: 14 }] };

test('label and assignee come first and the comment last; when it comes back the label goes last', async () => {
  const github = fake();
  const done = await carryOutOwner({ handOvers: PLAN.handOvers.slice(0, 1), takeBacks: PLAN.takeBacks.slice(0, 1) }, { ...github, owner: 'me', dryRun: false, log: () => {} });
  assert.deepEqual(github.calls, [
    'labels 1 +needs-owner -agent:working,agent:waiting', 'POST /{repo}/issues/1/assignees me', 'POST /{repo}/issues/1/comments text',
    'DELETE /{repo}/issues/3/assignees me', 'labels 3 + -needs-owner',
  ]);
  assert.deepEqual(done, { handed: [1], taken: [3] });
});

test('a failing label, assignee or comment warns and the other tickets go on', async () => {
  for (const part of ['labels 1 ', 'issues/1/assignees', 'issues/1/comments', 'issues/3/assignees', 'labels 3 ']) {
    const lines = [];
    const done = await carryOutOwner(PLAN, { ...fake((c) => c.includes(part)), owner: 'me', dryRun: false, log: (l) => lines.push(l) });
    assert.deepEqual([...done.handed, ...done.taken], [1, 2, 3, 4].filter((n) => !part.includes(n)), part);
    assert.equal(lines.filter((l) => l.startsWith('::warning::')).length, 1, part);
  }
});

test('a dry run writes nothing', async () => {
  const github = fake();
  await carryOutOwner(PLAN, { ...github, owner: 'me', dryRun: true, log: () => {} });
  assert.deepEqual(github.calls, []);
});

test('the state after it has the new labels', () => {
  const state = { issues: [{ number: 1, labels: ['agent:waiting', 'P1'] }, { number: 3, labels: ['needs-owner', 'P2'] }, { number: 5, labels: ['needs-owner'] }] };
  assert.deepEqual(withOwner(state, { handed: [1], taken: [3] }).issues.map((i) => i.labels), [['P1', 'needs-owner'], ['P2'], ['needs-owner']]);
});
