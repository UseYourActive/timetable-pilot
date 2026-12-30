import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as reuse from './reuse.mjs';

const { CONTAINER, DESIGN, E2E, MONITORING, MUTATION, REUSED, SERVER_INSTALL } = reuse;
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

for (const check of [...REUSED, SERVER_INSTALL]) {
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
  const all = [...REUSED, SERVER_INSTALL];
  assert.equal(new Set(all.map((check) => reuse.markerOf(check, base))).size, all.length);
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

// The jobs that start the whole stack: container, monitoring and e2e (#625), design (#960).
const STACK = [CONTAINER, MONITORING, E2E, DESIGN];
const printsOf = (more = [], yaml = ci) => STACK.map((check) => reuse.fingerprint(check, tree(...more), yaml));
const stackBase = printsOf();
/** The names of the stack jobs whose fingerprint differs from the one of the unchanged files. */
const changedBy = (more, yaml) => STACK.filter((_, i) => printsOf(more, yaml)[i] !== stackBase[i]).map((check) => check.name);
const ALL_STACK = ['container', 'monitoring', 'e2e', 'design'];
const ciJob = (name) => ci.match(new RegExp(`\\n {2}${name}:\\n[\\s\\S]*?(?=\\n {2}[\\w-]+:\\n)`))[0];

test('a changed document keeps the fingerprints of container, monitoring, e2e and design', () => {
  for (const path of ['docs/spec.md', 'docs/agents/README.md', 'README.md', 'thesis/chapters/Б-manual.md', 'site/index.md', 'agents/roles/tester.md',
    'tools/orchestrator/run.mjs', '.github/workflows/nightly.yml']) {
    assert.deepEqual(changedBy([file(path)]), [], path);
    assert.deepEqual(printsOf([file(path)]), printsOf([file(path, 'b')]), `${path}: other content`);
  }
});

test('whatever container, monitoring, e2e and design read gives each of them another fingerprint', () => {
  const modules = ['api', 'render', 'requests', 'app', 'export', 'auth', 'it'].map((name) => `timetable-${name}/src/main/java/B.java`);
  for (const path of [...modules, 'frontend/src/App.tsx', 'frontend/e2e/main-path.e2e.ts', 'keycloak/realm/timetable-realm.json', 'data/ai-sit.json', 'compose.yaml',
    'compose.ci.yaml', '.nvmrc', 'monitoring/loki/loki.yaml', 'scripts/smoke.ps1', 'tools/ci/reuse.mjs', 'something-new/a.txt', 'new.yaml']) {
    assert.deepEqual(changedBy([file(path)]), ALL_STACK, path);
    const [one, other] = [printsOf([file(path)]), printsOf([file(path, 'b')])];
    for (const i of STACK.keys()) assert.notEqual(one[i], other[i], `${path}: other content (${STACK[i].name})`);
  }
  for (const check of STACK) {
    assert.notEqual(reuse.fingerprint(check, file('pom.xml'), ci), reuse.fingerprint(check, file('pom.xml', 'b'), ci), 'pom.xml');
  }
});

test('the tools of the browser tests count for e2e and design, those of the scan for design only (#960)', () => {
  assert.deepEqual(changedBy([file('tools/e2e/stack.mjs')]), ['e2e', 'design']);
  for (const path of ['tools/design/rules.mjs', 'tools/design/something-new.mjs']) assert.deepEqual(changedBy([file(path)]), ['design'], path);
  for (const path of ['tools/e2e/stack.mjs', 'tools/design/rules.mjs']) {
    assert.notEqual(reuse.fingerprint(DESIGN, tree(file(path)), ci), reuse.fingerprint(DESIGN, tree(file(path, 'b')), ci), `${path}: other content`);
  }
});

test('the text of one of these jobs in ci.yml counts for this job only, the lines before all jobs for all', () => {
  for (const { name } of STACK) {
    const job = ciJob(name);
    const changed = ci.replace(job, () => job.replace('timeout-minutes: 30', 'timeout-minutes: 31'));
    assert.notEqual(changed, ci);
    assert.deepEqual(changedBy([], changed), [name]);
  }
  assert.deepEqual(changedBy([], ci.replace('permissions:\n', 'env:\n  MAVEN_ARGS: -q\npermissions:\n')), ALL_STACK);
  assert.deepEqual(changedBy([], ci.replace('  docs:\n', '  new-job:\n    runs-on: ubuntu-latest\n  docs:\n')), []);
});

const readRepo = (path) => {
  try {
    return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  } catch {
    return null;
  }
};
/** Every script of tools/ and scripts/ that the jobs of a check call, also through another script or npm. Only a job itself runs a test. */
function scriptsOf(check, yaml) {
  const found = new Set();
  const npm = JSON.parse(readRepo('frontend/package.json')).scripts;
  const visit = (text, from) => {
    // The help of a PowerShell script, <# ... #>, names commands without calling them.
    const code = text.replace(/^<#[\s\S]*?^#>/gm, '').split('\n').filter((l) => !/^\s*(#|\/\/|\*)/.test(l)).join('\n');
    const viaNpm = [...code.matchAll(/npm run ([\w:-]+)/g)].map((m) => npm[m[1]] ?? '').join('\n');
    const named = [...`${code}\n${viaNpm}`.matchAll(/(?:tools|scripts)\/[\w./-]+\.(?:mjs|sh|ps1)/g)].map((m) => m[0]);
    const beside = [...code.matchAll(/(?:from '\.\/|import\('\.\/|\$PSScriptRoot\/)([\w./-]+)/g)].map((m) => posix.join(posix.dirname(from), m[1]));
    const above = [...code.matchAll(/from '(\.\.\/[\w./-]+)'/g)].map((m) => posix.join(posix.dirname(from), m[1]));
    for (const path of [...named, ...beside, ...above]) {
      if (found.has(path) || (from !== 'ci.yml' && path.endsWith('.test.mjs'))) continue;
      const script = readRepo(path);
      if (script === null) continue;
      found.add(path);
      visit(script, path);
    }
  };
  visit(reuse.relevantText(check, yaml), 'ci.yml');
  return [...found];
}
const uncounted = (check, yaml) => scriptsOf(check, yaml).filter((path) => reuse.fingerprint(check, tree(file(path)), yaml) === reuse.fingerprint(check, tree(), yaml));

test('every script that container, monitoring, e2e or design calls, also through another script, counts for it', () => {
  const expected = {
    container: ['tools/ci/changes.mjs', 'tools/ci/paths.mjs', 'tools/ci/background.sh', 'tools/ci/maven-plugins.sh', 'tools/ci/trivy-libs.sh', 'scripts/smoke.ps1', 'scripts/_lib.ps1'],
    monitoring: ['tools/ci/background.sh', 'scripts/smoke.ps1', 'tools/monitoring/alert-status.mjs', 'tools/monitoring/dashboards.mjs'],
    e2e: ['tools/ci/maven-plugins.sh', 'tools/e2e/stack.mjs'],
    design: ['tools/ci/maven-plugins.sh', 'tools/design/planted.test.mjs', 'tools/design/report.mjs', 'tools/design/rules.mjs', 'tools/design/scan.mjs', 'tools/e2e/stack.mjs'],
  };
  for (const check of STACK) {
    const scripts = scriptsOf(check, ci);
    for (const path of expected[check.name]) assert.ok(scripts.includes(path), `${path} is not found for ${check.name}`);
    assert.deepEqual(uncounted(check, ci), [], check.name);
    // A call of a script that does not count is found.
    const job = ciJob(check.name);
    const planted = ci.replace(job, () => job.replace('run: tools/ci/maven-plugins.sh', 'run: node tools/docs/markdown-links.mjs'));
    assert.ok(uncounted(check, planted).includes('tools/docs/markdown-links.mjs'), check.name);
  }
  // dashboards.mjs compares the dashboards with the metrics that this document lists.
  assert.ok(changedBy([file('docs/architecture/08-concepts.md')]).includes('monitoring'));
});

test('the marker of each of these jobs is stored after its last step, only when all passed, for 7 days', () => {
  for (const { name } of STACK) {
    const job = ciJob(name);
    const steps = job.split(/\n(?= {6}- )/).slice(1);
    const last = steps.at(-1);
    assert.match(last, /uses: actions\/upload-artifact@/, name);
    if (name === 'design') assert.ok(steps.findIndex((s) => s.startsWith('      - name: Gate')) === steps.length - 3, 'only its text file is written between the gate and the marker');
    assert.ok(last.includes(`name: '${name}-passed-\${{ needs.changes.outputs.${name}-inputs }}'`), last);
    assert.match(last, /retention-days: 7,/);
    // Without a condition a step runs only when every step before it succeeded and the run was not cancelled.
    assert.doesNotMatch(last, /^\s+if:/m, name);
    assert.doesNotMatch(job, /continue-on-error/, name);
    assert.equal(ci.split(`${name}-passed-`).length, 2, 'stored in one place only');
    assert.ok(ciJob('changes').includes(`      ${name}-inputs: \${{ steps.choose.outputs.${name}-inputs }}\n`), `${name}-inputs is an output`);
  }
});

const chosenAll = { backend: true, container: true, monitoring: true, e2e: true, design: true, mutation: true };
const leave = (event, chosen, hasPassed) => reuse.leaveOut(event, chosen, { printOf: (check) => `print-${check.name}`, hasPassed });

test('a pull request and main leave out what has passed, and run what has not or is not known', async () => {
  for (const event of ['pull_request', 'push']) {
    const passed = await leave(event, chosenAll, async (check, print) => print === `print-${check.name}`);
    assert.deepEqual(passed.chosen, { backend: true, container: false, monitoring: false, e2e: false, design: false, mutation: false }, event);
    assert.deepEqual((await leave(event, chosenAll, async () => false)).chosen, chosenAll, event);
    for (const one of [E2E, DESIGN]) {
      assert.deepEqual((await leave(event, chosenAll, async (check) => check === one)).chosen, { ...chosenAll, [one.name]: false }, `${event}: ${one.name}`);
    }
  }
});

test('expired, from a fork or no answer from GitHub: the stack jobs run', async () => {
  const artifact = (name, extra) => ({ name, expired: false, workflow_run: { repository_id: 1, head_repository_id: 1 }, ...extra });
  const answered = async (get) => {
    const { chosen } = await leave('push', chosenAll, (check, print) => reuse.passedBefore(check, print, { repository: 'a/b', token: 't', get }));
    return ALL_STACK.filter((name) => chosen[name]);
  };
  const listing = (extra) => async (url) => ({ ok: true, json: async () => ({ artifacts: [artifact(new URL(url).searchParams.get('name'), extra)] }) });
  assert.deepEqual(await answered(listing({})), [], 'a valid marker leaves them out');
  assert.deepEqual(await answered(listing({ expired: true })), ALL_STACK);
  assert.deepEqual(await answered(listing({ workflow_run: { repository_id: 1, head_repository_id: 2 } })), ALL_STACK);
  assert.deepEqual(await answered(async () => ({ ok: false })), ALL_STACK);
  assert.deepEqual(await answered(async () => { throw new Error('no network'); }), ALL_STACK);
});

test('a manual run runs the stack jobs whatever the markers say, and still names their fingerprints', async () => {
  const { chosen, prints } = await leave('workflow_dispatch', chosenAll, async () => true);
  assert.deepEqual(chosen, { ...chosenAll, mutation: false });
  assert.deepEqual(prints, { container: 'print-container', monitoring: 'print-monitoring', e2e: 'print-e2e', design: 'print-design', mutation: 'print-mutation' });
});

test('a job that the changed files leave out stays out, without a question to GitHub', async () => {
  const none = Object.fromEntries(Object.keys(chosenAll).map((job) => [job, false]));
  const { chosen, prints } = await leave('pull_request', none, async () => assert.fail('asked'));
  assert.deepEqual(chosen, none);
  assert.deepEqual(Object.values(prints), ['', '', '', '', '']);
});

test('the nightly runs ci.yml as the manual run that it is itself', () => {
  const nightly = readRepo('.github/workflows/nightly.yml').replaceAll('\r\n', '\n');
  // The called workflow sees the event of its caller, so any other event here would make the markers count.
  assert.match(nightly, /^on:\n {2}workflow_dispatch:\npermissions:/m);
  const job = nightly.match(/\n {2}ci:\n[\s\S]*?(?=\n {2}[\w-]+:\n)/)[0];
  assert.match(job, /\n {4}uses: \.\/\.github\/workflows\/ci\.yml$/);
  assert.match(job, /\n {6}contents: read\n {6}actions: read\b/, 'changes and backend ask for no more than the caller has');
  assert.doesNotMatch(job, /\n {4}(if|secrets):/, 'always, and without the token: the SonarQube step looks for jobs by names that a called workflow changes');
  assert.match(ci, /^on:\n(?: {2}.*\n)* {2}workflow_call:\n/m);
  assert.match(ciJob('changes'), /EVENT: \$\{\{ github\.event_name \}\}/);
  assert.match(ci, /\n {2}group: ci-\$\{\{ github\.ref \}\}\$\{\{ github\.event_name == 'workflow_dispatch' && '-manual' \|\| '' \}\}\n/, 'it does not replace a waiting run of main');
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
