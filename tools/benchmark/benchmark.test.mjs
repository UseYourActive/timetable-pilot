import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MARKER, buildArgs, median, report, spread, verdict, weightChanges } from './benchmark.mjs';

const run = (seed, hard, soft, millis = 1000) => ({
  seed, hard, soft, score: `${hard}hard/${soft}soft`, millis, scoreCalculations: 1, scoreCalculationsPerSecond: 9000, timedOut: false,
});
const result = (runs, weights = { 'student-gaps': 'SOFT:2' }) => ({
  label: 'x', data: 'ai-sit.json', lessons: 251, steps: 60000, weights, runs,
});
const base = result([run(0, 0, -1644), run(1, 0, -1678), run(2, 0, -1900)]);

test('median and spread', () => {
  assert.equal(median([-3, -1, -5]), -3);
  assert.equal(median([-4, -1, -3, -2]), -2.5);
  assert.equal(spread([-1644, -1678, -1900]), 256);
});

test('the same scores are "same", whatever the times', () => {
  const head = result(base.runs.map((r) => ({ ...r, millis: 5000 })));
  assert.equal(verdict(base, head), 'same');
  assert.match(report(base, head), /same scores as `main`/);
});

test('a lower median hard is worse, a higher one better', () => {
  assert.equal(verdict(base, result([run(0, -1, -1000), run(1, -1, -1000), run(2, 0, -1000)])), 'worse');
  assert.equal(verdict(result([run(0, -2, -1), run(1, -2, -1), run(2, -2, -1)]), base), 'better');
});

test('a soft difference counts only beyond the spread of main between seeds (Q001)', () => {
  // median -1678, spread 256: below -1934 is worse, above -1422 better
  assert.equal(verdict(base, result([run(0, 0, -1700), run(1, 0, -1900), run(2, 0, -1930)])), 'within the spread');
  assert.equal(verdict(base, result([run(0, 0, -1700), run(1, 0, -1940), run(2, 0, -1950)])), 'worse');
  assert.equal(verdict(base, result([run(0, 0, -1400), run(1, 0, -1410), run(2, 0, -1900)])), 'better');
});

test('a deliberately worse weight is visible in the report: verdict, deltas and the changed weight', () => {
  const head = result([run(0, 0, -7002), run(1, 0, -5616), run(2, 0, -6100)], { 'student-gaps': 'SOFT:20' });
  const md = report(base, head, { baseRef: 'main', headRef: 'feature/52' });
  assert.ok(md.startsWith(MARKER), 'the marker lets the workflow update its one comment');
  assert.match(md, /⚠️ worse than `main`/);
  assert.match(md, /\| 0 \| 0 \/ -1644 \| 0 \/ -7002 \| 0 \/ -5358 \| 1\.0 \| 1\.0 \|/);
  assert.match(md, /\| \*\*Median\*\* \| 0 \/ -1678 \| 0 \/ -6100 \| 0 \/ -4422 \|/);
  assert.match(md, /\| `student-gaps` \| SOFT:2 \| SOFT:20 \|/);
  assert.deepEqual(weightChanges(base, head), [['student-gaps', 'SOFT:2', 'SOFT:20']]);
});

test('a seed missing on main, a rule set on one side only and a timed-out run are shown', () => {
  const head = result([run(0, 0, -1644), run(7, 0, -1)], { 'student-gaps': 'SOFT:2', 'sport-last': 'SOFT:20' });
  head.runs[1].timedOut = true;
  const md = report(base, head);
  assert.match(md, /\| 7 \| — \| 0 \/ -1 \| — \| — \| 1\.0 \|/);
  assert.match(md, /\| `sport-last` \| — \| SOFT:20 \|/);
  assert.match(md, /safety time limit/);
});

test('the workflow runs on planning changes, compares with main and stays within 5 minutes', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/benchmark.yml', import.meta.url), 'utf8');
  assert.match(yaml, /pull_request:/);
  assert.match(yaml, /timetable-app\/src\/main\/java\/bg\/tuvarna\/timetable\/planning\/\*\*/);
  assert.match(yaml, /solverConfig\.xml/);
  assert.match(yaml, /timeout-minutes: 5\b/);
  assert.match(yaml, /benchmark\.mjs run --no-build --repo/);
  assert.match(yaml, /benchmark\.mjs compare/);
  assert.match(yaml, /solver-benchmark/, 'finds its own comment by the marker');
});

test('the build compiles timetable-app with every module it depends on, whatever modules the checkout has', () => {
  const args = buildArgs('/repo');
  assert.equal(args[args.indexOf('-pl') + 1], 'timetable-app');
  assert.ok(args.includes('-am'), 'without -am a module the server depends on (such as timetable-requests) is missing');
  const pom = readFileSync(new URL('../../timetable-app/pom.xml', import.meta.url), 'utf8');
  assert.match(pom, /<artifactId>timetable-requests<\/artifactId>/);
});
