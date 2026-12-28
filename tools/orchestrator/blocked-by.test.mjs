import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as blocked from './blocked-by.mjs';
import { decide } from './decide.mjs';

const issue = (number, extra = {}) => ({ number, id: number * 1000, state: 'open', labels: [], body: '', pr: false, blockedBy: [], ...extra });
const changes = (planned) => [...planned.remove.map((r) => `-${r.number}<${r.blocker}`), ...planned.add.map((a) => `+${a.number}<${a.blocker}:${a.id}`)];

test('each open ticket with the line gets the same tickets in the field; closed ones and tickets without the line stay', () => {
  const issues = [issue(1), issue(2), issue(3, { body: 'Goal\n\nDepends on: #1, #2\n' }), issue(4, { body: 'depends on: #1', state: 'closed' }),
    issue(5, { body: 'Text about #1', blockedBy: [2] })];
  assert.deepEqual(changes(blocked.plan({ issues })), ['+3<1:1000', '+3<2:2000']);
});

test('after a change of the line the field follows: new ones added, removed ones taken away, unchanged ones kept', () => {
  const issues = [issue(1), issue(2), issue(3), issue(4, { body: 'Depends on: #2, #3', blockedBy: [1, 2] }), issue(5, { body: 'Depends on: none', blockedBy: [1] })];
  assert.deepEqual(changes(blocked.plan({ issues })), ['-4<1', '-5<1', '+4<3:3000']);
});

test('a second run sends no change', async () => {
  const issues = [issue(1), issue(2), issue(3, { body: 'Depends on: #1\nDepends on: #2, #1' })];
  const calls = [];
  const call = async (path, options) => calls.push(`${options.method} ${path} ${JSON.stringify(options.body ?? null)}`);
  await blocked.apply(blocked.plan({ issues }), { call, pause: async () => {} });
  assert.deepEqual(calls, ['POST /{repo}/issues/3/dependencies/blocked_by {"issue_id":1000}', 'POST /{repo}/issues/3/dependencies/blocked_by {"issue_id":2000}']);
  issues[2].blockedBy = [1, 2];
  calls.length = 0;
  await blocked.apply(blocked.plan({ issues }), { call, pause: async () => {} });
  assert.deepEqual(calls, []);
});

test('a ticket that depends on itself, on a missing ticket, on a pull request or on an epic gets a warning and no relation', () => {
  const issues = [issue(1), issue(9, { labels: ['epic'] }), issue(7, { pr: true }), issue(3, { body: 'Depends on: #3, #1, #404, #7, #9', blockedBy: [9] })];
  const planned = blocked.plan({ issues });
  assert.deepEqual(changes(planned), ['-3<9', '+3<1:1000']);
  assert.deepEqual(planned.warnings, ['#3 depends on itself', '#3 depends on #404, which is no ticket', '#3 depends on #7, which is no ticket',
    '#3 depends on the epic #9; name its tickets instead']);
});

test('removing uses the id of the blocker; a blocker the list does not know is left alone', async () => {
  const issues = [issue(1), issue(3, { body: 'Depends on: none', blockedBy: [1, 55] })];
  const calls = [];
  await blocked.apply(blocked.plan({ issues }), { call: async (path, o) => calls.push(`${o.method} ${path} ${o.allow}`), pause: async () => {} });
  assert.deepEqual(calls, ['DELETE /{repo}/issues/3/dependencies/blocked_by/1000 404']);
});

test('the state is read from the REST list; only tickets with the line and relations are asked for their blockers', async () => {
  process.env.GITHUB_REPOSITORY = 'o/r';
  const item = (number, extra = {}) => ({ number, id: number * 1000, state: 'open', body: '', labels: [], issue_dependencies_summary: { total_blocked_by: 0 }, ...extra });
  const pages = {
    '/{repo}/issues?state=all': [item(1, { labels: [{ name: 'epic' }] }), item(2, { pull_request: {} }),
      item(3, { body: 'Depends on: #1', issue_dependencies_summary: { total_blocked_by: 2 } }), item(4, { issue_dependencies_summary: { total_blocked_by: 1 } })],
    '/{repo}/issues/3/dependencies/blocked_by': [{ number: 1, repository_url: 'https://api.github.com/repos/o/r' }, { number: 8, repository_url: 'https://api.github.com/repos/x/y' }],
  };
  const asked = [];
  const { issues } = await blocked.readState(null, async (path) => { asked.push(path); return pages[path]; });
  assert.deepEqual(asked, Object.keys(pages));
  assert.deepEqual(issues.map((i) => [i.number, i.pr, i.labels.join(), i.blockedBy.join()]), [[1, false, 'epic', ''], [2, true, '', ''], [3, false, '', '1'], [4, false, '', '']]);
});

test('the orchestrator starts the same tickets as before: it reads the line, never the field', () => {
  const ticket = (number, labels, extra = {}) => ({ number, labels, body: `## Where to look\n- \`src/${number}.ts\``, milestone: 1, updatedAt: 0, trusted: true, ...extra });
  const issues = [ticket(2, ['agent:ready', 'P0'], { body: 'Depends on: #9' }), ticket(3, ['agent:ready', 'P1'])];
  const state = (list, closed = []) => ({ enabled: true, running: [], now: 1, issues: list, prs: [], closedIssues: new Set(closed) });
  // the field after the upkeep: #2 blocked by #9, #3 shown as blocked by #2 by hand
  const withField = issues.map((i) => ({ ...i, blockedBy: i.number === 2 ? [9] : [2], issue_dependencies_summary: { total_blocked_by: 1 } }));
  assert.deepEqual(decide(state(withField)), decide(state(issues)));
  assert.equal(decide(state(withField)).issue, 3);
  assert.equal(decide(state(withField, [9])).issue, 2);
  assert.doesNotMatch(readFileSync('tools/orchestrator/decide.mjs', 'utf8'), /blocked_by|blockedBy|issue_dependencies/);
});

test('the upkeep runs blocked-by.mjs with the token of the app', () => {
  assert.match(readFileSync('.github/workflows/ticket-upkeep.yml', 'utf8'), /run: node tools\/orchestrator\/blocked-by\.mjs\r?\n\s+env:\r?\n\s+GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
});
