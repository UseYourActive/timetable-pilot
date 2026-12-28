#!/usr/bin/env node
// Solver benchmark of the sample (#52, Q001): the same seeds and local-search steps for a branch and for main.
//   node tools/benchmark/benchmark.mjs build [--repo <dir>]
//     only compiles; the workflow builds both sides at once and then solves them one after the other.
//   node tools/benchmark/benchmark.mjs run [--repo <dir>] [--out <file.json>] [--label <name>] [--no-build] [-- <SolverBenchmark options>]
//     builds timetable-app of <dir> (default: this repository), solves data/ai-sit.json once per seed and
//     prints hard and soft per seed and the median. A checkout without SolverBenchmark.java (main before #52)
//     gets the one of this repository.
//   node tools/benchmark/benchmark.mjs compare <base.json> <head.json>
//     prints the Markdown comparison that the Benchmark workflow puts on the pull request.
// A step limit, not a time limit, ends each run, so the scores do not depend on the load of a shared runner;
// only the times do, and they are compared only within one job, where both sides run on the same machine.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MARKER = '<!-- solver-benchmark -->';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TEST_DIR = 'timetable-app/src/test/java/bg/tuvarna/timetable/planning/control';
const CLASS = 'bg.tuvarna.timetable.planning.control.SolverBenchmark';
const DEPENDENCY_PLUGIN = 'org.apache.maven.plugins:maven-dependency-plugin:3.8.1:build-classpath';

/** The median; for an even number the mean of the two middle values. */
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Largest minus smallest value. */
export const spread = (values) => Math.max(...values) - Math.min(...values);

/**
 * The verdict of head against base. Worse: a lower median hard, or a median soft below the median soft of base
 * minus the spread of base between its seeds (the rule of Q001). Better: the same the other way round.
 * @returns {'same' | 'better' | 'worse' | 'within the spread'}
 */
export function verdict(base, head) {
  const scores = (r) => r.runs.map((x) => `${x.seed}:${x.score}`).join(' ');
  if (scores(base) === scores(head)) return 'same';
  const bh = median(base.runs.map((r) => r.hard));
  const hh = median(head.runs.map((r) => r.hard));
  if (hh < bh) return 'worse';
  if (hh > bh) return 'better';
  const bs = median(base.runs.map((r) => r.soft));
  const hs = median(head.runs.map((r) => r.soft));
  const margin = spread(base.runs.map((r) => r.soft));
  if (hs < bs - margin) return 'worse';
  if (hs > bs + margin) return 'better';
  return 'within the spread';
}

/** The weights that differ: [rule, base, head], with "—" where a side does not set the rule. */
export function weightChanges(base, head) {
  const ids = [...new Set([...Object.keys(base.weights ?? {}), ...Object.keys(head.weights ?? {})])].sort();
  return ids
    .map((id) => [id, base.weights?.[id] ?? '—', head.weights?.[id] ?? '—'])
    .filter(([, b, h]) => b !== h);
}

const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const seconds = (ms) => (ms / 1000).toFixed(1);
const signed = (n) => (n > 0 ? `+${fmt(n)}` : fmt(n));

const HEADLINE = {
  same: 'same scores as `main`',
  better: 'better than `main`',
  worse: '⚠️ worse than `main`',
  'within the spread': 'within the spread of `main`',
};

/** The Markdown comment of the pull request. */
export function report(base, head, { baseRef = 'main', headRef = 'branch' } = {}) {
  const v = verdict(base, head);
  const bySeed = new Map(base.runs.map((r) => [r.seed, r]));
  const lines = [
    MARKER,
    `### Solver benchmark: ${HEADLINE[v]}`,
    '',
    `Sample \`${head.data}\` (${head.lessons} classes), ${head.steps} local-search steps per seed, both sides on the same runner one after the other. ` +
      'The step limit makes the scores repeatable; the times depend on the runner.',
    '',
    `| Seed | ${baseRef}: hard / soft | ${headRef}: hard / soft | Δ hard / Δ soft | ${baseRef}: s | ${headRef}: s |`,
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const h of head.runs) {
    const b = bySeed.get(h.seed);
    lines.push(
      b
        ? `| ${h.seed} | ${b.hard} / ${b.soft} | ${h.hard} / ${h.soft} | ${signed(h.hard - b.hard)} / ${signed(h.soft - b.soft)} | ${seconds(b.millis)} | ${seconds(h.millis)} |`
        : `| ${h.seed} | — | ${h.hard} / ${h.soft} | — | — | ${seconds(h.millis)} |`,
    );
  }
  const m = (r, key) => median(r.runs.map((x) => x[key]));
  lines.push(
    `| **Median** | ${fmt(m(base, 'hard'))} / ${fmt(m(base, 'soft'))} | ${fmt(m(head, 'hard'))} / ${fmt(m(head, 'soft'))} | ` +
      `${signed(m(head, 'hard') - m(base, 'hard'))} / ${signed(m(head, 'soft') - m(base, 'soft'))} | ${seconds(m(base, 'millis'))} | ${seconds(m(head, 'millis'))} |`,
    '',
    `Speed (median score calculations per second): ${baseRef} ${Math.round(m(base, 'scoreCalculationsPerSecond'))}, ` +
      `${headRef} ${Math.round(m(head, 'scoreCalculationsPerSecond'))}.`,
    `Spread of ${baseRef} between seeds: soft ${fmt(spread(base.runs.map((r) => r.soft)))}. ` +
      'Worse means a lower median hard, or a median soft below that of main minus this spread (Q001).',
  );
  const changes = weightChanges(base, head);
  if (changes.length) {
    lines.push(
      '',
      'Weights that differ (the scores are summed with different weights):',
      '',
      `| Rule | ${baseRef} | ${headRef} |`,
      '| --- | --- | --- |',
      ...changes.map(([id, b, h]) => `| \`${id}\` | ${b} | ${h} |`),
    );
  }
  if ([...base.runs, ...head.runs].some((r) => r.timedOut)) {
    lines.push('', '⚠️ A run reached the safety time limit before its steps, so its score is not repeatable.');
  }
  return `${lines.join('\n')}\n`;
}

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} ended with ${r.status ?? r.signal}`);
}

const classpathFile = (repo) => join(repo, 'timetable-app/target/benchmark-classpath.txt');

/** Compiles timetable-app of `repo` with its tests and writes its classpath; adds SolverBenchmark.java if missing. */
export function build(repo = ROOT) {
  const target = join(repo, TEST_DIR, 'SolverBenchmark.java');
  if (!existsSync(target)) copyFileSync(join(ROOT, TEST_DIR, 'SolverBenchmark.java'), target);
  sh('./mvnw', buildArgs(repo), { cwd: repo });
}

/**
 * The Maven arguments of `build`. `-am` builds the modules timetable-app depends on as they are in `repo`, so a new
 * module (such as timetable-requests) needs no list here, and the base and the head of a pull request may differ in
 * their modules. Every module of the reactor writes the file; timetable-app comes last, and its list names the
 * target/classes of the other modules of this build.
 */
export function buildArgs(repo = ROOT) {
  return ['-B', '-ntp', '-q', '-pl', 'timetable-app', '-am', 'test-compile', DEPENDENCY_PLUGIN,
    `-Dmdep.outputFile=${classpathFile(repo)}`, '-Dmdep.includeScope=test'];
}

/** Runs SolverBenchmark in `repo`, built first unless `noBuild`. */
export function run({ repo = ROOT, out, label = 'run', extra = [], noBuild = false }) {
  if (!noBuild || !existsSync(classpathFile(repo))) build(repo);
  const cp = [join(repo, 'timetable-app/target/test-classes'), join(repo, 'timetable-app/target/classes'),
    readFileSync(classpathFile(repo), 'utf8').trim()].join(delimiter);
  const args = [`--label=${label}`, ...(out ? [`--out=${resolve(out)}`] : []), ...extra];
  sh('java', ['-cp', cp, CLASS, ...args], { cwd: repo });
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'compare') {
    const [basePath, headPath] = rest;
    if (!basePath || !headPath) throw new Error('usage: compare <base.json> <head.json>');
    const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
    process.stdout.write(report(read(basePath), read(headPath), {
      baseRef: process.env.BASE_REF || 'main', headRef: process.env.HEAD_REF || 'branch',
    }));
    return;
  }
  if (command === 'build') {
    build(rest[0] === '--repo' ? resolve(rest[1]) : ROOT);
    return;
  }
  if (command === 'run') {
    const opts = { extra: [] };
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--') { opts.extra = rest.slice(i + 1); break; }
      if (rest[i] === '--no-build') { opts.noBuild = true; continue; }
      const key = rest[i].replace(/^--/, '');
      if (!['repo', 'out', 'label'].includes(key)) throw new Error(`unknown option ${rest[i]}`);
      opts[key] = rest[++i];
    }
    if (opts.repo) opts.repo = resolve(opts.repo);
    run(opts);
    return;
  }
  throw new Error('usage: benchmark.mjs build [--repo <dir>] | run [--repo <dir>] [--out <file>] [--label <name>] [--no-build] [-- options] | compare <base> <head>');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
