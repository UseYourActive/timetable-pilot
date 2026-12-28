import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { choose, IN_USE_HOURS, MAIN, purposeOf, report, summary, WARN_BYTES } from './caches.mjs';

// The caches as GitHub listed them on 2026-12-27 (10.6 GB in 159), and the pull requests open then.
const recorded = JSON.parse(readFileSync('tools/orchestrator/fixtures/caches-2026-12-27.json', 'utf8'));
const OPEN = [337, 308, 307, 279];
const NOW = Date.parse('2026-12-27T22:00:00Z');
const HOUR = 3_600_000;
const removedIds = (caches, open = OPEN, now = NOW) => new Set(choose(caches, open, now).map((c) => c.id));

/** The newest cache on main of a purpose that starts with `prefix`. */
const newestOnMain = (caches, prefix) => caches
  .filter((c) => c.ref === MAIN && purposeOf(c.key) === prefix)
  .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];

const KEPT = ['setup-java-Linux-x64-maven', 'setup-java-Linux-x64-maven-wrapper', 'node-cache-Linux-x64-npm', 'plantuml'];

test('the purpose of a cache leaves out hashes, commits, dates and versions', () => {
  assert.equal(purposeOf('setup-java-Linux-x64-maven-8e216b40bab6f2a0f8353df307a0a2fa63ddfdacaa8220377d9c744da3b8bfb2'), 'setup-java-Linux-x64-maven');
  assert.equal(purposeOf('setup-java-Linux-x64-maven-wrapper-132a34bbed8c0e24db5750af83d94cbc646a5f0b6e5e0fdbfb43c95f80c28d24'), 'setup-java-Linux-x64-maven-wrapper');
  assert.equal(purposeOf('node-cache-Linux-x64-npm-86ba21ed45c787918c7c25a663974daea2c6587d1d946c30f1bc9e8eb828069d'), 'node-cache-Linux-x64-npm');
  assert.equal(purposeOf('plantuml-90f81ef8384410f5233dfb577974660c15236bd82f885de12321ae9392166be9'), 'plantuml');
  assert.equal(purposeOf('cache-trivy-2026-12-27'), 'cache-trivy');
  assert.equal(purposeOf('trivy-binary-v0.77.0-Linux-X64'), 'trivy-binary-Linux-X64');
  assert.equal(purposeOf('codeql-overlay-base-database-2-3df6e5f3de5be25b-java-2.27.7-c9a5f19b623f0cbadf1f6eac8b492216da8d6bb9-52175584565-1'),
    'codeql-overlay-base-database-2-3df6e5f3de5be25b-java');
});

test('the newest Maven, npm and PlantUML cache of main is never removed in the recorded list', () => {
  const gone = removedIds(recorded);
  for (const prefix of KEPT) {
    const newest = newestOnMain(recorded, prefix);
    assert.ok(newest, prefix);
    assert.ok(!gone.has(newest.id), `${prefix} would lose ${newest.key}`);
  }
});

test('the newest cache of every purpose on main stays, whatever the time and the open pull requests', () => {
  for (const now of [NOW, NOW + 3 * HOUR, NOW + 30 * 24 * HOUR]) {
    for (const open of [OPEN, []]) {
      const gone = removedIds(recorded, open, now);
      const purposes = new Set(recorded.filter((c) => c.ref === MAIN).map((c) => purposeOf(c.key)));
      for (const purpose of purposes) assert.ok(!gone.has(newestOnMain(recorded, purpose).id), purpose);
    }
  }
});

test('caches of closed pull requests go, those of open ones stay', () => {
  const gone = removedIds(recorded);
  for (const c of recorded.filter((x) => x.ref.startsWith('refs/pull/'))) {
    const pr = Number(c.ref.split('/')[2]);
    assert.equal(gone.has(c.id), !OPEN.includes(pr), c.ref);
  }
  // Right after #279 closes, its Maven cache is chosen at the next cleaning.
  const closed = recorded.find((c) => c.ref === 'refs/pull/279/merge');
  assert.ok(removedIds(recorded, [337, 308, 307]).has(closed.id));
});

test('an older generation that is still read for another lock file stays, a superseded one goes', () => {
  const c = (id, key, created, read) => ({ id, ref: MAIN, key, size_in_bytes: 1, created_at: created, last_accessed_at: read });
  const caches = [
    c(1, 'node-cache-Linux-x64-npm-' + 'a'.repeat(64), '2026-12-25T10:00:00Z', '2026-12-27T21:50:00Z'), // site, read before the newest appeared
    c(2, 'node-cache-Linux-x64-npm-' + 'b'.repeat(64), '2026-12-27T21:53:00Z', '2026-12-27T21:53:00Z'), // frontend, newest
    c(3, 'node-cache-Linux-x64-npm-' + 'c'.repeat(64), '2026-12-25T10:00:00Z', '2026-12-27T23:00:00Z'), // read after the newest
    c(4, 'node-cache-Linux-x64-npm-' + 'd'.repeat(64), '2026-12-24T10:00:00Z', '2026-12-25T10:00:00Z'), // superseded long ago
  ];
  assert.deepEqual([...removedIds(caches, [], NOW)], [4]);
  assert.deepEqual([...removedIds(caches, [], Date.parse('2026-12-28T00:00:00Z'))].sort(), [1, 4]);
  assert.deepEqual([...removedIds(caches, [], Date.parse('2026-12-27T23:00:00Z') + (IN_USE_HOURS + 1) * HOUR)].sort(), [1, 3, 4]);
});

test('on the recorded list the cleaning brings the total far below 8 GB', () => {
  const { text, total } = summary(recorded, choose(recorded, OPEN, NOW));
  assert.ok(total < WARN_BYTES, `${total}`);
  assert.match(text, /Caches of GitHub Actions/);
  assert.match(text, /before the cleaning 10\.\d\d GB in 159/);
  assert.doesNotMatch(text, /Above the limit/);
  assert.match(summary(recorded, []).text, /Above the limit of 8 GB/);
});

test('every run writes the total into its summary and its log', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'caches-')), 'summary.md');
  const lines = [];
  const result = summary(recorded, choose(recorded, OPEN, NOW));
  report(result, (line) => lines.push(line), file);
  const total = `${(result.total / 1e9).toFixed(2)} GB in`;
  assert.ok(readFileSync(file, 'utf8').includes(total), 'summary of the run');
  assert.ok(lines.join('\n').includes(total), 'log');
  assert.ok(!lines.some((l) => l.startsWith('::warning::')));
  const full = [];
  report(summary(recorded, []), (line) => full.push(line), undefined);
  assert.match(full.at(-1), /::warning::The caches hold 10\.\d\d GB, more than 8 GB/);
});

test('a cleaning that fails only warns, so nothing waits for it', () => {
  const source = readFileSync('tools/orchestrator/caches.mjs', 'utf8');
  assert.match(source, /main\(\)\.catch\(/);
  assert.doesNotMatch(source, /process\.exit\(/);
  const workflow = readFileSync('.github/workflows/caches.yml', 'utf8');
  assert.match(workflow, /continue-on-error: true/);
  assert.match(workflow, /types: \[closed\]/);
  // No other event of a pull request starts it, so it never appears among the checks of an open one.
  assert.equal((workflow.match(/pull_request/g) ?? []).length, 1);
  assert.doesNotMatch(readFileSync('tools/ci/gate.mjs', 'utf8'), /cache/i);
});

test('pull requests only read the PlantUML cache; main saves it', () => {
  // The thesis steps of ci.yml and pages.yml are in the composite action (#212), so its cache steps count too.
  const ci = ['.github/workflows/ci.yml', '.github/actions/thesis/action.yml'].map((f) => readFileSync(f, 'utf8')).join('\n');
  assert.doesNotMatch(ci, /uses: actions\/cache@/, 'actions/cache saves on pull requests too');
  const saves = ci.split('\n').map((line, i, lines) => (/uses: actions\/cache\/save@/.test(line) ? lines[i - 1] : null)).filter(Boolean);
  assert.ok(saves.length >= 2);
  for (const condition of saves) assert.match(condition, /github\.event_name != 'pull_request'/);
});
