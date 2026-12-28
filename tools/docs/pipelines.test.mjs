import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { main, pipelinesPage, window } from './pipelines.mjs';

const NOW = new Date('2026-12-28T06:00:00Z');
const day = (date, backend, wait, gate, extra = {}) => ({
  day: date, workflow: 'ci.yml',
  runs: { total: 3, read: 2, attempts: 3, repeated: 1, results: { success: 2, cancelled: 1 } },
  gate, cache: { bytes: 5.2e9, count: 40 }, requests: 12,
  jobs: {
    backend: { run: backend, wait, results: { success: backend.length, skipped: 1 } },
    frontend: { run: [240], wait: [10], results: { success: 1 } },
    ...extra,
  },
});
const DAYS = [
  day('2026-12-26', [600, 660], [60, 120], [900, 1000]),
  day('2026-12-27', [720], [600], [1500]),
  day('2026-11-01', [9999], [9999], [9999]), // outside the 30 days
];

test('window lists the 30 days before today, oldest first', () => {
  const slots = window(DAYS, NOW);
  assert.equal(slots.length, 30);
  assert.equal(slots[0].day, '2026-11-28');
  assert.equal(slots.at(-1).day, '2026-12-27');
  assert.equal(slots.filter((s) => s.file).length, 2);
});

test('the page shows median and 95th percentile per job and the time until ci-ok', () => {
  const page = pipelinesPage(DAYS, { budgets: { backend: 11, 'ci-ok': 20 }, now: NOW });
  // backend over the two days: 600, 660, 720 s; waiting 60, 120, 600 s
  assert.match(page, /\| backend \| 3 \| 11\.0 min \| 12\.0 min \| 2\.0 min \| 10\.0 min \| 11 min \| 2 \|/);
  // ci-ok: 900, 1000, 1500 s
  assert.match(page, /median \*\*16\.7 min\*\*, 95th percentile \*\*25\.0 min\*\*, budget 20 min/);
  assert.match(page, /<title id="chart-\d+-t">Time until ci-ok per day<\/title>/);
  assert.match(page, /Run time of backend per day/);
  assert.match(page, /\| 27 Dec \| 3 \| 2 \| 1 \| cancelled 1, success 2 \| 25\.0 min \| 25\.0 min \| 5\.20 GB \| 12 \|/);
  assert.doesNotMatch(page, /166\.7 min/, 'the day outside the window is left out');
});

test('the waiting time for a free machine is a column and a chart of its own', () => {
  const page = pipelinesPage(DAYS, { now: NOW });
  assert.match(page, /\| Job \| Runs \| Run median \| Run p95 \| Wait median \| Wait p95 \|/);
  assert.match(page, /Waiting time of backend for a machine per day/);
  assert.match(page, /<rect[^>]*><title>27 Dec: 10 min<\/title>/, 'the 600 s wait of the day is its own bar');
});

test('a median above its budget is marked', () => {
  assert.match(pipelinesPage(DAYS, { budgets: { backend: 10 }, now: NOW }), /\| backend \| 3 \| 11\.0 min ⚠ \|/);
  assert.doesNotMatch(pipelinesPage(DAYS, { budgets: { backend: 12 }, now: NOW }), /⚠ \|/);
});

test('without day files the page says so, and the site is built all the same', async () => {
  assert.match(pipelinesPage(null), /The numbers are missing/);
  assert.match(pipelinesPage([], { now: NOW }), /No day of CI recorded/);
  const out = join(mkdtempSync(join(tmpdir(), 'pipelines-')), 'pipelines.md');
  await main({ out, now: NOW, budgets: {}, load: async () => { throw new Error('fetch failed, authorization: basic SECRET'); } });
  const page = readFileSync(out, 'utf8');
  assert.match(page, /The numbers are missing/);
  assert.doesNotMatch(page, /SECRET/);
});
