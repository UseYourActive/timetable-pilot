import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as reuse from './reuse.mjs';

const { MUTATION, SERVER_INSTALL } = reuse;
// The mutation tests.
const fingerprint = (tree, yaml) => reuse.fingerprint(MUTATION, tree, yaml);
const relevantCi = (yaml) => reuse.relevantText(MUTATION, yaml);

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

for (const check of [MUTATION, SERVER_INSTALL]) {
  const marker = reuse.markerOf(check, base);
  const artifact = (extra = {}) => ({ name: marker, expired: false, workflow_run: { repository_id: 1, head_repository_id: 1 }, ...extra });
  const passed = (artifacts) => reuse.passed(check, artifacts, base);

  test(`${check.name}: only a valid marker of this repository counts`, () => {
    assert.equal(passed([artifact()]), true);
    assert.equal(passed([]), false);
    assert.equal(passed([artifact({ expired: true })]), false);
    assert.equal(passed([artifact({ name: reuse.markerOf(check, '0') })]), false);
    assert.equal(passed([artifact({ workflow_run: { repository_id: 1, head_repository_id: 2 } })]), false, 'a fork');
    assert.equal(passed([artifact({ workflow_run: null })]), false);
  });

  test(`${check.name}: without an answer from GitHub the tests run`, async () => {
    const ask = (get) => reuse.passedBefore(check, base, { repository: 'a/b', token: 't', get });
    assert.equal(await ask(async (url) => ({ ok: url.endsWith(`&name=${marker}`), json: async () => ({ artifacts: [artifact()] }) })), true);
    assert.equal(await ask(async () => ({ ok: false, json: async () => ({ artifacts: [artifact()] }) })), false);
    assert.equal(await ask(async () => ({ ok: true, json: async () => { throw new Error('no JSON'); } })), false);
    assert.equal(await ask(async () => { throw new Error('no network'); }), false);
  });
}

test('the marker of one check says nothing about another', () => {
  assert.notEqual(reuse.markerOf(MUTATION, base), reuse.markerOf(SERVER_INSTALL, base));
});

test('the marker is uploaded only after the score was checked', () => {
  const job = ci.match(/\n {2}mutation:\n[\s\S]*?(?=\n {2}[\w-]+:\n)/)[0];
  assert.ok(job.indexOf('mutation-passed-') > job.indexOf('mutation-score.mjs'));
  const last = job.slice(job.lastIndexOf('- name:'));
  assert.match(last, /mutation-passed-/);
  assert.doesNotMatch(last, /if:|continue-on-error/, 'a failed check before it must stop it');
});

test('the real repository has a fingerprint, and no name in quotes', () => {
  assert.match(fingerprint(reuse.treeOfHead(), ci), /^[0-9a-f]{40}$/);
  assert.match(reuse.fingerprintOfHead(SERVER_INSTALL), /^[0-9a-f]{40}$/);
  assert.match(reuse.treeOfHead(), /\tthesis\/chapters\/Б-manual\.md\n/, 'a quoted name would fit no pattern and count as read');
});

// The server installation test.
const installYml = readFileSync(new URL(`../../${SERVER_INSTALL.workflow}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const installPrint = (more = [], yaml = installYml) => reuse.fingerprint(SERVER_INSTALL, tree(...more), yaml);
const installBase = installPrint();
const jobOf = (name) => installYml.match(new RegExp(`\\n {2}${name}:\\n[\\s\\S]*?(?=\\n {2}[\\w-]+:\\n|$(?![\\s\\S]))`))[0];
const install = jobOf('install');

test('whatever the installation test reads changes its fingerprint', () => {
  for (const path of ['deploy/install.sh', 'deploy/lib.sh', 'data/ai-sit.json', 'data/synthetic/students.csv', 'keycloak/realm/timetable-realm.json',
    'frontend/src/App.tsx', 'frontend/Dockerfile', 'timetable-api/pom.xml', 'timetable-app/src/main/java/B.java', 'timetable-auth/pom.xml',
    'timetable-export/pom.xml', 'timetable-render/pom.xml', 'timetable-requests/pom.xml', 'compose.yaml', 'monitoring/loki/loki.yaml', 'mvnw',
    '.mvn/jvm.config', '.dockerignore', '.github/scripts/caddy-ports-free.sh', 'tools/ci/reuse.mjs', 'tools/ci/paths.mjs', 'something-new/a.txt', 'new.yaml']) {
    assert.notEqual(installPrint([file(path)]), installBase, path);
    assert.notEqual(installPrint([file(path)]), installPrint([file(path, 'b')]), `${path}: other content`);
  }
  const pom = (hash) => reuse.fingerprint(SERVER_INSTALL, file('pom.xml', hash), installYml);
  assert.notEqual(pom('a'), pom('b'), 'pom.xml');
  assert.notEqual(installPrint([], installYml.replace('timeout-minutes: 60', 'timeout-minutes: 61')), installBase, 'server-install.yml');
});

test('documents, the thesis, the agents and other tools do not', () => {
  for (const path of ['docs/spec.md', 'thesis/chapters/01-introduction.md', 'thesis/chapters/Б-manual.md', 'site/index.md', 'agents/roles/tester.md', 'README.md',
    '.gitignore', 'scripts/up.ps1', 'tools/orchestrator/run.mjs', 'tools/ci/changes.mjs', '.github/workflows/ci.yml']) {
    assert.equal(installPrint([file(path)]), installBase, path);
    assert.equal(installPrint([file(path, 'b')]), installBase, path);
  }
});

test('every file of the repository that server-install.yml names is part of the fingerprint', () => {
  // Every word of the steps that is the path of a file: a script that is called, also one without a known ending.
  const words = new Set(installYml.slice(installYml.indexOf('\njobs:')).split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').match(/[\w./-]+/g).map((w) => w.replace(/^\.\//, '')));
  const known = reuse.treeOfHead().split('\n').filter(Boolean).map((line) => line.slice(line.indexOf('\t') + 1));
  const named = known.filter((path) => words.has(path));
  for (const path of ['.github/scripts/caddy-ports-free.sh', '.github/scripts/memory-in-use.sh', '.github/scripts/monitoring-containers.sh', 'deploy/install.sh', 'mvnw', 'tools/ci/reuse.mjs']) {
    assert.ok(named.includes(path), `${path} is not found in the workflow`);
  }
  const rest = file('something');
  const without = reuse.fingerprint(SERVER_INSTALL, rest, installYml);
  for (const path of named) assert.notEqual(reuse.fingerprint(SERVER_INSTALL, `${rest}\n${file(path)}`, installYml), without, `${path} does not count`);
});

test('the marker of the installation test is stored after its last step, only when all passed, for 7 days', () => {
  const steps = install.split(/\n(?= {6}- )/).slice(1);
  const last = steps.at(-1);
  assert.match(last, /uses: actions\/upload-artifact@/);
  assert.ok(last.includes("name: 'server-install-passed-${{ needs.files.outputs.inputs }}'"), last);
  assert.match(last, /retention-days: 7,/);
  // A condition without always(), failure() or cancelled() includes success().
  assert.deepEqual(last.match(/^\s+if:.*$/gm).map((l) => l.trim()), ["if: needs.files.outputs.inputs != ''"]);
  assert.equal(installYml.split('server-install-passed-').length, 2, 'stored in one place only');
  assert.doesNotMatch(install, /continue-on-error/, 'a failed step must stop the marker');
});

test('the installation test is left out only after a successful answer, never on a manual run', () => {
  const condition = install.match(/\n {4}if: \$\{\{ (.*) \}\}\n/)[1];
  const runs = (event, result, passed, cancelled = false) => new Function('cancelled', 'github', 'needs', `return ${condition}`)(
    () => cancelled, { event_name: event }, { files: { result, outputs: { passed } } });
  for (const event of ['pull_request', 'push']) {
    assert.equal(runs(event, 'success', 'true'), false, event);
    assert.equal(runs(event, 'success', 'false'), true, event);
    assert.equal(runs(event, 'success', ''), true, `${event}: no answer`);
    for (const result of ['failure', 'cancelled', 'skipped']) {
      assert.equal(runs(event, result, ''), true, `${event}: ${result}`);
      assert.equal(runs(event, result, 'true'), true, `${event}: ${result} after an answer`);
    }
  }
  assert.equal(runs('workflow_dispatch', 'success', 'true'), true);
  assert.equal(runs('push', 'success', 'false', true), false, 'a cancelled run stays cancelled');
  assert.match(jobOf('files'), /\n {6}actions: read\b/);
});

test('the command names the fingerprint and says "not passed" without GitHub', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reuse-'));
  try {
    const output = join(dir, 'output');
    const run = (...args) => execFileSync(process.execPath, [fileURLToPath(new URL('./reuse.mjs', import.meta.url)), ...args], {
      encoding: 'utf8', stdio: 'pipe',
      // No request can carry this token, so the test needs no network.
      env: { ...process.env, GITHUB_REPOSITORY: 'a/b', GH_TOKEN: 'not\na token', GITHUB_OUTPUT: output },
    });
    const print = reuse.fingerprintOfHead(SERVER_INSTALL);
    assert.ok(run('server-install').includes(`has not passed yet with exactly these files: ${print}`));
    assert.equal(readFileSync(output, 'utf8'), `inputs=${print}\npassed=false\n`);
    assert.throws(() => run('something-else'), /Unknown check/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
