import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALL, FILTERED, alertsChanged, changedFiles, choose, chosenFor, designChanged, sonarGithub } from './changes.mjs';
import { gate } from './gate.mjs';
import { fetchedByName, PLAIN_GIT, plugins, PROVIDER, repository, rootPom, SCANNER, stepOutput } from './ci-helpers.mjs';
import { leaveOut } from './reuse.mjs';
import { count, judge, percentage, threshold } from './mutation-score.mjs';

const runs = (files) => Object.keys(choose(files)).filter((job) => choose(files)[job]);
/** Every filtered job except the browser tests without a server, which read nothing of the server but its contracts (#961). */
const SERVER_JOBS = ['backend', 'container', 'monitoring', 'e2e', 'mutation'];

test('a document change runs none of the slow jobs', () => {
  assert.deepEqual(runs(['docs/spec.md', 'README.md', 'thesis/text/01.md', 'site/src/index.astro', 'agents/roles/x.md']), []);
});

test('a client change runs the backend (client coverage for the analysis), the container and all browser tests, not mutation', () => {
  assert.deepEqual(runs(['frontend/src/App.tsx']), ['backend', 'container', 'monitoring', 'e2e', 'ui-speed']);
});

test('a server change runs everything but the browser tests without a server', () => {
  assert.deepEqual(runs(['timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/X.java']), SERVER_JOBS);
  assert.deepEqual(runs(['timetable-export/src/main/java/A.java']), SERVER_JOBS);
});

test('shared files run every job that can test them', () => {
  assert.deepEqual(runs(['pom.xml']), SERVER_JOBS);
  assert.deepEqual(runs(['timetable-api/src/main/openapi/openapi.yaml']), FILTERED);
  assert.deepEqual(runs(['data/ai-sit.json']), SERVER_JOBS);
  assert.deepEqual(runs(['.github/workflows/ci.yml']), FILTERED);
  assert.deepEqual(runs(['tools/ci/changes.mjs']), FILTERED);
  assert.deepEqual(runs(['.mvn/wrapper/maven-wrapper.properties']), SERVER_JOBS);
  assert.deepEqual(runs(['mvnw']), SERVER_JOBS);
});

test('the Node version of CI runs every slow job (#606)', () => {
  const chosen = choose(['.nvmrc']);
  for (const job of ['backend', 'container', 'mutation']) assert.equal(chosen[job], true, job);
  assert.deepEqual(runs(['.nvmrc']), FILTERED);
});

test('the authentication service and the black-box tests run backend or container, not mutation', () => {
  assert.deepEqual(runs(['timetable-auth/src/main/java/A.java']), ['backend', 'container', 'monitoring', 'e2e']);
  assert.deepEqual(runs(['timetable-it/src/test/java/A.java']), ['container', 'monitoring', 'e2e']);
  assert.deepEqual(runs(['compose.yaml']), ['container', 'monitoring', 'e2e']);
  assert.deepEqual(runs(['monitoring/prometheus/prometheus.yml']), ['container', 'monitoring', 'e2e']);
  assert.deepEqual(runs(['scripts/smoke.ps1']), ['container', 'monitoring', 'e2e']);
});

test('the access table is read by the backend tests, so a change to it runs them (Q004)', () => {
  const jobs = runs(['docs/architecture/access.md']);
  assert.ok(jobs.includes('backend'), 'AccessRulesTest and AccessTest read it');
  assert.ok(jobs.includes('mutation'), 'PIT runs the tests of timetable-app');
  assert.deepEqual(runs(['docs/architecture/database.md']), [], 'other documents stay paperwork');
});

test('the Keycloak realm and users run the backend, whose authentication tests import them', () => {
  assert.deepEqual(runs(['keycloak/realm/timetable-realm.json']), ['backend', 'container', 'monitoring', 'e2e']);
  assert.deepEqual(runs(['keycloak/dev/timetable-users-0.json']), ['backend', 'container', 'monitoring', 'e2e']);
});

// The job that runs the tests of each module: its files outside the module are inputs of that job.
const TESTED_BY = {
  'timetable-api': ['backend', 'mutation'],
  'timetable-render': ['backend', 'mutation'],
  'timetable-requests': ['backend', 'mutation'],
  'timetable-app': ['backend', 'mutation'],
  'timetable-export': ['backend', 'mutation'],
  'timetable-auth': ['backend'],
  'timetable-it': ['container'],
};

const javaFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return javaFiles(path);
    return path.endsWith('.java') ? [path] : [];
  });

test('every repository file a Java test reads runs the job of that test', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const found = [];
  for (const [module, jobs] of Object.entries(TESTED_BY)) {
    const tests = join(root, module, 'src/test/java');
    if (!existsSync(tests)) continue;
    for (const file of javaFiles(tests)) {
      for (const [, path] of readFileSync(file, 'utf8').matchAll(/"([\w.-]+\/[\w./-]+\.\w+)"/g)) {
        if (path.startsWith(`${module}/`) || !existsSync(join(root, path))) continue;
        found.push(path);
        for (const job of jobs) assert.ok(runs([path]).includes(job), `${path} (read in ${module}) must run ${job}`);
      }
    }
  }
  assert.ok(found.includes('docs/architecture/access.md'), 'the scan finds the access table');
  assert.ok(found.includes('keycloak/realm/timetable-realm.json'), 'the scan finds the realm');
});

test('an unknown file runs everything, and one relevant file among documents is enough', () => {
  assert.deepEqual(runs(['something-new.yaml']), FILTERED);
  assert.deepEqual(runs(['docs/spec.md', 'timetable-app/pom.xml']), SERVER_JOBS);
  assert.deepEqual(runs(['docs/nested/README.md', 'timetable-app/README.md']), SERVER_JOBS);
});

test('agent tools and other workflows run no slow job', () => {
  assert.deepEqual(runs(['tools/orchestrator/decide.mjs', '.github/workflows/agent.yml']), []);
});

test('the alert rules are tested when they, the configuration of Prometheus or the workflow change, and only then (#317)', () => {
  assert.equal(alertsChanged(['monitoring/prometheus/rules/timetable.rules.yml']), true);
  assert.equal(alertsChanged(['docs/spec.md', 'monitoring/prometheus/prometheus.yml']), true);
  assert.equal(alertsChanged(['.github/workflows/ci.yml']), true);
  assert.equal(alertsChanged(['monitoring/grafana/dashboards/overview.json', 'timetable-app/pom.xml', 'compose.yaml']), false);
});

test('the design scan runs when the client, the scan, the Node version or the workflow changes, and only then (#446)', () => {
  for (const file of ['frontend/src/pages/ImportPage.tsx', 'tools/design/rules.mjs', '.nvmrc', '.github/workflows/ci.yml']) {
    assert.equal(designChanged([file]), true, file);
    assert.equal(designChanged(['docs/spec.md', file]), true, `${file} next to a document`);
  }
  assert.equal(designChanged(['docs/spec.md', 'timetable-app/pom.xml']), false);
  assert.equal(designChanged(['docs/frontend/x.md', 'tools/ci/changes.mjs', '.github/workflows/agent.yml']), false);
});

test('changes.mjs prints the choice of design for a pull request, and design=true outside of one (#446)', (t) => {
  const { cwd, edit } = repository(t, ['docs/spec.md', 'frontend/README.md']);
  const script = fileURLToPath(new URL('./changes.mjs', import.meta.url));
  assert.match(stepOutput(cwd, edit('docs/spec.md'), process.execPath, script), /^design=false$/m);
  // Without the token no earlier result is asked for.
  for (const event of ['push', 'workflow_dispatch']) {
    const env = { ...PLAIN_GIT, EVENT: event, BASE: '', GITHUB_OUTPUT: '', GITHUB_REPOSITORY: '', GH_TOKEN: '' };
    const { stdout, stderr } = spawnSync(process.execPath, [script], { cwd: fileURLToPath(new URL('../..', import.meta.url)), env, encoding: 'utf8' });
    assert.match(stdout, /^design=true$/m, `${event} ${stderr}`);
  }
});

/**
 * Runs changes.mjs in `cwd` with an answer of GitHub in place of the network.
 * @param {string} answer body of a function (name of the marker) that returns the artifacts, or throws
 * @returns {{output: string, asked: string[]}} its output and the markers it asked for
 */
function choiceWith(cwd, event, base, answer) {
  const fake = `globalThis.fetch = async (url) => {
    const name = new URL(url).searchParams.get('name');
    console.log('asked ' + name);
    const artifacts = ((name) => { ${answer} })(name);
    return { ok: true, json: async () => ({ artifacts }) };
  };`;
  const env = { ...PLAIN_GIT, EVENT: event, BASE: base, GITHUB_OUTPUT: '', GITHUB_REPOSITORY: 'a/b', GH_TOKEN: 't' };
  const args = ['--import', `data:text/javascript,${encodeURIComponent(fake)}`, fileURLToPath(new URL('./changes.mjs', import.meta.url))];
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' });
  assert.equal(status, 0, stderr);
  return { output: stdout, asked: [...stdout.matchAll(/^asked (.*)$/gm)].map((m) => m[1]) };
}
const markerAnswer = (extra = '') => `return [{ name, expired: false, workflow_run: { repository_id: 1, head_repository_id: 1 }, ${extra} }];`;

test('changes.mjs leaves the design scan out for a valid marker only, and never in a manual run (#960)', (t) => {
  const { cwd, edit } = repository(t, ['pom.xml', 'frontend/src/App.tsx']);
  const base = edit('frontend/src/App.tsx');
  const design = (event, answer) => {
    const { output, asked } = choiceWith(cwd, event, event === 'pull_request' ? base : '', answer);
    const [, print] = output.match(/^design-inputs=([0-9a-f]{40})$/m) ?? [];
    assert.ok(print, `${event}: the fingerprint is an output`);
    assert.equal(asked.includes(`design-passed-${print}`), event !== 'workflow_dispatch', event);
    const chosen = output.match(/^design=(.*)$/gm);
    assert.equal(chosen.length, 1, 'one line only');
    return chosen[0];
  };
  for (const event of ['pull_request', 'push']) {
    assert.equal(design(event, markerAnswer()), 'design=false', event);
    assert.equal(design(event, 'return [];'), 'design=true', `${event}: no marker`);
    assert.equal(design(event, markerAnswer('expired: true')), 'design=true', `${event}: expired`);
    assert.equal(design(event, markerAnswer('workflow_run: { repository_id: 1, head_repository_id: 2 }')), 'design=true', `${event}: a fork`);
    assert.equal(design(event, "throw new Error('no network');"), 'design=true', `${event}: no answer`);
  }
  assert.equal(design('workflow_dispatch', markerAnswer()), 'design=true');
});

test('a pull request with server code only gets no design scan and asks GitHub nothing about it (#960)', (t) => {
  const { cwd, edit } = repository(t, ['timetable-app/src/main/java/A.java']);
  const { output, asked } = choiceWith(cwd, 'pull_request', edit('timetable-app/src/main/java/A.java'), 'return [];');
  assert.match(output, /^design=false$/m);
  assert.match(output, /^design-inputs=$/m);
  assert.ok(asked.some((name) => name.startsWith('e2e-passed-')), 'it asks about the browser tests');
  assert.deepEqual(asked.filter((name) => name.startsWith('design-')), []);
});

test('the gate accepts a design scan left out on purpose, and no failed or unexplained skipped one (#446)', () => {
  const end = (chosen, result) => gate({ changes: changes({ design: chosen }), design: { result } });
  assert.deepEqual(end('false', 'skipped'), []);
  assert.deepEqual(end('true', 'success'), []);
  assert.deepEqual(end('true', 'failure'), ['design: failure']);
  assert.deepEqual(end('true', 'skipped'), ['design: skipped without being left out on purpose']);
});

// #638: SonarQube reads .github/, which PAPERWORK leaves out of backend, so a small analysis takes its place.
const analyses = (files, event = 'pull_request') => {
  const chosen = chosenFor(event, files);
  return { backend: chosen.backend, 'sonar-github': sonarGithub(chosen, files) };
};

test('a change in .github/ without backend gets the small SonarQube analysis, also among documents and agent tools (#638)', () => {
  for (const file of ['.github/actions/agent/action.yml', '.github/scripts/caddy-ports-free.sh', '.github/workflows/agent.yml']) {
    for (const files of [[file], ['docs/spec.md', file, 'tools/orchestrator/decide.mjs']]) {
      assert.deepEqual(analyses(files), { backend: false, 'sonar-github': true }, files.join(', '));
    }
  }
});

test('the small SonarQube analysis never runs next to backend, nor without a change in .github/ (#638)', () => {
  for (const files of [['.github/workflows/ci.yml'], ['.github/workflows/agent.yml', 'pom.xml'], ['frontend/src/App.tsx']]) {
    assert.deepEqual(analyses(files), { backend: true, 'sonar-github': false }, files.join(', '));
  }
  for (const files of [['docs/spec.md'], ['tools/orchestrator/decide.mjs', 'README.md'], ['docs/.github/notes.md']]) {
    assert.deepEqual(analyses(files), { backend: false, 'sonar-github': false }, files.join(', '));
  }
});

test('on main, in a manual run and for an empty list of files only the full SonarQube analysis runs (#638)', () => {
  const full = { backend: true, 'sonar-github': false };
  for (const event of ['push', 'workflow_dispatch']) {
    for (const files of [[], ['.github/workflows/agent.yml']]) assert.deepEqual(analyses(files, event), full, `${event} ${files}`);
  }
  assert.deepEqual(analyses([]), full, 'a pull request with an empty list');
});

test('every change under .github/ starts exactly one of backend and sonar-github (#638)', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const tracked = spawnSync('git', ['ls-files', '.github'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  assert.ok(tracked.includes('.github/workflows/ci.yml') && tracked.length > 30, 'the files of .github/ were listed');
  const examples = ['.github/dependabot.yml', '.github/ISSUE_TEMPLATE/bug.yml', '.github/actions/new/action.yml', '.github/workflows/new.yml', '.github/new-folder/file.txt'];
  for (const file of [...tracked, ...examples]) {
    for (const others of [[], ['docs/spec.md'], ['pom.xml'], ['tools/ci/changes.mjs', 'scripts/smoke.ps1']]) {
      const { backend, 'sonar-github': small } = analyses([file, ...others]);
      assert.notEqual(backend, small, [file, ...others].join(', '));
    }
  }
});

test('changes.mjs prints the choice of sonar-github for the files of a pull request (#638)', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'choice-'));
  const git = (...args) => {
    const { status, stdout, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    return stdout.trim();
  };
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  mkdirSync(join(cwd, '.github'));
  writeFileSync(join(cwd, '.github/dependabot.yml'), 'version: 2\n');
  git('add', '.');
  git('commit', '-q', '-m', 'change');
  const env = { ...process.env, EVENT: 'pull_request', BASE: base, GITHUB_OUTPUT: '' };
  const { stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('./changes.mjs', import.meta.url))], { cwd, env, encoding: 'utf8' });
  assert.match(stdout, /^backend=false$/m, stderr);
  assert.match(stdout, /^sonar-github=true$/m);
});

// #737: git puts names with Cyrillic letters in quotes and lists a moved file by its new name only. Real commits show
// it; the settings of the developer are left out, because core.quotePath=false or diff.renames=false would hide it.
const CYRILLIC = ['thesis/chapters/А-source-code.md', 'thesis/chapters/Б-manual.md', 'thesis/chapters/В-additional.md', 'thesis/data/Б-manual-run.txt'];
const MANUAL = CYRILLIC[1];

test('changed files with Cyrillic names in the thesis run none of the slow jobs (#737)', (t) => {
  const { cwd, edit, remove } = repository(t, CYRILLIC);
  const noSlowJob = (base, what) => {
    const output = stepOutput(cwd, base, process.execPath, fileURLToPath(new URL('./changes.mjs', import.meta.url)));
    for (const job of FILTERED) assert.match(output, new RegExp(`^${job}=false$`, 'm'), what);
  };
  noSlowJob(edit(MANUAL), 'one changed');
  noSlowJob(edit(...CYRILLIC), 'all four changed');
  noSlowJob(remove(MANUAL), 'one deleted');
  noSlowJob(edit(MANUAL), 'one added');
});

// These run `mutation`, for which the script would ask GitHub for earlier results, so only its choice is tested.
test('a server file next to a Cyrillic name and a file moved to docs/ run every job of the server, an unknown Cyrillic name every slow job (#737)', (t) => {
  const properties = 'timetable-app/src/main/resources/application.properties';
  const { cwd, edit, move } = repository(t, [MANUAL, properties]);
  const chosen = (base) => runs(changedFiles(base, cwd));
  assert.deepEqual(chosen(edit(MANUAL, 'timetable-app/src/main/java/A.java')), SERVER_JOBS);
  const base = move(properties, 'docs/moved.txt');
  assert.deepEqual(changedFiles(base, cwd).sort(), ['docs/moved.txt', properties], 'both names of the moved file');
  assert.deepEqual(chosen(base), SERVER_JOBS);
  const unknown = edit('нова-папка/файл.txt');
  assert.deepEqual(changedFiles(unknown, cwd), ['нова-папка/файл.txt']);
  assert.deepEqual(chosen(unknown), FILTERED);
});

test('outside a pull request every job runs', () => {
  assert.deepEqual(ALL, { backend: true, container: true, monitoring: true, e2e: true, 'ui-speed': true, mutation: true });
});

// #578: e2e starts the stack of all modules with tools/e2e/stack.mjs and walks through the client.
test('documents and agent tools leave the browser tests out', () => {
  const paperwork = [
    'docs/spec.md', 'docs/architecture/access.md', 'thesis/chapters/5.3-test-cases.md', 'site/src/index.astro',
    'agents/roles/tester.md', 'tools/orchestrator/decide.mjs', 'README.md', 'CHANGELOG.md',
  ];
  for (const file of paperwork) assert.equal(choose([file]).e2e, false, file);
  assert.equal(choose(paperwork).e2e, false, 'all of them together');
});

test('one file that the browser tests use, or an unknown one, is enough to run them', () => {
  const modules = ['api', 'render', 'requests', 'app', 'export', 'auth'].map((name) => `timetable-${name}/src/main/java/A.java`);
  const inputs = [
    'frontend/e2e/main-path.e2e.ts', 'frontend/src/App.tsx', 'keycloak/realm/timetable-realm.json', 'data/ai-sit.json',
    'tools/e2e/stack.mjs', 'tools/ci/maven-plugins.sh', ...modules, 'pom.xml', 'timetable-app/README.md',
    'compose.yaml', 'compose.override.yaml', 'compose.ci.yaml', '.github/workflows/ci.yml', 'new-folder/file.txt',
  ];
  for (const file of inputs) {
    assert.equal(choose([file]).e2e, true, file);
    assert.equal(choose(['docs/spec.md', file, 'tools/orchestrator/decide.mjs']).e2e, true, `${file} among documents`);
  }
});

test('main, manual runs and an empty list of files run every filtered job, the browser tests included', () => {
  assert.equal(ALL.e2e, true);
  for (const event of ['push', 'workflow_dispatch']) {
    assert.deepEqual(chosenFor(event, []), ALL, event);
    assert.deepEqual(chosenFor(event, ['docs/spec.md']), ALL, `${event} with a document`);
  }
  assert.deepEqual(chosenFor('pull_request', []), ALL, 'an empty list of files');
  assert.equal(chosenFor('pull_request', ['docs/spec.md']).e2e, false, 'a document in a pull request');
});

// #961: ui-speed builds the client from frontend/ and the two contracts and answers every call itself; frontend follows backend.
test('documents and agent tools leave out ui-speed and backend, and with it frontend (#961)', () => {
  const paperwork = [
    'docs/spec.md', 'docs/quality/Q005-ui-speed.md', 'thesis/chapters/5.4-results.md', 'site/src/index.astro', 'agents/roles/tester.md',
    'tools/orchestrator/decide.mjs', '.github/workflows/agent.yml', 'README.md', 'CHANGELOG.md',
  ];
  for (const files of [...paperwork.map((file) => [file]), paperwork]) {
    const { backend, 'ui-speed': uiSpeed } = choose(files);
    assert.deepEqual({ backend, uiSpeed }, { backend: false, uiSpeed: false }, files.join(', '));
  }
});

const SERVER_FILES = [
  ...['api', 'render', 'requests', 'app', 'export', 'auth', 'it'].map((name) => `timetable-${name}/src/main/java/A.java`),
  'timetable-app/pom.xml', 'timetable-app/src/main/resources/application.properties', 'pom.xml', 'mvnw', 'mvnw.cmd',
  '.mvn/wrapper/maven-wrapper.properties', 'keycloak/realm/timetable-realm.json', 'data/ai-sit.json', 'compose.yaml', 'compose.ci.yaml',
  'scripts/smoke.ps1', 'monitoring/prometheus/prometheus.yml', 'deploy/compose.server.yaml', 'tools/e2e/stack.mjs',
];

test('server code, its data and its configuration leave ui-speed out (#961)', () => {
  for (const file of SERVER_FILES) assert.equal(choose([file])['ui-speed'], false, file);
  assert.equal(choose(SERVER_FILES)['ui-speed'], false, 'all of them together');
});

test('one file that the client is built from, or an unknown one, is enough to run ui-speed (#961)', () => {
  const inputs = [
    'frontend/src/App.tsx', 'frontend/e2e/q005-speed.spec.ts', 'frontend/package-lock.json', 'tools/ci/paths.mjs',
    'timetable-api/src/main/openapi/openapi.yaml', 'timetable-auth/src/main/openapi/auth.yaml', '.nvmrc',
    '.github/workflows/ci.yml', 'new-folder/file.txt',
  ];
  for (const file of inputs) {
    for (const files of [[file], ['docs/spec.md', file, 'tools/orchestrator/decide.mjs'], [...SERVER_FILES, file, 'docs/spec.md']]) {
      const { backend, 'ui-speed': uiSpeed } = choose(files);
      assert.deepEqual({ backend, uiSpeed }, { backend: true, uiSpeed: true }, files.join(', '));
    }
  }
});

test('main, manual runs and an empty list of files choose ui-speed and backend, and with it frontend (#961)', () => {
  const both = (event, files) => {
    const { backend, 'ui-speed': uiSpeed } = chosenFor(event, files);
    return backend && uiSpeed;
  };
  for (const event of ['push', 'workflow_dispatch']) {
    for (const files of [[], ['docs/spec.md']]) assert.equal(both(event, files), true, `${event} ${files}`);
  }
  assert.equal(both('pull_request', []), true, 'an empty list of files');
  assert.equal(both('pull_request', ['docs/spec.md']), false, 'a document in a pull request');
});

test('every file of the repository that starts ui-speed starts backend, so no change of the client misses frontend (#961)', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const files = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1e8 }).stdout.split('\0').filter(Boolean);
  const starting = files.filter((file) => choose([file])['ui-speed']);
  assert.ok(files.length > 500 && starting.includes('frontend/package.json'), 'the files of the repository were listed');
  assert.deepEqual(starting.filter((file) => !choose([file]).backend), []);
});

const ok = { result: 'success' };
const changes = (outputs) => ({ result: 'success', outputs });

test('the gate accepts jobs that succeeded or were left out on purpose', () => {
  assert.deepEqual(gate({ changes: changes({ backend: 'true', mutation: 'true' }), backend: ok, mutation: ok }), []);
  assert.deepEqual(gate({ changes: changes({ backend: 'false', mutation: 'false' }), backend: { result: 'skipped' }, mutation: { result: 'skipped' }, docs: ok }), []);
});

test('the gate rejects failed, cancelled and unexplained skipped jobs', () => {
  const c = changes({ backend: 'false', mutation: 'true' });
  assert.equal(gate({ changes: c, backend: { result: 'failure' } }).length, 1);
  assert.equal(gate({ changes: c, backend: { result: 'cancelled' } }).length, 1);
  assert.equal(gate({ changes: c, mutation: { result: 'skipped' } }).length, 1, 'mutation was needed');
  assert.equal(gate({ changes: c, docs: { result: 'skipped' } }).length, 1, 'docs is never left out');
});

test('the monitoring checks are chosen exactly when container is, for every kind of file (#432)', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const files = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1e8 }).stdout.split('\n').filter(Boolean);
  assert.ok(files.length > 500, 'the files of the repository were listed');
  for (const file of [...files, 'something-new.yaml']) assert.equal(choose([file]).monitoring, choose([file]).container, file);
});

test('a failed monitoring job fails the gate, and one left out by changes passes it (#432)', () => {
  const chosen = (monitoring) => changes({ backend: 'true', container: monitoring, monitoring });
  assert.deepEqual(gate({ changes: chosen('true'), container: ok, monitoring: { result: 'failure' } }), ['monitoring: failure']);
  assert.deepEqual(gate({ changes: chosen('true'), container: ok, monitoring: ok }), []);
  assert.deepEqual(gate({ changes: chosen('false'), container: { result: 'skipped' }, monitoring: { result: 'skipped' } }), []);
  assert.equal(gate({ changes: chosen('true'), container: ok, monitoring: { result: 'skipped' } }).length, 1, 'it was needed');
});

test('the gate accepts a skipped sonar-github only when it was left out, and reports every other end (#638)', () => {
  const end = (chosen, result) => gate({ changes: changes({ backend: 'true', 'sonar-github': chosen }), backend: ok, 'sonar-github': { result } });
  assert.deepEqual(end('false', 'skipped'), []);
  assert.deepEqual(end('true', 'success'), []);
  assert.deepEqual(end('true', 'failure'), ['sonar-github: failure']);
  assert.deepEqual(end('true', 'cancelled'), ['sonar-github: cancelled']);
  assert.deepEqual(end('true', 'skipped'), ['sonar-github: skipped without being left out on purpose']);
});

test('the gate accepts skipped browser tests only when changes succeeded and left them out (#578)', () => {
  const skipped = { result: 'skipped' };
  assert.deepEqual(gate({ changes: changes({ e2e: 'false' }), e2e: skipped }), []);
  assert.equal(gate({ changes: changes({ e2e: 'true' }), e2e: skipped }).length, 1, 'they were needed');
  assert.equal(gate({ changes: changes({}), e2e: skipped }).length, 1, 'changes said nothing about them');
  assert.ok(gate({ changes: { result: 'failure', outputs: { e2e: 'false' } }, e2e: skipped }).includes('e2e: skipped without being left out on purpose'));
  assert.ok(gate({ e2e: skipped }).includes('e2e: skipped without being left out on purpose'), 'without the changes job');
  for (const result of ['failure', 'cancelled']) {
    for (const e2e of ['true', 'false']) assert.deepEqual(gate({ changes: changes({ e2e }), e2e: { result } }), [`e2e: ${result}`]);
  }
});

test('the gate accepts a skipped frontend or ui-speed only when changes succeeded and left it out (#961)', () => {
  const skipped = { result: 'skipped' };
  for (const job of ['frontend', 'ui-speed']) {
    const unexplained = `${job}: skipped without being left out on purpose`;
    assert.deepEqual(gate({ changes: changes({ [job]: 'false' }), [job]: skipped }), []);
    assert.deepEqual(gate({ changes: changes({ [job]: 'true' }), [job]: ok }), []);
    assert.deepEqual(gate({ changes: changes({ [job]: 'true' }), [job]: skipped }), [unexplained]);
    assert.deepEqual(gate({ changes: changes({}), [job]: skipped }), [unexplained], 'changes said nothing about it');
    assert.ok(gate({ changes: { result: 'failure', outputs: { [job]: 'false' } }, [job]: skipped }).includes(unexplained));
    for (const result of ['failure', 'cancelled']) {
      for (const chosen of ['true', 'false']) assert.deepEqual(gate({ changes: changes({ [job]: chosen }), [job]: { result } }), [`${job}: ${result}`]);
    }
  }
});

test('the gate accepts container, monitoring, browser tests and design scan left out because they have passed, and no other skip (#625, #960)', async () => {
  const skipped = { result: 'skipped' };
  const JOBS = ['container', 'monitoring', 'e2e', 'design'];
  const outputs = async (hasPassed) => {
    const { chosen } = await leaveOut('push', { ...ALL, design: true }, { printOf: () => 'print', hasPassed });
    return Object.fromEntries(Object.entries(chosen).map(([job, run]) => [job, String(run)]));
  };
  const needs = Object.fromEntries(JOBS.map((job) => [job, skipped]));
  assert.deepEqual(gate({ changes: changes(await outputs(async () => true)), backend: ok, ...needs }), []);
  assert.deepEqual(gate({ changes: changes(await outputs(async () => false)), backend: ok, ...needs }),
    JOBS.map((job) => `${job}: skipped without being left out on purpose`));
});

test('what the smoke checks of the monitoring profile read runs container and monitoring', () => {
  for (const file of ['tools/monitoring/dashboards.mjs', 'tools/monitoring/alert-status.mjs', 'docs/architecture/08-concepts.md']) {
    assert.deepEqual(runs([file]), ['container', 'monitoring'], file);
  }
});

test('the gate rejects everything when the choice of jobs failed', () => {
  const problems = gate({ changes: { result: 'failure', outputs: {} }, backend: { result: 'skipped' } });
  assert.equal(problems.length, 2);
  assert.equal(gate({ backend: ok }).length, 1, 'without the changes job');
});

const xml = (detected, missed) =>
  `<mutations partial="true">\n${"<mutation detected='true' status='KILLED'><x/></mutation>\n".repeat(detected)}${"<mutation detected='false' status='SURVIVED'></mutation>\n".repeat(missed)}</mutations>`;

test('the mutation score counts detected mutations the way PIT does', () => {
  assert.deepEqual(count(xml(3, 1)), { total: 4, detected: 3 });
  assert.equal(percentage({ total: 0, detected: 0 }), 100);
  assert.equal(percentage({ total: 1348, detected: 1089 }), 81);
  assert.equal(percentage({ total: 200, detected: 159 }), 80, '79.5 rounds up like Math.round in PIT');
});

test('the threshold applies to the sum of the shards, not to each of them', () => {
  const reports = [{ name: 'planning', xml: xml(70, 30) }, { name: 'exams', xml: xml(90, 10) }];
  assert.deepEqual(judge(reports, ['planning', 'exams'], 80).problems, []);
  assert.deepEqual(judge(reports, ['planning', 'exams'], 81).problems, ['mutation score 80% is below 81%']);
});

test('a missing shard fails the mutation gate', () => {
  const problems = judge([{ name: 'planning', xml: xml(9, 1) }], ['planning', 'exams'], 80).problems;
  assert.deepEqual(problems, ['no report from the shard exams']);
});

test('the threshold is read from timetable-app/pom.xml and stays at 80', () => {
  assert.equal(threshold(readFileSync(new URL('../../timetable-app/pom.xml', import.meta.url), 'utf8')), 80);
  assert.throws(() => threshold('<project/>'));
});

// #170: a PR restored a Maven cache without the spotless and PIT plugins, and Central answered HTTP 429 for longer
// than Maven's own retries wait. tools/ci/maven-plugins.sh fetches the plugins first and waits longer between tries.
const script = fileURLToPath(new URL('./maven-plugins.sh', import.meta.url));

test('the plugin download tries again after a failure and asks Central again', () => {
  const run = plugins(2);
  assert.equal(run.status, 0);
  assert.equal(run.tries, 3);
  assert.match(run.args, /(^| )-U( |$)/);
  assert.match(run.args, /-Pmutation .*org\.apache\.maven\.plugins:maven-dependency-plugin:\d[\d.]*:resolve-plugins .*spotless:check/);
});

test('the plugin download fetches the JUnit 5 provider of PIT in the version of the root pom', () => {
  const pom = readFileSync(fileURLToPath(new URL('../../pom.xml', import.meta.url)), 'utf8');
  const version = pom.match(/<pitest-junit5\.version>([^<]+)<\/pitest-junit5\.version>/)[1];
  const run = plugins(0);
  assert.equal(run.status, 0);
  assert.match(run.args, new RegExp(`maven-dependency-plugin:\\d[\\d.]*:get -Dartifact=org\\.pitest:pitest-junit5-plugin:${version.replaceAll('.', '\\.')}( |$)`));
});

// #602: Surefire picks its provider only while it runs tests; run 52306556715 passed the pre-fetch and met 429 for it.
const provider429 = `Could not transfer artifact ${PROVIDER}:pom:3.7.0 from/to central (https://repo.maven.apache.org/maven2): status code: 429, reason phrase: Too Many Requests (429)`;

test('the download fetches the JUnit provider of Surefire in the version of the root pom', () => {
  const pom = readFileSync(new URL('../../pom.xml', import.meta.url), 'utf8');
  const version = pom.match(/<surefire-plugin\.version>([^<]+)<\/surefire-plugin\.version>/)[1];
  const run = plugins(0);
  assert.equal(run.status, 0);
  const args = run.calls.flatMap((call) => call.split(' '));
  assert.ok(args.includes(`-Dartifact=${PROVIDER}:${version}`), run.calls.join('\n'));
});

test('no Maven call of the download carries two -Dartifact options, of which the last would win for every get', () => {
  const run = plugins(0);
  const artifacts = run.calls.map((call) => call.split(' ').filter((arg) => arg.startsWith('-Dartifact=')));
  for (const [i, options] of artifacts.entries()) assert.ok(options.length <= 1, run.calls[i]);
  const names = artifacts.flat().map((option) => option.replace('-Dartifact=', '').replace(/:[^:]+$/, ''));
  assert.deepEqual(names.sort(), [PROVIDER, 'org.pitest:pitest-junit5-plugin']);
});

test('a 429 for the provider of Surefire alone is tried again after a wait, and fails after four tries', () => {
  const passing = plugins(1, provider429, { at: 'provider' });
  assert.equal(passing.status, 0);
  assert.equal(passing.tries, 2);
  assert.match(passing.err, /surefire-junit-platform[\s\S]*Try 1 failed; waiting 0\.1 s before the next/);
  assert.match(passing.args, /pitest-junit5-plugin/, 'the plugins follow once the provider is there');
  const failing = plugins(9, provider429, { at: 'provider' });
  assert.equal(failing.status, 1);
  assert.equal(failing.tries, 4);
});

test('a download of the provider that hangs is ended by the budget', () => {
  const run = plugins(0, provider429, { at: 'provider', sleep: 10, env: { MAVEN_BUDGET: '2' } });
  assert.equal(run.status, 1);
  assert.equal(run.tries, 1);
  assert.ok(run.seconds < 4, `took ${run.seconds} s`);
  assert.match(run.err, /could not be resolved within 2 s \(1 tries\)/);
});

test('unformatted code does not keep the provider of Surefire from being fetched', () => {
  const run = plugins(9, 'The following files had format violations');
  assert.equal(run.status, 0);
  assert.equal(run.tries, 1);
  assert.equal(run.calls.filter((call) => call.includes(PROVIDER)).length, 1);
});

// #418: the Quarkus build resolves *-deployment artifacts while it runs; a cache without them cost PR #357 two runs.
test('the download fetches the deployment dependencies of the Quarkus modules in the version of the root pom', () => {
  const pom = readFileSync(new URL('../../pom.xml', import.meta.url), 'utf8');
  const version = pom.match(/<quarkus\.platform\.version>([^<]+)<\/quarkus\.platform\.version>/)[1];
  const run = plugins(0);
  assert.equal(run.status, 0);
  const args = run.args.trim().split(' ');
  assert.ok(args.includes(`io.quarkus.platform:quarkus-maven-plugin:${version}:go-offline`), run.args);
  const modules = args[args.indexOf('-pl') + 1].split(',');
  for (const module of ['timetable-app', 'timetable-export', 'timetable-auth']) assert.ok(modules.includes(module), `${module} is fetched`);
});

test('the download fetches every annotation processor of the root pom, which only the compiler resolves, and the scanner', () => {
  const pom = readFileSync(new URL('../../pom.xml', import.meta.url), 'utf8');
  const paths = pom.match(/<annotationProcessorPaths>([\s\S]*?)<\/annotationProcessorPaths>/)[1];
  const processors = [...paths.matchAll(/<groupId>(.+?)<\/groupId>\s*<artifactId>(.+?)<\/artifactId>\s*<version>(.+?)<\/version>/g)].map((m) => m.slice(1).join(':'));
  assert.ok(processors.length > 0, 'processors were found');
  const called = [...plugins(0).args.matchAll(/maven-dependency-plugin:\d[\d.]*:get@(\S+)/g)].map((m) => m[1]);
  const fetched = called.map((id) => pom.match(new RegExp(`<id>${id}</id>\\s*<configuration>\\s*<artifact>(.+?)</artifact>`))?.[1]);
  const scanner = `${SCANNER}:\${sonar-maven-plugin.version}`;
  assert.deepEqual(fetched.sort(), [...processors, scanner].sort());
});

test('the download fetches the SonarQube scanner in the version of the root pom (#973)', () => {
  const pom = rootPom();
  const version = pom.match(/<sonar-maven-plugin\.version>([^<]+)<\/sonar-maven-plugin\.version>/)?.[1];
  assert.match(version ?? 'no property', /^\d[\d.]*$/);
  const id = pom.match(/<id>([^<]+)<\/id>\s*<configuration>\s*<artifact>org\.sonarsource\.scanner\.maven:sonar-maven-plugin:\$\{sonar-maven-plugin\.version\}<\/artifact>/)?.[1];
  assert.ok(id, 'an execution of the root pom names the scanner with the property');
  const run = plugins(0);
  assert.equal(run.status, 0);
  assert.match(run.args, new RegExp(`maven-dependency-plugin:\\d[\\d.]*:get@${id}( |$)`));
  // Unformatted code ends the Maven call at spotless:check, so the scanner has to come before it.
  assert.ok(run.args.indexOf(`:get@${id}`) < run.args.indexOf('spotless:check'), run.args);
  assert.ok(fetchedByName().has(`${SCANNER}:${version}`));
});

test('a 429 for the SonarQube scanner is tried again after a wait, and fails after four tries (#973)', () => {
  const error = `Could not transfer artifact ${SCANNER}:pom:5.9.0.7382 from/to central (https://repo.maven.apache.org/maven2): status code: 429, reason phrase: Too Many Requests (429)`;
  const passing = plugins(1, error);
  assert.equal(passing.status, 0);
  assert.equal(passing.tries, 2);
  assert.match(passing.err, /sonar-maven-plugin:pom:5\.9\.0\.7382[\s\S]*Try 1 failed; waiting 0\.1 s before the next/);
  const failing = plugins(9, error);
  assert.equal(failing.status, 1);
  assert.equal(failing.tries, 4);
});

test('a 429 for the plugin of the black-box tests is tried again after a wait, and fails after four tries (#987)', () => {
  const error = 'Could not transfer artifact org.apache.maven.plugins:maven-failsafe-plugin:pom:3.7.0 from/to central (https://repo.maven.apache.org/maven2): status code: 429, reason phrase: Too Many Requests (429)';
  const passing = plugins(1, error);
  assert.equal(passing.status, 0);
  assert.equal(passing.tries, 2);
  assert.match(passing.args, / -pl \S*\btimetable-it\b/, 'the module that uses the plugin is fetched for');
  assert.match(passing.err, /maven-failsafe-plugin:pom:3\.7\.0[\s\S]*Try 1 failed; waiting 0\.1 s before the next/);
  const failing = plugins(9, error);
  assert.equal(failing.status, 1);
  assert.equal(failing.tries, 4);
});

test('a 429 for a deployment artifact is tried again after a wait, and fails after four tries', () => {
  const error = 'Could not transfer artifact io.quarkus:quarkus-rest-client-jackson-deployment:pom:3.40.2.1 from/to central (https://repo.maven.apache.org/maven2): status code: 429, reason phrase: Too Many Requests (429)';
  const passing = plugins(1, error);
  assert.equal(passing.status, 0);
  assert.equal(passing.tries, 2);
  assert.match(passing.err, /quarkus-rest-client-jackson-deployment[\s\S]*Try 1 failed; waiting 0\.1 s before the next/);
  const failing = plugins(9, error);
  assert.equal(failing.status, 1);
  assert.equal(failing.tries, 4);
});

test('a plugin prefix that could not be looked up counts as a download failure', () => {
  const run = plugins(2, "No plugin found for prefix 'dependency' in the current project and in the plugin groups");
  assert.equal(run.status, 0);
  assert.equal(run.tries, 3);
});

test('the plugin download fails after four failed tries', () => {
  const run = plugins(9);
  assert.equal(run.status, 1);
  assert.equal(run.tries, 4);
});

test('a failure that is no download, such as unformatted code, is left to the build without waiting', () => {
  const run = plugins(9, 'The following files had format violations');
  assert.equal(run.status, 0);
  assert.equal(run.tries, 1);
});

// #635: `./mvnw` downloads Maven itself first and writes other words than Maven when that fails. On run 52321560554 the
// script took a 429 there for a failure of the build. The lines are those of the real wrapper.
const ZIP = 'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.10.3/apache-maven-3.10.3-bin.zip';
const http = (status) => `Failed to download ${ZIP}: HTTP ${status}`;
const CHECKSUM = 'Failed to validate Maven distribution SHA-256, your Maven distribution might be compromised.';
const LOST = 'Unexpected end of file from server';
/** What the wrapper prints when its attempts fail with these messages: a warning for each but the last. */
const wrapper = (...messages) => [
  ...messages.slice(0, -1).map((message, i) => `Warning: ${message}, retrying in ${i + 1}s`),
  `Error: ${messages.at(-1)}`, 'Failed to install the Maven distribution'];
const thrice = (message) => wrapper(message, message, message);
const noMaven = (fails, lines, env = {}) => plugins(fails, '', { at: 'provider', lines, env });

for (const [name, message] of [['429', http('429 Too Many Requests')], ['503', http('503 Service Unavailable')], ['a lost connection', LOST]]) {
  test(`${name} for Maven itself is tried again after a wait, and fails with its reason after four tries`, () => {
    const passing = noMaven(2, thrice(message));
    assert.equal(passing.status, 0);
    assert.equal(passing.tries, 3);
    assert.match(passing.out, /resolved on try 3$/m);
    assert.ok(passing.err.includes(`Error: ${message}\nTry 1 failed; waiting 0.1 s before the next`), passing.err);
    const failing = noMaven(9, thrice(message));
    assert.equal(failing.status, 1);
    assert.equal(failing.tries, 4);
    assert.ok(failing.err.includes(message), failing.err);
  });
}

// The last two failed for a passing fault first, so the log also says "retrying in"; what ended the wrapper decides.
for (const [name, lines] of [
  ['404', wrapper(http('404 Not Found'))],
  ['a wrong checksum', wrapper(CHECKSUM)],
  ['404 after a 429', wrapper(http('429 Too Many Requests'), http('404 Not Found'))],
  ['a wrong checksum after a 503', wrapper(http('503 Service Unavailable'), CHECKSUM)],
]) {
  test(`${name} for Maven itself is left to the build without waiting, with its reason`, () => {
    const run = noMaven(9, lines);
    assert.equal(run.status, 0);
    assert.equal(run.tries, 1);
    assert.ok(run.out.includes(`the build will report: ${lines.at(-2)}\n`), run.out);
  });
}

test('a wait for Maven itself that would end after the budget is not started', () => {
  const run = noMaven(9, thrice(http('429 Too Many Requests')), { MAVEN_BUDGET: '3', MAVEN_WAITS: '5 5 5' });
  assert.equal(run.status, 1);
  assert.equal(run.tries, 1);
  assert.doesNotMatch(run.err, /waiting 5 s/);
  assert.match(run.err, /HTTP 429 Too Many Requests[\s\S]*could not be resolved within 3 s \(1 tries\)/);
});

// #292: on run 52058397999 a long 429 period kept the script running until GitHub cancelled the shard at 30 minutes.
test('a try that outlasts the budget is ended, and the script fails with the budget in its message', () => {
  const run = plugins(9, 'HTTP Status: 429', { sleep: 10, env: { MAVEN_BUDGET: '2' } });
  assert.equal(run.status, 1);
  assert.ok(run.seconds < 4, `took ${run.seconds} s`);
  assert.match(run.err, /Maven plugins could not be resolved within 2 s \(1 tries\)/);
});

// PR #280 run 52251120648: the first try started in the same millisecond as the script, so the time left equalled
// the whole budget and the try that the budget ended was taken for an ordinary one. A stopped clock makes it repeatable.
test('a try that starts with the whole budget left and is ended by it still ends the script', () => {
  const bin = mkdtempSync(join(tmpdir(), 'clock-'));
  writeFileSync(join(bin, 'date'), '#!/bin/sh\necho 1000000\n');
  chmodSync(join(bin, 'date'), 0o755);
  const run = plugins(9, 'HTTP Status: 429', { sleep: 10, env: { MAVEN_BUDGET: '1', PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(run.status, 1);
  assert.equal(run.tries, 1);
  assert.match(run.err, /within 1 s \(1 tries\)/);
});

test('a wait that would end after the budget is not started', () => {
  const run = plugins(9, 'HTTP Status: 429', { env: { MAVEN_BUDGET: '3', MAVEN_WAITS: '5 5 5' } });
  assert.equal(run.status, 1);
  assert.equal(run.tries, 1);
  assert.ok(run.seconds < 5, `slept: took ${run.seconds} s`);
  assert.doesNotMatch(run.err, /waiting 5 s/);
  assert.match(run.err, /within 3 s \(1 tries\)/);
});

test('a try that timeout ends counts as a download failure and is tried again while the budget allows', () => {
  // The first try hangs and is ended after MAVEN_TRY s (status 124); the second succeeds.
  const run = plugins(0, 'HTTP Status: 429', { sleep: 10, slow: 1, env: { MAVEN_BUDGET: '8', MAVEN_TRY: '1' } });
  assert.equal(run.status, 0);
  assert.equal(run.tries, 2);
  assert.match(run.err, /Try 1 ended after 1\.000 s by timeout/);
  assert.ok(run.seconds < 5, `took ${run.seconds} s`);
});

// #846: on run 52536117155 one silent download used up the whole budget, without a second try or the name of the file.
const mavenOptions = () => readFileSync(new URL('../../.mvn/maven.config', import.meta.url), 'utf8').split(/\r?\n/).filter(Boolean);
test('Maven gives up on a download after 60 s of silence instead of the 30 minutes of its default', () => {
  assert.deepEqual(mavenOptions().filter((line) => line.includes('requestTimeout')), ['-Daether.transport.http.requestTimeout=60000']);
});

// #913: on run 52597894660 Maven slept through whole tries for an optional file, and `-q` hid the HTTP status.
test('Maven retries 8 times, asks for no prefixes file, sleeps 40 s at most and says why it sleeps', () => {
  const options = mavenOptions();
  for (const [name, value] of [
    ['aether.connector.http.retryHandler.count', '8'],
    ['aether.transport.http.retryHandler.count', '8'],
    ['aether.remoteRepositoryFilter.prefixes.resolvePrefixFiles', 'false'],
    ['aether.transport.http.retryHandler.intervalMax', '40000'],
    ['org.slf4j.simpleLogger.log.org.eclipse.aether.transport.apache.ApacheTransporter', 'warn'],
  ]) assert.deepEqual(options.filter((line) => line.startsWith(`-D${name}=`)), [`-D${name}=${value}`]);
});

test('all sleeps of Maven for one refused file fit into one try', () => {
  const option = (name) => Number(mavenOptions().find((line) => line.startsWith(`-Daether.transport.http.retryHandler.${name}=`))?.split('=')[1]);
  const longest = Number(readFileSync(script, 'utf8').match(/^try_ms=\$\(ms "\$\{MAVEN_TRY:-(\d+)\}"\)$/m)?.[1]);
  const sleeps = (option('count') * option('intervalMax')) / 1000;
  assert.ok(sleeps < longest, `${sleeps} s of sleep do not fit into a try of ${longest} s`);
});

test('by default two full tries and the first wait fit into the budget, and one try outlasts the retries on HTTP 429', () => {
  const text = readFileSync(script, 'utf8');
  const number = (pattern) => Number(text.match(pattern)?.[1]);
  const budget = number(/^budget="\$\{MAVEN_BUDGET:-(\d+)\}"$/m);
  const wait = number(/^waits="\$\{MAVEN_WAITS:-(\d+)[\d ]*\}"$/m);
  const longest = number(/^try_ms=\$\(ms "\$\{MAVEN_TRY:-(\d+)\}"\)$/m);
  assert.ok(longest <= 480, `one try may take ${longest} s`);
  assert.ok(longest > 7 * 60, `${longest} s cuts off a try on HTTP 429, which takes up to seven minutes`);
  assert.ok(2 * longest + wait < budget, `2 x ${longest} + ${wait} s do not fit into ${budget} s`);
});

// The warning of the real Maven with `-q`, from a local server that refuses every file with 429 and `Retry-After: 120`.
const WAITS = '[WARNING] GET request to https://repo.maven.apache.org/maven2/org/apache/maven/plugins/maven-dependency-plugin/maven-metadata.xml failed (attempt 1 of 9) due to status 429. Retrying in 40000 ms (due to Retry-After header with seconds value 120, capped at max value)...';

test('the warning that Maven waits for a rate limit does not make unformatted code a failed download', () => {
  const run = plugins(9, '', { lines: [WAITS, '[ERROR] The following files had format violations'] });
  assert.equal(run.status, 0, run.err);
  assert.equal(run.tries, 1);
  assert.match(run.out, /the build will report: \[ERROR\] The following files had format violations$/m);
});

test('a download that Maven gave up as silent is named and tried again', () => {
  const file = 'io.quarkus.platform:quarkus-bom:pom:3.40.2.1';
  const run = plugins(1, `Non-resolvable import POM: Could not transfer artifact ${file} from/to central (https://repo.maven.apache.org/maven2): Read timed out`);
  assert.equal(run.status, 0);
  assert.equal(run.tries, 2);
  assert.match(run.out, /resolved on try 2$/m);
  assert.ok(run.err.includes(`Could not transfer artifact ${file} `), run.err);
  assert.match(run.err, /Read timed out\nTry 1 failed; waiting 0\.1 s before the next/);
});

// #439 and #411: on runs 52235275783 and 52250229034 the wall clock of the runner went back during try 1, so the
// script believed it had budget left and started a second try. A fake `date` first on PATH steps the wall clock back
// (`step` -1000) or forward (+1000) by one second on every call, and records each call.
const clock = (step) => {
  const dir = mkdtempSync(join(tmpdir(), 'date-'));
  const now = join(dir, 'now');
  writeFileSync(now, '1000000000000');
  writeFileSync(join(dir, 'calls'), '');
  writeFileSync(join(dir, 'date'), `#!/usr/bin/env bash\necho "$*" >> ${dir}/calls\nt=$(cat ${now}); echo $(( t + (${step}) )) > ${now}; echo $t\n`);
  chmodSync(join(dir, 'date'), 0o755);
  return { path: `${dir}:${process.env.PATH}`, calls: () => readFileSync(join(dir, 'calls'), 'utf8') };
};

test('a wall clock that steps back does not give the budget another try, since it is measured on /proc/uptime', () => {
  const back = clock(-1000);
  const run = plugins(9, 'HTTP Status: 429', { sleep: 10, env: { MAVEN_BUDGET: '2', PATH: back.path } });
  assert.equal(run.status, 1);
  assert.equal(run.tries, 1);
  assert.ok(run.seconds < 4, `took ${run.seconds} s`);
  assert.match(run.err, /within 2 s \(1 tries\)/);
  assert.equal(back.calls(), '', 'the budget is not read from the wall clock while /proc/uptime can be read');
});

test('without /proc/uptime the budget is measured with date +%s%3N', () => {
  // Each read of the clock is a second later, so the first try gets 1 s of the 2 s budget and uses it up.
  const ahead = clock(1000);
  const run = plugins(9, 'HTTP Status: 429', { sleep: 10, env: { MAVEN_BUDGET: '2', PATH: ahead.path, MAVEN_UPTIME: '/no/such/uptime' } });
  assert.equal(run.status, 1);
  assert.equal(run.tries, 1);
  assert.ok(run.seconds < 4, `took ${run.seconds} s`);
  assert.match(run.err, /Try 1 ended after 1\.000 s by timeout/);
  assert.match(run.err, /within 2 s \(1 tries\)/);
  assert.match(ahead.calls(), /^(\+%s%3N\n)+$/);
});

// The stopped `date` above no longer reaches the script, which reads /proc/uptime, so this one stops that clock (#411).
test('a try that starts with the whole budget left still ends the script when /proc/uptime stands still', () => {
  const uptime = join(mkdtempSync(join(tmpdir(), 'uptime-')), 'uptime');
  writeFileSync(uptime, '1000.00 2000.00\n');
  const run = plugins(9, 'HTTP Status: 429', { sleep: 10, env: { MAVEN_BUDGET: '1', MAVEN_UPTIME: uptime } });
  assert.equal(run.status, 1);
  assert.equal(run.tries, 1);
  assert.match(run.err, /within 1 s \(1 tries\)/);
});

// #860: on run 52559700724 two tries hung for 480 s each and the log said nothing about what Maven was doing.
// The `mvnw` of these tests runs `body` in the first call of every try. `java` in it is a script that writes `before`,
// answers QUIT with a dump and hangs; the kernel names a process after its script only without `env` in the first line.
const DUMP = ['2026-12-29 12:00:00', 'Full thread dump OpenJDK 64-Bit Server VM (21.0.9+10-LTS mixed mode, sharing):', '"main" #1 prio=5', '\tat org.eclipse.aether.Fake.get(Fake.java:1)', 'JNI global refs: 1, weak refs: 0'];
const stalled = ({ body = '"$dir/java"', before = [], onTerm = '', env = {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'stall-'));
  const repo = join(dir, 'repository');
  mkdirSync(repo);
  writeFileSync(join(repo, 'old.pom.1.tmp'), '');
  utimesSync(join(repo, 'old.pom.1.tmp'), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  writeFileSync(join(dir, 'dump'), `${DUMP.join('\n')}\n`);
  writeFileSync(join(dir, 'before'), before.map((line) => `${line}\n`).join(''));
  writeFileSync(join(dir, 'java'), `#!/bin/bash
trap 'cat "${dir}/dump"' QUIT
${onTerm}
cat "${dir}/before"
while :; do sleep 30 & wait; done
`);
  writeFileSync(join(dir, 'mvnw'), `#!/bin/bash
dir="${dir}"
ps -o pgid= -p $$ >> "$dir/groups"
${body}
`);
  chmodSync(join(dir, 'java'), 0o755);
  chmodSync(join(dir, 'mvnw'), 0o755);
  const started = Date.now();
  const run = spawnSync('bash', [script], { env: { ...process.env, MVNW: join(dir, 'mvnw'), MAVEN_REPO: repo, MAVEN_WAITS: '0.1', ...env }, encoding: 'utf8', timeout: 30000 });
  const seconds = (Date.now() - started) / 1000;
  const groups = readFileSync(join(dir, 'groups'), 'utf8').split('\n').map((line) => line.trim()).filter(Boolean);
  // A zombie has ended; only its parent has not asked for its result yet.
  const left = groups.flatMap((group) => spawnSync('ps', ['-eo', 'pgid=,stat=,args='], { encoding: 'utf8' }).stdout.split('\n')
    .filter((line) => new RegExp(`^\\s*${group}\\s+[^Z]`).test(line)));
  return { status: run.status, out: run.stdout, err: run.stderr, seconds, left };
};
const DIAGNOSTICS = /Last lines that|Maven wrote nothing|nfinished download|hread dump|::group::/;

for (const [name, env, tries] of [['MAVEN_TRY', { MAVEN_TRY: '1' }, 2], ['MAVEN_BUDGET', { MAVEN_BUDGET: '1' }, 1]]) {
  test(`a hanging try that ${name} ended leaves the whole thread dump in a group of the log`, () => {
    const run = stalled({ env });
    assert.equal(run.status, 1);
    const groups = [...run.err.matchAll(/^::group::.*\n([\s\S]*?)\n::endgroup::$/gm)].map((match) => match[1].trim());
    assert.deepEqual(groups, Array(tries).fill(DUMP.join('\n')), run.err);
    assert.deepEqual(run.left, []);
  });
}

test('an ended try shows its last 20 lines, then its unfinished downloads, then the dump', () => {
  const run = stalled({
    before: Array.from({ length: 30 }, (_, i) => `line ${i + 1}.`),
    body: 'touch "$dir/repository/new.pom.2.tmp"; "$dir/java"',
    env: { MAVEN_BUDGET: '1' },
  });
  assert.deepEqual(run.err.match(/^line \d+\.$/gm), Array.from({ length: 20 }, (_, i) => `line ${i + 11}.`));
  assert.match(run.err, /line 30\.\nUnfinished downloads of try 1:\n\S+\/new\.pom\.2\.tmp \(0 bytes, .*\)\n::group::/);
  assert.doesNotMatch(run.err, /old\.pom/);
});

test('a try that was ended while Maven waited for a rate limit shows the status and the length of the wait', () => {
  const run = stalled({ before: [WAITS], env: { MAVEN_BUDGET: '1' } });
  assert.equal(run.status, 1);
  assert.ok(run.err.includes(`Last lines that Maven wrote in try 1:\n${WAITS}\n`), run.err);
});

test('without output, download and Java process the script says so and tries again', () => {
  const run = stalled({ body: '[ -e "$dir/second" ] || { touch "$dir/second"; sleep 20; }', env: { MAVEN_TRY: '1' } });
  assert.equal(run.status, 0, run.err);
  assert.match(run.out, /resolved on try 2$/m);
  assert.match(run.err, /Maven wrote nothing in try 1\nNo unfinished download of try 1 in .*\nNo thread dump: no Java process was running at the end of try 1\n/);
  assert.doesNotMatch(run.err, /::group::/);
});

test('a Java process that does not handle QUIT yet is not ended by the question for its dump', () => {
  const run = stalled({ body: 'printf "#!/bin/bash\\nsleep 20 & wait\\n" > "$dir/java"; "$dir/java"; echo "ended with $?"', env: { MAVEN_BUDGET: '1' } });
  assert.equal(run.status, 1);
  assert.match(run.err, /Try 1 ended after \S+ s by timeout/);
  assert.doesNotMatch(run.err, /ended with/);
});

test('a try that succeeds or fails by itself prints no diagnostics and does not wait for the helper of the dump', () => {
  for (const [body, status] of [['exit 0', 0], ['echo "[ERROR] HTTP Status: 429"; exit 1', 1], ['echo "[ERROR] format violations"; exit 1', 0]]) {
    const run = stalled({ body, env: { MAVEN_WAITS: '0' } });
    assert.equal(run.status, status, run.err);
    assert.doesNotMatch(run.err + run.out, DIAGNOSTICS);
    assert.ok(run.seconds < 2, `took ${run.seconds} s`);
    assert.deepEqual(run.left, []);
  }
});

test('a Java process that ignores the end of its try is killed within the 5 s after the limit', () => {
  const run = stalled({ onTerm: "trap '' TERM", env: { MAVEN_BUDGET: '1' } });
  assert.equal(run.status, 1);
  assert.deepEqual(run.left, []);
  assert.ok(run.seconds < 6.5, `took ${run.seconds} s`);
  assert.match(run.err, /::group::/);
});

test('the default budget is 1200 s', () => {
  assert.match(readFileSync(script, 'utf8'), /^budget="\$\{MAVEN_BUDGET:-1200\}"$/m);
});

// #196: the Sonar step of the backend job waits for the artifacts of the frontend and backend-services jobs.
const waitScript = fileURLToPath(new URL('./wait-artifact.sh', import.meta.url));
const SINCE = '2026-12-28T02:06:57Z';
const ended = (conclusion) => `completed|${conclusion}|${SINCE}`;
/**
 * Runs the wait with a fake gh. It lists the artifacts only from look `from` on, and answers the jobs calls with
 * `answers` (status|conclusion|started_at, as the --jq of the script gives them) one after the other, the last one
 * again and again; `fail` is a failed call. With `uptimes` the script reads a clock of the test instead of
 * /proc/uptime: the first value at its start, then one for each look at the artifacts, the last one again and again.
 */
const waitFor = (artifacts, answers, { from = 3, wait = '0.05', budget, uptimes, args = ['client-coverage', 'frontend'] } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-'));
  const fake = join(dir, 'gh');
  const counter = join(dir, 'count');
  const asked = join(dir, 'asked');
  const clock = join(dir, 'uptime');
  const tick = uptimes ? `sed -n "$(( n < ${uptimes.length - 1} ? n + 1 : ${uptimes.length} ))p" ${join(dir, 'uptimes')} > ${clock}; ` : '';
  writeFileSync(counter, '0');
  writeFileSync(asked, '0');
  writeFileSync(join(dir, 'answers'), [answers].flat().join('\n') + '\n');
  writeFileSync(fake, `#!/usr/bin/env bash
case "$2" in
  */artifacts*) n=$(( $(cat ${counter}) + 1 )); echo $n > ${counter}; ${tick}[ $n -ge ${from} ] && printf '%s\\n' ${artifacts.join(' ')}; exit 0 ;;
  */jobs*) n=$(( $(cat ${asked}) + 1 )); echo $n > ${asked}
    answer=$(head -n $n ${join(dir, 'answers')} | tail -n 1); [ "$answer" = fail ] && exit 1; echo "$answer" ;;
esac
`);
  chmodSync(fake, 0o755);
  const env = { ...process.env, GH: fake, WAIT: wait, GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '1' };
  delete env.BUDGET;
  if (budget) env.BUDGET = budget;
  if (uptimes) {
    writeFileSync(join(dir, 'uptimes'), uptimes.map((uptime) => `${uptime} 1.00\n`).join(''));
    writeFileSync(clock, `${uptimes[0]} 1.00\n`);
    env.WAIT_UPTIME = clock;
  }
  const run = spawnSync('bash', [waitScript, ...args], { env, encoding: 'utf8', timeout: 20000 });
  return { status: run.status, out: run.stdout + run.stderr, looks: Number(readFileSync(counter, 'utf8')) };
};

test('the artifact wait goes on while a job is queued for longer than 5 minutes of looks, and logs it once a minute', () => {
  // 5 minutes are 60 looks with 5 s between them.
  for (const status of ['queued', 'waiting', 'pending', 'requested']) {
    const run = waitFor(['client-coverage'], `${status}||${SINCE}`, { from: 70, wait: '0.01' });
    assert.equal(run.status, 0, run.out);
    assert.equal(run.looks, 70);
    const lines = run.out.split('\n').filter((line) => line.includes(`frontend is still ${status} (waiting for a runner since ${SINCE})`));
    assert.equal(lines.length, 1, run.out);
  }
});

test('the artifact wait follows a job from the queue through its run to its upload', () => {
  const run = waitFor(['client-coverage'], [`queued||${SINCE}`, `queued||${SINCE}`, `in_progress||${SINCE}`, ended('success')], { from: 5 });
  assert.equal(run.status, 0, run.out);
  assert.equal(run.looks, 5);
});

test('the artifact wait that runs out of its budget says whether the job was queued, running or unknown', () => {
  const queued = waitFor(['other'], `queued||${SINCE}`, { budget: '1' });
  assert.equal(queued.status, 1);
  assert.match(queued.out, /^::error::The frontend job is still queued after 0 minutes; no runner was free \(look at the mutation shards of this run\)$/m);
  const running = waitFor(['other'], `in_progress||${SINCE}`, { budget: '1' });
  assert.equal(running.status, 1);
  assert.match(running.out, /^::error::The frontend job is still in_progress after 0 minutes; it has not uploaded the client-coverage artifact$/m);
  assert.doesNotMatch(running.out, /waiting for a runner/);
  const unknown = waitFor(['other'], 'fail', { budget: '1' });
  assert.equal(unknown.status, 1);
  assert.match(unknown.out, /^::error::The frontend job is still of unknown status after 0 minutes; the jobs API gave no usable answer$/m);
});

test('the waits of one call share one budget, so a queue at the first job does not add a second budget', () => {
  const args = ['client-coverage', 'frontend', 'backend-services-build', 'backend-services'];
  const both = waitFor(['client-coverage', 'backend-services-build'], `queued||${SINCE}`, { args });
  assert.equal(both.status, 0, both.out);
  assert.match(both.out, /client-coverage of the frontend job is uploaded\n.*backend-services-build of the backend-services job is uploaded/);
  // The first look ends 0.1 s after the start, in the next whole second: that is not yet the budget of 1 s. The first
  // artifact comes 2.1 s after the start, so the second job gets one look and no new budget. The clock belongs to the
  // test, so a busy machine cannot change the number of looks.
  const uptimes = ['100.95', '101.05', '103.05'];
  const second = waitFor(['client-coverage'], `queued||${SINCE}`, { args, from: 2, budget: '1', uptimes });
  assert.equal(second.status, 1);
  assert.equal(second.looks, 3, second.out);
  assert.match(second.out, /::error::The backend-services job is still queued/);
});

test('the artifact wait goes on while the job runs or the API fails, and ends when the artifact is listed', () => {
  assert.equal(waitFor(['client-coverage'], `in_progress||${SINCE}`).status, 0);
  assert.equal(waitFor(['client-coverage'], '').status, 0);
  assert.equal(waitFor(['client-coverage'], '||').status, 0);
  assert.equal(waitFor(['client-coverage'], 'fail').status, 0);
});

test('the artifact wait fails at once when the job ended without the artifact', () => {
  for (const conclusion of ['failure', 'success', 'cancelled']) {
    const run = waitFor(['other'], ended(conclusion));
    assert.equal(run.status, 1, conclusion);
    assert.match(run.out, new RegExp(`frontend job ended \\(${conclusion}\\) without the client-coverage artifact`));
    assert.equal(run.looks, 2, 'one look, then one last look after the job ended');
  }
});

test('the artifact wait accepts an artifact that is listed just after the job ended', () => {
  const run = waitFor(['client-coverage'], ended('success'), { from: 2 });
  assert.equal(run.status, 0);
  assert.equal(run.looks, 2);
});
