import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fingerprint, markerOf, passed, passedBefore, relevantCi } from './reuse.mjs';

const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const file = (path, hash = 'a') => `100644 blob ${hash.repeat(40)}\t${path}`;
const tree = (...more) => [file('pom.xml'), file('timetable-app/src/main/java/A.java'), ...more].join('\n');
const base = fingerprint(tree(), ci);

test('whatever the mutation tests read changes the fingerprint', () => {
  for (const path of ['timetable-app/src/test/java/ATest.java', 'timetable-export/pom.xml', 'data/ai-sit.json', '.mvn/jvm.config', 'mvnw',
    'docs/architecture/access.md', 'tools/ci/mutation-score.mjs', 'tools/ci/maven-plugins.sh', 'tools/ci/changes.mjs', 'tools/ci/paths.mjs', 'tools/ci/reuse.mjs', 'something-new.yaml']) {
    assert.notEqual(fingerprint(tree(file(path)), ci), base, path);
    assert.notEqual(fingerprint(tree(file(path)), ci), fingerprint(tree(file(path, 'b')), ci), `${path}: other content`);
  }
});

test('files they never read do not', () => {
  for (const path of ['.gitignore', 'docs/spec.md', 'frontend/src/App.tsx', 'monitoring/a.yml', 'deploy/x.sh', 'tools/ci/ci.test.mjs', '.github/workflows/agent.yml']) {
    assert.equal(fingerprint(tree(file(path)), ci), base, path);
  }
});

test('in ci.yml only the jobs of the mutation tests count, and the lines before all jobs', () => {
  const change = (from, to) => {
    const changed = ci.replace(from, () => to);
    assert.notEqual(changed, ci, 'the example must fit ci.yml');
    return fingerprint(tree(), changed);
  };
  assert.equal(change('  docs:\n', '  new-job:\n    runs-on: ubuntu-latest\n  docs:\n'), base);
  assert.notEqual(change('-Pmutation', '-Pmutation -DskipTests'), base);
  assert.notEqual(change('node tools/ci/mutation-score.mjs', 'echo'), base);
  assert.notEqual(change('node tools/ci/changes.mjs', 'echo'), base);
  assert.notEqual(change('permissions:\n', 'env:\n  MAVEN_ARGS: -q\npermissions:\n'), base);
  assert.throws(() => relevantCi('jobs:\n  mutation:\n    x: 1\n'), /missing/);
});

test('every script of these jobs is part of the fingerprint', () => {
  const scripts = new Set(relevantCi(ci).match(/tools\/[\w./-]+\.(?:mjs|sh)/g).filter((p) => !p.endsWith('.test.mjs')));
  assert.ok(scripts.size >= 3);
  for (const path of scripts) assert.notEqual(fingerprint(tree(file(path)), ci), base, path);
});

const artifact = (extra = {}) => ({ name: markerOf(base), expired: false, workflow_run: { repository_id: 1, head_repository_id: 1 }, ...extra });

test('only a valid marker of this repository counts', () => {
  assert.equal(passed([artifact()], base), true);
  assert.equal(passed([], base), false);
  assert.equal(passed([artifact({ expired: true })], base), false);
  assert.equal(passed([artifact({ name: markerOf('0') })], base), false);
  assert.equal(passed([artifact({ workflow_run: { repository_id: 1, head_repository_id: 2 } })], base), false, 'a fork');
  assert.equal(passed([artifact({ workflow_run: null })], base), false);
});

test('without an answer from GitHub the tests run', async () => {
  const ask = (get) => passedBefore(base, { repository: 'a/b', token: 't', get });
  assert.equal(await ask(async () => ({ ok: true, json: async () => ({ artifacts: [artifact()] }) })), true);
  assert.equal(await ask(async () => ({ ok: false, json: async () => ({ artifacts: [artifact()] }) })), false);
  assert.equal(await ask(async () => { throw new Error('no network'); }), false);
});

test('the marker is uploaded only after the score was checked', () => {
  const job = ci.match(/\n {2}mutation:\n[\s\S]*?(?=\n {2}[\w-]+:\n)/)[0];
  assert.ok(job.indexOf('mutation-passed-') > job.indexOf('mutation-score.mjs'));
  const last = job.slice(job.lastIndexOf('- name:'));
  assert.match(last, /mutation-passed-/);
  assert.doesNotMatch(last, /if:|continue-on-error/, 'a failed check before it must stop it');
});

test('the real repository has a fingerprint', () => {
  const real = execFileSync('git', ['ls-tree', '-r', 'HEAD'], { encoding: 'utf8', maxBuffer: 1e8 });
  assert.match(fingerprint(real, ci), /^[0-9a-f]{40}$/);
});
