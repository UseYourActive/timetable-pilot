import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { summarise } from '../orchestrator/run-record.mjs';
import { barChart, main, mostAtOnce, PARALLEL_LIMIT, rolesJson, workNumbers, workPage } from './agent-work.mjs';

const NOW = new Date('2026-12-28T12:00:00Z');
const run = (role, start, minutes, extra = {}) => {
  const s = Date.parse(start);
  return {
    role, issue: 324, pr: 400, reason: 'new', mode: 'build', runId: s, attempt: 1,
    startedAt: new Date(s).toISOString(), finishedAt: new Date(s + minutes * 60_000).toISOString(),
    durationMs: minutes * 60_000, turns: 10, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 1000 },
    costUsd: 12.34, model: 'secret-model-name', result: 'done', ...extra,
  };
};
const RECORDS = [
  run('backend-developer', '2026-12-27T10:00:00Z', 30),
  run('backend-developer', '2026-12-27T10:10:00Z', 30, { result: 'unfinished', issue: 325, pr: 401 }),
  run('reviewer', '2026-12-27T10:20:00Z', 10, { mode: 'review', result: 'changes-requested' }),
  run('backend-developer', '2026-12-27T11:00:00Z', 20, { reason: 'changes-requested' }),
  run('reviewer', '2026-12-28T09:00:00Z', 10, { mode: 'review', result: 'approved' }),
  run('backend-developer', '2026-12-28T09:30:00Z', 5, { result: 'out-of-tokens', issue: 325, pr: 401, tokens: null }),
  run('frontend-developer', '2026-11-28T13:00:00Z', 5, { issue: 1, pr: null }), // first day of the window, partly inside
  run('frontend-developer', '2026-11-20T10:00:00Z', 5, { issue: 1, pr: null }), // before the window
  run('frontend-developer', '2026-12-26T10:00:00Z', 5, { result: 'rehearsal' }),
];
const PULLS = [{ number: 400, head: { ref: 'feature/324-charts' }, merged_at: '2026-12-28T10:00:00Z', created_at: '2026-12-27T10:30:00Z' }];
const CHANGES = [{ date: '2026-12-27', area: 'role' }, { date: '2026-12-27', area: 'tools' }, { date: '2026-10-01', area: 'role' }];

test('the numbers per role are those of run-stats.mjs for the same days', () => {
  const n = workNumbers({ records: RECORDS, pulls: PULLS, changes: CHANGES, now: NOW });
  assert.deepEqual(n.roles, summarise(RECORDS, { now: NOW, days: 30 }));
  const perRole = Object.fromEntries(n.roles.map((r) => [r.role, r.runs]));
  const perDay = {};
  for (const d of n.daily) for (const [role, x] of Object.entries(d.roles)) perDay[role] = (perDay[role] ?? 0) + x.runs;
  assert.deepEqual(perDay, perRole);
  assert.equal(n.daily[0].day, '2026-11-28');
  assert.equal(n.daily.at(-1).day, '2026-12-28');
});

test('a day has its runs, results, tokens, stops by the limit and agents at the same time', () => {
  const n = workNumbers({ records: RECORDS, pulls: PULLS, changes: CHANGES, now: NOW });
  const day = n.daily.find((d) => d.day === '2026-12-27');
  assert.equal(day.runs, 4);
  assert.deepEqual(day.results, { done: 2, unfinished: 1, 'changes-requested': 1 });
  assert.equal(day.tokens, 4000);
  assert.equal(day.mostAtOnce, 3);
  assert.deepEqual(day.roles['backend-developer'], { runs: 3, finished: 2, durationMs: 80 * 60_000, tokens: 3000 });
  const today = n.daily.at(-1);
  assert.equal(today.limitStops, 1);
  assert.equal(today.tokens, 1000);
  assert.deepEqual(n.changes, CHANGES.slice(0, 2));
});

test('a ticket has its start, merge, reviews and the reasons of repeated runs', () => {
  const n = workNumbers({ records: RECORDS, pulls: PULLS, now: NOW });
  const t = n.tickets.find((x) => x.issue === 324);
  assert.equal(t.startedAt, '2026-12-27T10:00:00.000Z');
  assert.equal(t.mergedAt, '2026-12-28T10:00:00.000Z');
  assert.equal(t.hours, 24);
  assert.equal(t.reviews, 2);
  assert.equal(t.rejections, 1);
  assert.deepEqual(t.reasons, { 'changes-requested': 1 });
  assert.equal(n.tickets.find((x) => x.issue === 325).mergedAt, null);
  assert.equal(n.changes, null);
  // A run before the window still gives the start of a ticket that ran in it
  assert.equal(n.tickets.find((x) => x.issue === 1).startedAt, '2026-11-20T10:00:00.000Z');
});

test('overlapping runs are counted at their busiest moment', () => {
  assert.equal(mostAtOnce([[0, 10], [5, 15], [10, 20], [30, 40]], 0, 100), 2);
  assert.equal(mostAtOnce([], 0, 100), 0);
});

test('the page has accessible charts, tables, marks and no money or model', () => {
  const page = workPage(workNumbers({ records: RECORDS, pulls: PULLS, changes: CHANGES, now: NOW }));
  const charts = page.match(/<svg[^>]*>/g);
  assert.equal(charts.length, 4);
  for (const svg of charts) assert.match(svg, /role="img" aria-labelledby="chart-\d+-t chart-\d+-d"/);
  assert.equal((page.match(/<title id=/g) ?? []).length, 4);
  assert.equal((page.match(/<desc id=/g) ?? []).length, 4);
  // Theme colours only, so the light and the dark theme each get their own
  assert.doesNotMatch(page, /(?:fill|stroke|color)[:=]\s*"?(?:#|rgb)/i);
  assert.match(page, /var\(--vp-c-brand-1\)/);
  assert.match(page, /27 Dec: roles changed, tools of the agents changed/);
  assert.match(page, new RegExp(`allowed ${PARALLEL_LIMIT}`));
  assert.match(page, /\| backend-developer \| 4 \|/);
  assert.match(page, /\| \[#324\]\(https:\/\/github.com\/UseYourActive\/timetable-pilot\/issues\/324\) \| 27 Dec \| 28 Dec \| 24 h \| 4 \| 2 \| 1 \| changes-requested 1 \|/);
  assert.doesNotMatch(page, /\$|usd|dollar|cost|price|secret-model-name|claude|anthropic|opus|sonnet|haiku|fable|gpt|openai|codex|gemini/i);
  assert.doesNotMatch(page, /\{\{/);
});

test('no runs give a page that says so', () => {
  const page = workPage(workNumbers({ records: [], now: NOW }));
  assert.match(page, /No agent runs recorded in the last 30 days\./);
  assert.doesNotMatch(page, /<svg/);
});

test('broken records are left out and counted', () => {
  const broken = [null, 'text', [], { role: 'x' }, { role: 'x', finishedAt: 'not a date' }, { ...RECORDS[0], tokens: 'many', durationMs: 'long' }];
  const n = workNumbers({ records: broken, pulls: null, now: NOW });
  assert.equal(n.skipped, 5);
  assert.equal(total(n.daily), 1);
  assert.equal(n.daily.find((d) => d.day === '2026-12-27').tokens, null);
  const page = workPage(n);
  assert.match(page, /5 broken record\(s\) without a time were left out/);
  assert.match(page, /pull requests could not be read/);
  assert.match(page, /could not be read this time, so the charts have no marks/);
  assert.doesNotThrow(() => workNumbers({ records: 'not a list', now: NOW }));
});
const total = (daily) => daily.reduce((s, d) => s + d.runs, 0);

test('without the records the page is still written and says so', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'work-')), 'work.md');
  await main({ out, token: '', now: NOW, load: async () => { throw new Error('fetch failed'); } });
  const page = readFileSync(out, 'utf8');
  assert.match(page, /::: warning The numbers are missing/);
  assert.match(page, /The run records could not be read/);
});

test('without a token the records are used, and pull requests and changes are left out', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'work-')), 'work.md');
  let asked = false;
  await main({ out, token: '', now: NOW, load: async () => RECORDS, pullsOf: async () => { asked = true; return []; } });
  assert.equal(asked, false);
  assert.match(readFileSync(out, 'utf8'), /## Runs per day/);
});

test('a failing GitHub call leaves only its part out', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'work-')), 'work.md');
  await main({ out, token: 't', now: NOW, load: async () => RECORDS, pullsOf: async () => { throw new Error('500'); }, changesOf: async () => CHANGES });
  const page = readFileSync(out, 'utf8');
  assert.match(page, /pull requests could not be read/);
  assert.match(page, /27 Dec: roles changed/);
});

test('a chart escapes its texts', () => {
  const svg = barChart({ title: 'a <b> {{ x }}', desc: 'd', labels: ['1'], values: [3] });
  assert.match(svg, /a &lt;b&gt; &#123;&#123; x &#125;&#125;/);
});

test('--json gives the table per role of run-stats.mjs', async () => {
  const json = await rolesJson({ now: NOW, load: async () => RECORDS });
  assert.equal(json, JSON.stringify(summarise(RECORDS, { now: NOW, days: 30 }), null, 2));
});

test('a failed read of the records never prints the token', async (t) => {
  const warnings = [];
  t.mock.method(console, 'warn', (m) => warnings.push(m));
  const out = join(mkdtempSync(join(tmpdir(), 'work-')), 'work.md');
  await main({ out, token: '', now: NOW, load: async () => { throw new Error('git -c http.extraheader=AUTHORIZATION: basic c2VjcmV0 fetch failed'); } });
  assert.doesNotMatch(warnings.join('\n'), /c2VjcmV0/);
});
