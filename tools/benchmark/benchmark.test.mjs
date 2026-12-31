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

const workflowFile = () => readFileSync(new URL('../../.github/workflows/benchmark.yml', import.meta.url), 'utf8');
const solverFile = () => readFileSync(
  new URL('../../timetable-app/src/test/java/bg/tuvarna/timetable/planning/control/SolverBenchmark.java', import.meta.url), 'utf8');

/**
 * Fails when GitHub could cancel the job before the program names the seed that is too slow: both sides may use the
 * safety limit for every default seed, and the builds and the rest need 3 minutes (#999).
 */
function assertJobOutlastsTheSeeds(yaml, java) {
  const job = Number(yaml.match(/^ {4}timeout-minutes: (\d+)$/m)?.[1]);
  const safety = Number(java.match(/ SAFETY_LIMIT = Duration\.ofSeconds\((\d+)\);/)?.[1]);
  const seeds = java.match(/ DEFAULT_SEEDS = List\.of\(([^)]+)\);/)?.[1].split(',').length;
  const needed = (2 * seeds * safety) / 60 + 3;
  assert.ok(job >= needed, `the job ends at ${job} min, before the ${needed} min of 2 x ${seeds} seeds of ${safety} s plus 3 min`);
}

/** The text with one part replaced; fails when the part is not there, so that an invented value is really used. */
function invented(text, from, to) {
  assert.ok(text.includes(from), `"${from}" was found`);
  return text.replace(from, to);
}

test('the job outlasts the safety limit of every seed on both sides', () => {
  assertJobOutlastsTheSeeds(workflowFile(), solverFile());
});

test('a job limit of 14 minutes or a safety limit of 121 s is refused', () => {
  const shortJob = invented(workflowFile(), 'timeout-minutes: 15', 'timeout-minutes: 14');
  assert.throws(() => assertJobOutlastsTheSeeds(shortJob, solverFile()), /ends at 14 min, before the 15 min/);
  const longSeed = invented(solverFile(), 'SAFETY_LIMIT = Duration.ofSeconds(120)', 'SAFETY_LIMIT = Duration.ofSeconds(121)');
  assert.throws(() => assertJobOutlastsTheSeeds(workflowFile(), longSeed), /ends at 15 min, before the 15\.1 min/);
});

test('the workflow runs on planning changes, compares with main and stays within its limit', () => {
  const yaml = workflowFile();
  assert.match(yaml, /pull_request:/);
  assert.match(yaml, /timetable-app\/src\/main\/java\/bg\/tuvarna\/timetable\/planning\/\*\*/);
  assert.match(yaml, /solverConfig\.xml/);
  assert.match(yaml, /timeout-minutes: 15\b/);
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
