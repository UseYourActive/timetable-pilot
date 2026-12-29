import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { crashesOf, decideAll } from './decide.mjs';
import { OWNER_TITLE, remedies } from './unstick.mjs';

const MINUTE = 60_000;
const NOW = Date.parse('2026-12-26T09:00:00Z');
const run = (issue, conclusion, minutesAgo) => ({
  display_title: `backend-developer · issue ${issue} · PR - · resume`, conclusion,
  created_at: new Date(NOW - (minutesAgo + 5) * MINUTE).toISOString(), // every run takes five minutes
  updated_at: new Date(NOW - minutesAgo * MINUTE).toISOString(), html_url: 'https://example.org/run',
});
const crashes = (issue, count, minutesAgo) => Array.from({ length: count }, (_, i) => run(issue, 'failure', minutesAgo + i));
const ticket = (number) => ({ number, labels: ['agent:working', 'role:backend-developer', 'P1'], body: '', milestone: 1, updatedAt: NOW - 600 * MINUTE, trusted: true });
const started = (runs) => decideAll({
  enabled: true, now: NOW, slots: 3, issues: [ticket(26), ticket(40)], prs: [], closedIssues: new Set(), running: [], crashes: crashesOf(runs),
}).map((a) => a.issue);

test('work that crashed pauses longer each time, and other work continues', () => {
  assert.deepEqual(started([]), [26, 40]);
  assert.deepEqual(started(crashes(26, 1, 9)), [40]);
  assert.deepEqual(started(crashes(26, 1, 10)), [26, 40]);
  assert.deepEqual(started(crashes(26, 2, 19)), [40]);
  assert.deepEqual(started(crashes(26, 100, 59)), [40]);
  assert.deepEqual(started(crashes(26, 100, 60)), [26, 40]);
});

test('a successful run ends the pause; a cancelled one changes nothing', () => {
  assert.deepEqual(started([run(26, 'success', 1), ...crashes(26, 5, 2)]), [26, 40]);
  assert.deepEqual(started([run(26, 'cancelled', 1), ...crashes(26, 5, 2)]), [40]);
});

const found = (agentRuns, closedAt = new Map()) => remedies({
  now: NOW, updates: [], maintenance: [], leftovers: [], workflows: [], openTitles: new Set(), closedAt, readyTickets: 1, lastMerge: NOW, agentRuns,
});

test('the owner hears at once when every agent crashes, and an agent repairs a single one', () => {
  assert.deepEqual(found(crashes(26, 4, 1)), []);
  assert.deepEqual(found([...crashes(26, 3, 1), ...crashes(40, 3, 9)]).map((x) => x.title), [OWNER_TITLE]);
  const one = found([run(40, 'success', 1), ...crashes(26, 5, 2)]);
  assert.deepEqual(one.map((x) => [x.type, x.role, x.title]), [['ticket', 'debugger', 'Fix the agent runs for #26']]);
});

test('regular work counts per role, and its first crash is reported', () => {
  const regular = (role, conclusion) => ({ ...run(1, conclusion, 1), display_title: `${role} · issue - · PR - · scheduled` });
  const titles = found([regular('innovator', 'success'), regular('improver', 'failure'), regular('improver', 'success')]).map((x) => x.title);
  assert.deepEqual(titles, ['Fix the agent runs for the regular work of improver']);
});

test('a crash whose ticket was closed since gets no second ticket, a run that began later and crashed does (#827)', () => {
  const improver = (minutesAgo) => ({ ...run(1, 'failure', minutesAgo), display_title: 'improver · issue - · PR - · scheduled' });
  const closed = (title, minutesAgo) => new Map([[title, NOW - minutesAgo * MINUTE]]);
  const title = 'Fix the agent runs for the regular work of improver';
  const titles = (...args) => found(...args).map((x) => x.title);
  assert.deepEqual(titles([improver(60)], closed(title, 11)), []);
  assert.deepEqual(titles([improver(8)], closed(title, 11)), [], 'it began before the fix, with the old scripts');
  assert.deepEqual(titles([improver(2), improver(60)], closed(title, 11)), [title]);
  assert.deepEqual(titles([improver(60)], closed(title, 90)), [title], 'an older ticket was about another crash');
  const ofTicket = 'Fix the agent runs for #26';
  const five = [run(40, 'success', 1), ...crashes(26, 5, 20)];
  assert.deepEqual(titles(five, closed(ofTicket, 11)), []);
  assert.deepEqual(titles([run(40, 'success', 1), ...crashes(26, 1, 2), ...five], closed(ofTicket, 11)), [ofTicket]);
});

test('regular agents are started as the App, because agent.yml refuses other bots', () => {
  const yaml = readFileSync('.github/workflows/scheduled-agents.yml', 'utf8');
  assert.match(yaml, /GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
  assert.doesNotMatch(yaml, /github\.token/);
});
