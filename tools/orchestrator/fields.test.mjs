import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as fields from './fields.mjs';

const issue = (number, extra = {}) => ({
  number, title: `t${number}`, state: 'open', stateReason: null, labels: [], milestone: null, type: null, parent: null,
  closedBy: [], refs: [], comments: [], ...extra,
});
const MILESTONES = new Set(['M0 Foundation', 'M4 Exams', 'Thesis document', 'History']);
const epic = (number, title, extra = {}) => issue(number, { title, labels: ['epic'], ...extra });
const run = (issues, extra = {}) => fields.plan({ issues, milestones: MILESTONES, ...extra });
const PR = (number, extra = {}) => ({ number, pr: true, merged: true, branch: 'other', title: 'x', ...extra });

test('the type comes from the label type:, Task for decisions, updates and epics', () => {
  const issues = [
    issue(1, { labels: ['type:feature', 'P1'] }), issue(2, { labels: ['type:bug'] }), issue(3, { labels: ['type:decision'] }),
    issue(4, { labels: ['type:dependency'] }), epic(5, 'Epic: exam schedules'), issue(6, { labels: ['idea'] }),
    issue(7, { title: 'Fix the workflow "Nightly" on main' }), issue(8, { title: 'Use the wrapper' }), issue(9, { labels: ['type:bug'], type: 'Feature' }),
  ];
  assert.deepEqual(run(issues).type.map((t) => `${t.number}:${t.name}`), ['1:Feature', '2:Bug', '3:Task', '4:Task', '5:Task', '6:Feature', '7:Bug', '8:Task']);
});

test('open and closed tickets get the milestone of their epic; a type already there stays', () => {
  const issues = [epic(100, 'Epic: exam schedules', { milestone: 'M4 Exams' }), issue(1, { parent: 100 }),
    issue(2, { parent: 100, state: 'closed', stateReason: 'completed', closedBy: [9] }), issue(3, { parent: 100, milestone: 'M0 Foundation' })];
  assert.deepEqual(run(issues).milestone, [{ number: 1, title: 'M4 Exams' }, { number: 2, title: 'M4 Exams' }]);
});

test('an epic without a milestone gets the one of its rule, else the one most of its tickets have', () => {
  const issues = [epic(100, 'Epic: diploma thesis'), epic(101, 'Epic: see how it runs'), issue(1, { parent: 101, milestone: 'M4 Exams' }),
    issue(2, { parent: 101, milestone: 'M4 Exams' }), issue(3, { parent: 101, milestone: 'Thesis document' }), issue(4, { parent: 101 })];
  assert.deepEqual(run(issues).milestone, [{ number: 100, title: 'Thesis document' }, { number: 101, title: 'M4 Exams' }, { number: 4, title: 'M4 Exams' }]);
});

test('a later part of an epic gets the milestone of the first, also without tickets (#864)', () => {
  const issues = [epic(100, 'Epic: diploma thesis, part 2'), epic(101, 'Epic: exam schedules, part 3'), issue(1, { parent: 101 })];
  assert.deepEqual(run(issues).milestone, [{ number: 100, title: 'Thesis document' }, { number: 101, title: 'M4 Exams' }, { number: 1, title: 'M4 Exams' }]);
});

test('no matching milestone: the default one, and when even that is missing the field stays empty with a reason', () => {
  const issues = [epic(100, 'Epic: online', { milestone: 'Gone' }), issue(1, { parent: 100 }), issue(2, { labels: ['idea'] })];
  assert.deepEqual(run(issues).milestone, [{ number: 1, title: 'M0 Foundation' }, { number: 2, title: 'M0 Foundation' }]);
  const none = fields.plan({ issues, milestones: new Set() });
  assert.deepEqual(none.milestone, []);
  assert.deepEqual(none.kept, ['milestone of #1: no milestone exists', 'milestone of #2: no milestone exists']);
});

test('a finished ticket shows its pull request: by branch, by title, or for an update the one it analysed', () => {
  const closed = (number, extra) => issue(number, { state: 'closed', stateReason: 'completed', ...extra });
  const issues = [
    closed(40, { refs: [PR(7, { title: 'feat: a (#40)' }), PR(6, { branch: 'feature/40-thing' })] }),
    closed(41, { refs: [PR(8, { title: 'fix: b (#41)' }), PR(9, { merged: false, branch: 'feature/41-x' })] }),
    closed(42, { labels: ['type:dependency'], refs: [PR(70, { merged: false, branch: 'dependabot/npm/x' })] }),
    closed(43, { closedBy: [5] }), closed(44, { comments: [`${fields.MARK}\nDevelopment: #3.`] }), issue(45, { refs: [PR(10, { branch: 'feature/45-a' })] }),
  ];
  assert.deepEqual(run(issues).comment, [
    { number: 40, body: `${fields.MARK}\nDevelopment: #6.` },
    { number: 41, body: `${fields.MARK}\nDevelopment: #8.` },
    { number: 42, body: `${fields.MARK}\nDevelopment: #70 (the update this ticket analysed).` },
  ]);
});

test('a finished ticket without a pull request says why: closed idea, history, not planned, none found; epics need none', () => {
  const closed = (number, extra) => issue(number, { state: 'closed', stateReason: 'completed', ...extra });
  const issues = [
    epic(100, 'Epic: x', { state: 'closed' }),
    closed(1, { labels: ['idea'], refs: [{ number: 100, pr: false }, { number: 5, pr: false }], comments: ['Turned into #6 under #100.'] }),
    closed(2, { labels: [] }), closed(3, { labels: ['retrospective'], milestone: 'History' }),
    closed(4, { labels: ['type:feature'], stateReason: 'not_planned' }), closed(7, { labels: ['type:feature'] }),
  ];
  const why = run(issues).comment.map((c) => `${c.number} ${c.body.replace(`${fields.MARK}\n`, '')}`);
  assert.deepEqual(why, [
    '1 No pull request: this idea was closed and handed on to #6, where the work and its pull request are.',
    '2 No pull request: this idea was closed (completed) without becoming a ticket.',
    '3 No pull request: the work was done before tickets were used; the commits are listed in the text.',
    '4 No pull request: the ticket was closed as not planned.',
    '7 No pull request: no merged pull request names this ticket in its branch (feature/7-…) or title.',
  ]);
});

test('a closed idea names only the tickets it became, not the ones its comments mention in passing', () => {
  const idea = (number, comments, refs = []) => issue(number, { state: 'closed', stateReason: 'completed', labels: ['idea'], comments, refs });
  const issues = [
    epic(163, 'Epic: editing', { state: 'closed' }),
    idea(86, [
      'Accepted. No ticket scores the official timetable: #52 compares branches, and #7 analysed the sheets by hand.',
      'Turned into one ticket, following the judge\'s narrower scope: #89 (tool that scores #7 from `_official`).\n\n'
        + '**Assumptions**\n- Left out while #34, #46, #25 and #31 are open.\n- P3, milestone M1 (next to #52).',
    ], [{ number: 52, pr: false }, { number: 335, pr: false }]),
    idea(178, ['Split into two tickets under the epic #163 (change a timetable by hand), P3:\n\n'
      + '- #183: a comparer of two timetables (default: the source).\n- **#184**: a line in the dialog. Depends on #183 and #27.\n\n'
      + 'Assumptions: #27 has no dialog yet.']),
    idea(281, ['Turned into #282 (under epic #167), which raises the plan after #114 is merged.']),
    idea(289, ['Already covered, so this idea is closed as a duplicate:\n- #282 raises 4.1 (estimate after #114).\n- #288 raises 4.3.']),
    idea(303, ['Closed as a duplicate of #304 and #305; see also #292.']),
    idea(338, ['Not planned: the release notes already say it, as #52 shows.'], [{ number: 52, pr: false }]),
  ];
  const why = run(issues).comment.map((c) => `${c.number}${c.body.replace(`${fields.MARK}\nNo pull request: this idea was closed`, '')}`);
  assert.deepEqual(why, [
    '86 and handed on to #89, where the work and its pull request are.',
    '178 and handed on to #183, #184, where the work and its pull request are.',
    '281 and handed on to #282, where the work and its pull request are.',
    '289 and handed on to #282, #288, where the work and its pull request are.',
    '303 and handed on to #304, #305, where the work and its pull request are.',
    '338 (completed); its comments name no ticket it became.',
  ]);
});

test('a second run changes nothing, and the count shows every field filled', async () => {
  const issues = [epic(100, 'Epic: exam schedules'), issue(1, { parent: 100, labels: ['type:feature'] }),
    issue(2, { parent: 100, labels: ['idea'], state: 'closed', stateReason: 'not_planned' })];
  const first = run(issues);
  assert.equal(fields.countLine(fields.count({ issues }, first)),
    '3 tickets: 3 with a type, 3 with a milestone; 1 finished, 1 of them show their pull request or why there is none');
  const after = issues.map((i) => ({ ...i, type: first.type.find((t) => t.number === i.number).name,
    milestone: first.milestone.find((m) => m.number === i.number).title,
    comments: first.comment.filter((c) => c.number === i.number).map((c) => c.body) }));
  assert.deepEqual(run(after), { type: [], milestone: [], comment: [], kept: [] });
});

test('only the fields are written: no text, no state, so no closed ticket is opened', async () => {
  const calls = [];
  const issues = [issue(1, { state: 'closed', stateReason: 'not_planned', labels: ['type:bug'] })];
  await fields.apply(run(issues), { call: async (path, options) => calls.push([path, options]), numbers: new Map([['M0 Foundation', 1]]), pause: async () => {} });
  assert.deepEqual(calls, [
    ['/{repo}/issues/1', { method: 'PATCH', body: { type: 'Bug' } }],
    ['/{repo}/issues/1', { method: 'PATCH', body: { milestone: 1 } }],
    ['/{repo}/issues/1/comments', { method: 'POST', body: { body: `${fields.MARK}\nNo pull request: the ticket was closed as not planned.` } }],
  ]);
  for (const [path, { body }] of calls.filter(([p]) => !p.endsWith('/comments'))) assert.deepEqual(Object.keys(body).filter((k) => ['body', 'state', 'title'].includes(k)), [], path);
});

test('no right to set the type: the other types are left out with a reason, the milestones still come', async () => {
  const calls = [];
  const call = async (path, options) => {
    if (options.body.type) throw new Error(`PATCH ${path}: 403 {"message":"Resource not accessible by integration"}`);
    calls.push(path);
  };
  const issues = [issue(1), issue(2)];
  const done = await fields.apply(run(issues), { call, numbers: new Map([['M0 Foundation', 1]]), pause: async () => {} });
  assert.deepEqual(done.type, []);
  assert.match(done.kept[0], /^type: GitHub refused it for #1 \(403 .*\); the app may not set the type$/);
  assert.deepEqual(calls, ['/{repo}/issues/1', '/{repo}/issues/2']);
  const planned = run(issues, { canType: false });
  assert.deepEqual([planned.type, planned.kept], [[], ['type: the app may not set the type of a ticket']]);
});

test('other errors of GitHub stop the run', async () => {
  const call = async () => { throw new Error('PATCH /x: 500 boom'); };
  await assert.rejects(fields.apply(run([issue(1)]), { call, numbers: new Map(), pause: async () => {} }), /500/);
});

test('the answer of GitHub becomes a ticket; references from other repositories are left out', () => {
  const node = {
    number: 5, title: 'T', state: 'CLOSED', stateReason: 'NOT_PLANNED', issueType: null, milestone: { title: 'M4 Exams' }, parent: { number: 2 },
    labels: { nodes: [{ name: 'idea' }] }, closedByPullRequestsReferences: { nodes: [] },
    timelineItems: { nodes: [{ source: { __typename: 'PullRequest', number: 9, merged: true, headRefName: 'feature/5-a', title: 'x' } }, { source: { __typename: 'Issue', number: 6 } }, {},
      { isCrossRepository: true, source: { __typename: 'PullRequest', number: 5, merged: true, headRefName: 'feature/5-b', title: 'other repo' } }] },
    comments: { nodes: [{ body: 'c' }] },
  };
  assert.deepEqual(fields.issueOf(node), {
    number: 5, title: 'T', state: 'closed', stateReason: 'not_planned', labels: ['idea'], milestone: 'M4 Exams', type: null, parent: 2, closedBy: [],
    refs: [{ number: 9, pr: true, merged: true, branch: 'feature/5-a', title: 'x' }, { number: 6, pr: false, merged: false, branch: undefined, title: undefined }],
    comments: ['c'],
  });
});

test('a new ticket gets its type when it is created, and is still created when GitHub refuses the type', async () => {
  const sent = [];
  const issue = await fields.createIssue({ title: 'Fix it', labels: ['type:bug', 'P0'] }, async (path, { body }) => (sent.push(body), { number: 7 }));
  assert.deepEqual([issue, sent], [{ number: 7 }, [{ title: 'Fix it', labels: ['type:bug', 'P0'], type: 'Bug' }]]);
  const refused = [];
  await fields.createIssue({ title: 'Epic: x', labels: ['epic'] }, async (path, { body }) => {
    refused.push(body);
    if (body.type) throw new Error('POST /x: 422 {"message":"type"}');
    return { number: 8 };
  });
  assert.deepEqual(refused.map((b) => b.type), ['Task', undefined]);
});

test('the upkeep fills the fields after the epics, and every script creates tickets with their type', () => {
  const upkeep = readFileSync('.github/workflows/ticket-upkeep.yml', 'utf8');
  assert.ok(upkeep.indexOf('fields.mjs\n') > upkeep.indexOf('epics.mjs\n'), 'fields.mjs runs after epics.mjs');
  assert.match(upkeep, /fields\.mjs\r?\n\s+env:\r?\n\s+GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
  const scripts = ['security-tickets', 'sonar-tickets', 'dependency-ticket', 'finish', 'unstick', 'epics'].map((f) => `tools/orchestrator/${f}.mjs`);
  for (const file of [...scripts, 'tools/github/bootstrap.mjs']) {
    const code = readFileSync(file, 'utf8');
    assert.doesNotMatch(code, /'\/\{repo\}\/issues', \{\s*method: 'POST'/, `${file} creates tickets without their type`);
    assert.match(code, /createIssue\(/, file);
  }
});

const ENV = { GITHUB_REPOSITORY: 'owner/repo', GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: '42' };
const NOW = new Date('2026-12-28T10:00:00Z');
const OWNER_TICKET = { number: 77, body: `${fields.TYPE_RIGHT}\nold text`, labels: [{ name: 'needs-owner' }] };
/** A fake GitHub: the PATCH of a type answers `typeStatus` (or succeeds), the list of needs-owner tickets is `open`. */
const github = ({ typeStatus, open = [] } = {}) => {
  const calls = [];
  const call = async (path, options = {}) => {
    calls.push([path, options]);
    if (options.body?.type && typeStatus) throw new Error(`PATCH ${path}: ${typeStatus} {"message":"Resource not accessible by integration"}`);
    if (path.includes('labels=needs-owner')) return open;
    if (path === '/{repo}/issues' && options.method === 'POST') return { number: 90 };
    return {};
  };
  return { call, calls };
};
const upkeep = (issues, fake, extra = {}) => fields.fill({ issues, numbers: new Map([['M0 Foundation', 1]]) },
  { call: fake.call, env: ENV, now: NOW, pause: async () => {}, ...extra });
const ownerCalls = (calls) => calls.filter(([path]) => path.includes('needs-owner') || path === '/{repo}/issues' || path.startsWith('/{repo}/issues/77'));

test('the decision about the owner ticket: create, update, close or none', () => {
  const refused = { number: 1, status: 403, message: 'no' };
  assert.equal(fields.typeRight({ refused, setCount: 0, openTicket: null }), 'create');
  assert.equal(fields.typeRight({ refused, setCount: 0, openTicket: OWNER_TICKET }), 'update');
  assert.equal(fields.typeRight({ refused: null, setCount: 2, openTicket: OWNER_TICKET }), 'close');
  assert.equal(fields.typeRight({ refused: null, setCount: 2, openTicket: null }), 'none');
  assert.equal(fields.typeRight({ refused: null, setCount: 0, openTicket: OWNER_TICKET }), 'none');
});

test('a refused type (403) without an open owner ticket creates exactly one, for the owner, with what to do', async () => {
  const fake = github({ typeStatus: 403, open: [{ number: 5, body: 'another owner ticket' }] });
  const lines = await upkeep([issue(303), issue(304)], fake);
  const posts = fake.calls.filter(([path, o]) => path === '/{repo}/issues' && o.method === 'POST');
  assert.equal(posts.length, 1);
  const { body } = posts[0][1];
  assert.equal(body.title, 'Grant the upkeep app the right to set the type of tickets');
  assert.deepEqual([body.labels, body.assignees], [['needs-owner', 'P1'], ['owner']]);
  for (const text of [fields.TYPE_RIGHT, '#303', 'HTTP 403 Resource not accessible by integration', 'Issues: Read and write', '2026-12-28',
    'https://github.com/owner/repo/actions/runs/42']) assert.ok(body.body.includes(text), text);
  assert.ok(lines.includes('Owner ticket: #90 created'), lines.join('\n'));
});

for (const status of [404, 422]) {
  test(`a refused type (${status}) while the owner ticket is open only adds a comment with the status and date`, async () => {
    const fake = github({ typeStatus: status, open: [OWNER_TICKET] });
    const lines = await upkeep([issue(1)], fake);
    const writes = ownerCalls(fake.calls).filter(([, o]) => o.method);
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0], '/{repo}/issues/77/comments');
    assert.match(writes[0][1].body.body, new RegExp(`#1: HTTP ${status} [\\s\\S]*2026-12-28`));
    assert.ok(lines.includes('Owner ticket: #77 updated'));
  });
}

test('a run that sets a type closes the open owner ticket with a comment naming the ticket', async () => {
  const fake = github({ open: [OWNER_TICKET] });
  const lines = await upkeep([issue(1, { milestone: 'M0 Foundation' }), issue(2, { milestone: 'M0 Foundation' })], fake);
  const writes = ownerCalls(fake.calls).filter(([, o]) => o.method);
  assert.equal(writes.length, 2);
  assert.equal(writes[0][0], '/{repo}/issues/77/comments');
  assert.match(writes[0][1].body.body, /type of #1\b/);
  assert.deepEqual(writes[1], ['/{repo}/issues/77', { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } }]);
  assert.ok(lines.includes('Owner ticket: #77 closed'));
});

test('nothing to set and nothing refused: no call for the owner ticket', async () => {
  const fake = github({ open: [OWNER_TICKET] });
  const lines = await upkeep([issue(1, { type: 'Task', milestone: 'M0 Foundation' })], fake);
  assert.deepEqual(fake.calls, []);
  assert.ok(!lines.some((l) => l.startsWith('Owner ticket')));
});

test('a PATCH answered with 500 fails the run and creates no owner ticket', async () => {
  const fake = github({ typeStatus: 500 });
  await assert.rejects(upkeep([issue(1)], fake), /500/);
  assert.deepEqual(ownerCalls(fake.calls), []);
});

test('a dry run sends no POST or PATCH for the owner ticket and says what it would do', async () => {
  for (const [open, done, line] of [[[], { type: [], refused: { number: 1, status: 403, message: 'no' } }, 'would create'],
    [[OWNER_TICKET], { type: [], refused: { number: 1, status: 422, message: 'no' } }, 'would update'],
    [[OWNER_TICKET], { type: [{ number: 1, name: 'Task' }] }, 'would close']]) {
    const fake = github({ open });
    assert.equal(await fields.reportTypeRight(done, { call: fake.call, dryRun: true, env: ENV, now: NOW }), `Owner ticket: ${line}`);
    assert.deepEqual(fake.calls.filter(([, o]) => o.method), []);
  }
  const fake = github({ open: [OWNER_TICKET] });
  const lines = await upkeep([issue(1)], fake, { dryRun: true });
  assert.deepEqual(fake.calls.filter(([, o]) => o.method), []);
  assert.ok(lines.includes('Owner ticket: would close'), lines.join('\n'));
});
