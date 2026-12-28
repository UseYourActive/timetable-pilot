import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { days, LIMIT_BYTES, line, MARKER, mayRecord, record, update } from './cache-record.mjs';

const DAY1 = new Date('2026-12-28T04:20:00Z');
const DAY1_LATER = new Date('2026-12-28T21:05:00Z');
const DAY2 = new Date('2026-12-29T00:10:00Z');

test('the record starts with the marker and has one line with date, bytes, GB, count and the verdict', () => {
  const text = update('', DAY1, 3690327674, 26);
  assert.ok(text.startsWith(`${MARKER}\n## Total of the caches, once a day (#348)\n`));
  assert.match(text, /8589934592 bytes/);
  assert.ok(text.endsWith('| 2026-12-28 | 3690327674 | 3.44 | 26 | yes |\n'));
  assert.deepEqual(days(text), [{ date: '2026-12-28', bytes: 3690327674, count: 26 }]);
});

test('a day at or above 8 GB is marked as not below', () => {
  assert.equal(line('2026-12-28', LIMIT_BYTES, 160), '| 2026-12-28 | 8589934592 | 8.00 | 160 | **no** |');
  assert.equal(line('2026-12-28', LIMIT_BYTES - 1, 160), '| 2026-12-28 | 8589934591 | 8.00 | 160 | yes |');
});

test('a new day adds a line and keeps the old ones', () => {
  const first = update('', DAY1, 3690327674, 26);
  const second = update(first, DAY2, 4000000000, 30);
  assert.deepEqual(days(second), [
    { date: '2026-12-28', bytes: 3690327674, count: 26 },
    { date: '2026-12-29', bytes: 4000000000, count: 30 },
  ]);
  assert.equal(second.split(MARKER).length, 2, 'one marker only');
});

test('the same day twice keeps one line with the higher total', () => {
  const first = update('', DAY1, 5000000000, 40);
  assert.deepEqual(days(update(first, DAY1_LATER, 3000000000, 20)), [{ date: '2026-12-28', bytes: 5000000000, count: 40 }]);
  assert.deepEqual(days(update(first, DAY1_LATER, 9000000000, 90)), [{ date: '2026-12-28', bytes: 9000000000, count: 90 }]);
});

test('updating twice with the same reading changes nothing', () => {
  const first = update('', DAY1, 3690327674, 26);
  assert.equal(update(first, DAY1_LATER, 3690327674, 26), first);
});

test('a failure of the recording only warns and never throws', async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network down'); };
  const logs = [];
  try {
    await record(DAY1, (l) => logs.push(l));
  } finally {
    globalThis.fetch = saved;
  }
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^::warning::Recording the total of the caches failed: .*network down/);
});

/** The step of caches.yml that writes the record, up to the next step. */
const recordStep = () => readFileSync('.github/workflows/caches.yml', 'utf8').split(/^ {6}- /m).find((s) => s.includes('run: node tools/orchestrator/cache-record.mjs')) ?? '';
/** Who writes with the token of that step: GitHub shows the job token and the agent App as different authors. */
const recordAuthor = () => (/GH_TOKEN: \$\{\{ github\.token \}\}/.test(recordStep()) ? 'github-actions[bot]' : 'timetable-builder[bot]');

test('the recording creates the marked comment once and then updates it', async () => {
  const saved = globalThis.fetch;
  const calls = [];
  let comments = [];
  globalThis.fetch = async (url, { method, body }) => {
    calls.push({ method, url });
    const json = (data) => ({ ok: true, status: 200, json: async () => data });
    if (url.endsWith('/actions/cache/usage')) return json({ active_caches_size_in_bytes: 3690327674, active_caches_count: 26 });
    if (method === 'GET' && url.includes('/issues/328/comments')) return json(comments);
    if (method === 'POST') { comments = [{ id: 7, user: { login: recordAuthor() }, body: JSON.parse(body).body }]; return json({}); }
    if (method === 'PATCH') { comments[0].body = JSON.parse(body).body; return json({}); }
    throw new Error(`unexpected ${method} ${url}`);
  };
  try {
    await record(DAY1, () => {});
    await record(DAY2, () => {});
  } finally {
    globalThis.fetch = saved;
  }
  assert.deepEqual(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url.replace(/^.*\/repos\/[^/]+\/[^/]+/, '')}`),
    ['POST /issues/328/comments', 'PATCH /issues/comments/7']);
  assert.deepEqual(days(comments[0].body).map((d) => d.date), ['2026-12-28', '2026-12-29']);
});

test('caches.yml may write the comment, and records after the cleaning even when it failed', () => {
  const workflow = readFileSync('.github/workflows/caches.yml', 'utf8');
  const rights = workflow.match(/^ {4}permissions:\n((?: {6}.*\n)+)/m)[1];
  assert.match(rights, /^ {6}issues: write$/m, 'the comment');
  assert.match(rights, /^ {6}actions: read$/m, 'the usage of the caches');
  assert.match(recordStep(), /^if: \$\{\{ !cancelled\(\) \}\}/);
  assert.ok(workflow.indexOf('run: node tools/orchestrator/caches.mjs') < workflow.indexOf('run: node tools/orchestrator/cache-record.mjs'));
  assert.ok(workflow.indexOf('actions/checkout@') < workflow.indexOf('actions/create-github-app-token@'), 'the record needs the scripts even without an App token');
});

test('started on its own outside main, the script writes nothing and does not fail', () => {
  const out = execFileSync(process.execPath, ['tools/orchestrator/cache-record.mjs', '--dry-run'], { encoding: 'utf8' });
  assert.match(out, /written only from main, not with --dry-run/);
});

test('the record is written only from main and never with --dry-run', () => {
  const node = ['node', 'cache-record.mjs'];
  const dispatch = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main' };
  const closed = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/5/merge', GITHUB_BASE_REF: 'main' };
  assert.equal(mayRecord(node, dispatch), true);
  assert.equal(mayRecord(node, closed), true);
  assert.equal(mayRecord([...node, '--dry-run'], dispatch), false);
  assert.equal(mayRecord(node, { ...dispatch, GITHUB_REF: 'refs/heads/feature/348-x' }), false);
  assert.equal(mayRecord(node, { ...closed, GITHUB_BASE_REF: 'release' }), false);
  assert.equal(mayRecord(node, { GITHUB_REF: 'refs/heads/main' }), false, 'a local run writes nothing');
});
