// The cases that read a workflow, most of them ci.yml. They take a second, so the quick check runs them for every
// changed workflow (#969); the slow cases, which try the shell scripts with real waits, are in ci.test.mjs and
// background.test.mjs.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FILTERED } from './changes.mjs';
import { fetchedByName, repository, rootPom, SCANNER, stepOutput } from './ci-helpers.mjs';

const script = fileURLToPath(new URL('./maven-plugins.sh', import.meta.url));
const waitScript = fileURLToPath(new URL('./wait-artifact.sh', import.meta.url));
const trivy = fileURLToPath(new URL('./trivy-libs.sh', import.meta.url));
const workflow = readFileSync(fileURLToPath(new URL('../../.github/workflows/ci.yml', import.meta.url)), 'utf8');
const MANUAL = 'thesis/chapters/Б-manual.md'; // the first letter is Cyrillic (#737)

test('ci.yml connects the design scan: an output of changes, a job that reads it, and ci-ok waits for it (#446)', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(ci, /^ {6}design: \$\{\{ steps\.choose\.outputs\.design \}\}$/m);
  assert.match(ci, /\n {2}design:\n(?: {4}#.*\n)* {4}needs: changes\n {4}if: needs\.changes\.outputs\.design == 'true'\n/);
  assert.match(ci, /\n {2}ci-ok:\n {4}if: always\(\)\n {4}needs: \[[^\]]*\bdesign\b/);
  assert.equal(existsSync(new URL('../../.github/workflows/design.yml', import.meta.url)), false, 'one place for the scan');
  // A called workflow may ask for no more than its caller grants, else the nightly does not start.
  assert.match(readFileSync(new URL('../../.github/workflows/nightly.yml', import.meta.url), 'utf8'), /\n {2}ci:\n {4}permissions:\n(?: {6}.*\n)* {6}pull-requests: write/);
});

test('the thesis job builds for a Cyrillic name and for a file moved out of thesis/, not for another document (#737)', (t) => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const [, block] = ci.match(/- name: Changes in the thesis\n(?: {8}.*\n)*? {8}run: \|\n((?: {10}.*\n)+)/) ?? [];
  assert.ok(block, 'the step "Changes in the thesis" of ci.yml was found');
  const script = block.replace(/^ {10}/gm, '').replaceAll('${{ github.event_name }}', 'pull_request');
  assert.doesNotMatch(script, /\$\{\{/, 'no other expression is left');
  const { cwd, edit, move } = repository(t, [MANUAL, 'thesis/notes.md', 'docs/spec.md']);
  const thesis = (base) => stepOutput(cwd, base, 'bash', '-e', '-c', script);
  assert.equal(thesis(edit(MANUAL)), 'thesis=true\n');
  assert.equal(thesis(move('thesis/notes.md', 'docs/notes.md')), 'thesis=true\n');
  assert.equal(thesis(edit('docs/spec.md')), '');
});

/** The jobs of the client and the choice of the changes job that each follows; its tests run in three parts (#1012), its browser tests in two (#1013). */
const CLIENT_JOBS = { frontend: 'backend', 'client-tests-1': 'backend', 'client-tests-2': 'backend', 'client-tests-3': 'backend', 'ui-speed': 'ui-speed', 'client-pages': 'ui-speed' };

/** What is wrong with the connection of the client jobs in the text of ci.yml. */
function clientJobGaps(yaml) {
  const jobs = yaml.split(/^jobs:\n/m)[1].split(/^ {2}(?=[\w-]+:\n)/m);
  const block = (name) => (jobs.find((job) => job.startsWith(`${name}:\n`)) ?? '').split('\n');
  return Object.entries(CLIENT_JOBS).flatMap(([name, choice]) => [
    ...(block('changes').includes(`      ${name}: \${{ steps.choose.outputs.${choice} }}`) ? [] : [`${name}: output`]),
    ...(block(name).includes('    needs: changes') ? [] : [`${name}: needs`]),
    ...(block(name).includes(`    if: needs.changes.outputs.${name} == 'true'`) ? [] : [`${name}: if`]),
    ...(/^ {4}needs: \[(.*)\]$/m.exec(block('ci-ok').join('\n'))?.[1].split(', ').includes(name) ? [] : [`${name}: ci-ok`]),
  ]);
}

test('ci.yml connects frontend and the client tests to the choice of backend, ui-speed and client-pages to that of ui-speed, and ci-ok waits for all (#961)', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.deepEqual(clientJobGaps(ci), []);
  const broken = (from, to) => {
    assert.ok(ci.includes(from), from);
    return clientJobGaps(ci.replace(from, to));
  };
  assert.deepEqual(broken('frontend: ${{ steps.choose.outputs.backend }}', 'frontend: ${{ steps.choose.outputs.ui-speed }}'), ['frontend: output']);
  for (const name of Object.keys(CLIENT_JOBS)) {
    const condition = `    if: needs.changes.outputs.${name} == 'true'\n`;
    assert.deepEqual(broken(condition, ''), [`${name}: if`]);
    assert.deepEqual(broken(condition, "    if: needs.changes.outputs.e2e == 'true'\n"), [`${name}: if`]);
    assert.deepEqual(broken(`    needs: changes\n${condition}`, condition), [`${name}: needs`]);
    assert.deepEqual(broken(` ${name}, `, ' '), [`${name}: ci-ok`]);
  }
});

test('ci-ok waits for the monitoring job (#432)', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(ci, /\n {2}ci-ok:\n {4}if: always\(\)\n {4}needs: \[[^\]]*\bmonitoring\b/, 'ci-ok waits for it');
});

/** The plugins that a workflow calls as group:artifact:version:goal. */
const calledPlugins = (yaml) => [...yaml.matchAll(/(?<=\s)([\w-]+(?:\.[\w-]+)+:[\w.-]+:\d[\w.-]*):[a-z][\w@-]*(?=\s)/g)].map((m) => m[1]);
/** Those of them that the script does not fetch in that version. */
function notFetched(yaml) {
  const fetched = fetchedByName();
  return calledPlugins(yaml).filter((plugin) => !fetched.has(plugin));
}

test('every plugin that ci.yml calls by full coordinates is fetched in the same version (#973)', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.equal(calledPlugins(ci).filter((plugin) => plugin.startsWith(`${SCANNER}:`)).length, 2, 'backend and sonar-github were found');
  assert.deepEqual(notFetched(ci), []);
  const other = ci.replace(/sonar-maven-plugin:\d[\d.]*:sonar/, 'sonar-maven-plugin:5.8.0.1:sonar');
  assert.notEqual(other, ci);
  assert.deepEqual(notFetched(other), [`${SCANNER}:5.8.0.1`]);
  assert.deepEqual(notFetched(`${ci}\n        run: ./mvnw -B org.example:some-maven-plugin:1.0:run\n`), ['org.example:some-maven-plugin:1.0']);
});

test('every CI job that runs the plugin download has a time limit of its budget plus 10 minutes for the build', () => {
  const budget = Number(readFileSync(script, 'utf8').match(/^budget="\$\{MAVEN_BUDGET:-(\d+)\}"$/m)[1]);
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const jobs = ci.split(/^ {2}(?=[\w-]+:\n)/m).filter((job) => job.includes('tools/ci/maven-plugins.sh'));
  const names = jobs.map((job) => job.split(':')[0]);
  for (const name of ['backend', 'backend-services', 'container', 'monitoring', 'mutation-shard']) assert.ok(names.includes(name), `${name} was found`);
  for (const job of jobs) {
    const limit = job.match(/^ {4}timeout-minutes: (\d+)$/m);
    assert.ok(limit, `job ${job.split(':')[0]} has no timeout-minutes`);
    assert.ok(Number(limit[1]) >= budget / 60 + 10, `job ${job.split(':')[0]} ends at ${limit[1]} min, before ${budget / 60} + 10`);
  }
});

/** The modules that a text of maven-plugins.sh fetches for. */
const fetchedModules = (text) => text.match(/^modules='([^']+)'$/m)[1].split(',');

/** Where a text of maven-plugins.sh and the first `<modules>` block of a root pom differ; the client is in a later block. */
function moduleGaps(text, pom) {
  const fetched = fetchedModules(text);
  const modules = [...pom.match(/<modules>([\s\S]*?)<\/modules>/)[1].matchAll(/<module>([^<]+)<\/module>/g)].map((m) => m[1]);
  return [
    ...modules.filter((module) => !fetched.includes(module)).map((module) => `${module} is not fetched`),
    ...fetched.filter((module) => !modules.includes(module)).map((module) => `${module} is no backend module`),
  ];
}

test('every CI job with the Maven cache fetches the plugins before its first Maven command', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const jobs = ci.split(/^ {2}(?=[\w-]+:\n)/m).filter((job) => /cache: maven/.test(job));
  assert.ok(jobs.length >= 3, 'backend, container and mutation-shard were found');
  for (const job of jobs) {
    const first = job.indexOf('./mvnw');
    const warm = job.indexOf('tools/ci/maven-plugins.sh');
    assert.ok(warm >= 0 && warm < first, `job ${job.split(':')[0]} builds before it fetches the plugins`);
  }
  // The backend and backend-services jobs together verify the backend (#196), all but the black-box tests, which the
  // container job runs (#987); the script fetches for all of it.
  const verified = new Set(ci.split(/^ {2}(?=[\w-]+:\n)/m).filter((job) => /^backend(-services)?:/.test(job))
    .flatMap((job) => [...job.matchAll(/-T 1C -pl (\S+) verify/g)]).flatMap((m) => m[1].split(',')));
  const fetched = fetchedModules(readFileSync(script, 'utf8'));
  assert.deepEqual([...verified].filter((module) => !fetched.includes(module)), [], 'the script fetches for the modules of the backend jobs');
  assert.deepEqual(fetched.filter((module) => !verified.has(module)), ['timetable-it'], 'only the black-box tests run in another job');
});

// #987: the script left out timetable-it, so the container job asked Maven Central for Failsafe and Testcontainers itself.
test('the plugin pre-fetch names every backend module of the root pom and no other', () => {
  assert.deepEqual(moduleGaps(readFileSync(script, 'utf8'), rootPom()), []);
});

test('a module that only the root pom or only the plugin pre-fetch names is reported', () => {
  const text = readFileSync(script, 'utf8');
  const without = text.replace(/^modules='.*'$/m, (line) => line.replace(',timetable-it', ''));
  assert.notEqual(without, text, 'the copy lacks timetable-it');
  assert.deepEqual(moduleGaps(without, rootPom()), ['timetable-it is not fetched']);
  const more = text.replace(/^modules='/m, "modules='timetable-old,");
  assert.deepEqual(moduleGaps(more, rootPom()), ['timetable-old is no backend module']);
});

/** Every workflow as [file name, text]. */
const workflows = () => {
  const dir = new URL('../../.github/workflows/', import.meta.url);
  return readdirSync(dir).filter((file) => file.endsWith('.yml')).map((file) => [file, readFileSync(new URL(file, dir), 'utf8')]);
};

/**
 * The jobs of a workflow that save a Maven cache (`cache: maven` without `cache-read-only: true`) and do not run
 * maven-plugins.sh before their first `./mvnw`. Only the commands of the steps count: the script is also named in
 * `cache-dependency-path` and in comments, which run nothing.
 */
function savesWithoutFetch(yaml) {
  const body = yaml.replace(/(^|\s)#.*/gm, '$1').split(/^jobs:\s*\n/m)[1] ?? '';
  return body.split(/^ {2}(?=[\w-]+:\s*\n)/m).filter((job) => {
    const steps = job.split(/^ {6}(?=- )/m).slice(1);
    const saves = steps.some((step) => /\bcache: *['"]?maven\b/.test(step) && !/\bcache-read-only: *true\b/.test(step));
    const commands = steps.map((step) => step.match(/^(?:- | {8})run:(.*(?:\n(?: {9,}.*|[ \t]*$))*)/m)?.[1] ?? '').join('\n');
    const fetch = commands.indexOf('tools/ci/maven-plugins.sh');
    const build = commands.indexOf('./mvnw');
    return saves && (fetch < 0 || (build >= 0 && build < fetch));
  }).map((job) => job.split(':')[0]);
}

// #978: the nightly saved an entry on main that had not gone through the script, and the test above reads only ci.yml.
test('every job of every workflow that saves a Maven cache fetches the plugins before its first Maven command', () => {
  assert.deepEqual(workflows().flatMap(([file, yaml]) => savesWithoutFetch(yaml).map((job) => `${file} job ${job}`)), []);
});

test('a job that saves a Maven cache without fetching the plugins first is reported, one that only restores is not', () => {
  const fetch = '      - name: Plugins\n        run: tools/ci/maven-plugins.sh\n';
  const build = '      - name: Build\n        run: |\n          ./mvnw verify\n';
  const job = (steps, readOnly = '') => `on: push\njobs:\n  first:\n    steps:\n      - run: ./mvnw verify\n  build:\n    steps:\n      - uses: actions/setup-java@x\n        with:\n          cache: maven\n${readOnly}          cache-dependency-path: |\n            **/pom.xml\n            tools/ci/maven-plugins.sh\n${steps}`;
  assert.deepEqual(savesWithoutFetch(job(build)), ['build'], 'without the script, which the key names');
  assert.deepEqual(savesWithoutFetch(job(`      # tools/ci/maven-plugins.sh\n${build}`)), ['build'], 'a comment runs nothing');
  assert.deepEqual(savesWithoutFetch(job(build + fetch)), ['build'], 'the script after ./mvnw');
  assert.deepEqual(savesWithoutFetch(job(fetch + build)), [], 'the script first');
  assert.deepEqual(savesWithoutFetch(job(build, '          cache-read-only: true\n')), [], 'restores only');
  assert.deepEqual(savesWithoutFetch(job(build, '          cache-read-only: false\n')), ['build'], 'false saves');
  assert.deepEqual(savesWithoutFetch(job(build, '          # cache-read-only: true\n')), ['build'], 'a comment sets nothing');
  const flow = (extra) => `jobs:\n  mutation:\n    steps:\n      - uses: actions/setup-java@x\n        with: { distribution: temurin, cache: maven${extra} }\n      - run: ./mvnw verify\n`;
  assert.deepEqual(savesWithoutFetch(flow('')), ['mutation']);
  assert.deepEqual(savesWithoutFetch(flow(', cache-read-only: true')), []);
});

// #304: setup-java keys the cache on the hash of the pom files only and never replaces an entry with that key, so
// main kept a cache saved before maven-plugins.sh existed and every PR job fetched maven-dependency-plugin again.
const keyFiles = ['**/pom.xml', 'tools/ci/maven-plugins.sh'];
/** The jobs of a workflow with `cache: maven` whose `cache-dependency-path` misses one of `keyFiles`, with what is missing. */
function cacheKeyGaps(yaml) {
  const body = yaml.split(/^jobs:\n/m)[1] ?? '';
  return body.split(/^ {2}(?=[\w-]+:\n)/m).filter((job) => /cache: maven/.test(job)).flatMap((job) => {
    const block = job.match(/^( +)cache-dependency-path: \|\n((?:\1 +\S.*\n?)+)/m);
    const listed = block ? block[2].split('\n').map((line) => line.trim()).filter(Boolean) : [];
    const missing = keyFiles.filter((file) => !listed.includes(file));
    return missing.length ? [`${job.split(':')[0]} lacks ${missing.join(', ')}`] : [];
  });
}

test('every CI job with the Maven cache keys it on the pom files and the plugin pre-fetch', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok((ci.match(/cache: maven/g) ?? []).length >= 3, 'backend, container and mutation-shard were found');
  assert.deepEqual(cacheKeyGaps(ci), []);
});

test('every job of every workflow with the Maven cache keys it on the pom files and the plugin pre-fetch', () => {
  assert.deepEqual(workflows().flatMap(([file, yaml]) => cacheKeyGaps(yaml).map((gap) => `${file} job ${gap}`)), []);
});

test('a Maven cache keyed on the pom files only, or on none, is reported with the name of its job', () => {
  const step = (extra) => `jobs:\n  backend:\n    steps:\n      - uses: actions/setup-java@x\n        with:\n          cache: maven\n${extra}      - run: ./mvnw verify\n`;
  assert.deepEqual(cacheKeyGaps(step('          cache-dependency-path: |\n            **/pom.xml\n')), ['backend lacks tools/ci/maven-plugins.sh']);
  assert.deepEqual(cacheKeyGaps(step('')), ['backend lacks **/pom.xml, tools/ci/maven-plugins.sh']);
  assert.deepEqual(cacheKeyGaps('jobs:\n  container:\n    steps:\n      - uses: actions/setup-java@x\n        with: { distribution: temurin, cache: maven }\n'), ['container lacks **/pom.xml, tools/ci/maven-plugins.sh']);
  assert.deepEqual(cacheKeyGaps(step('          cache-dependency-path: |\n            **/pom.xml\n            tools/ci/maven-plugins.sh\n')), []);
});

test('every job that the changes job may leave out has an output of that job of the same name, which the gate reads', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const outputs = ci.match(/\n  changes:\n[\s\S]*?\n {4}outputs:\n([\s\S]*?)\n {4}steps:/)[1];
  const named = new Set([...outputs.matchAll(/^ {6}([\w-]+):/gm)].map((m) => m[1]));
  const filtered = [...ci.matchAll(/^ {2}([\w-]+):\n(?: {4}.*\n)*? {4}if: needs\.changes\.outputs\.([\w-]+) == 'true'/gm)];
  assert.ok(filtered.length >= 4, 'backend, backend-services, container and mutation-shard were found');
  for (const [, job, output] of filtered) {
    assert.ok(named.has(output), `${job} reads the output ${output}, which the changes job does not set`);
    if (job !== 'mutation-shard') assert.equal(output, job, `${job} is left out by the output of another job`);
  }
  assert.match(outputs, /backend-services: \$\{\{ steps\.choose\.outputs\.backend \}\}/, 'backend-services runs exactly when backend runs');
  assert.match(outputs, /^ {6}frontend: \$\{\{ steps\.choose\.outputs\.backend \}\}$/m, 'frontend runs exactly when backend runs (#961)');
});

/** The names of FILTERED that a workflow does not connect: no output of `changes`, or no job that waits for it and reads it. */
function unconnected(yaml) {
  const jobs = yaml.split(/^jobs:\n/m)[1].split(/^ {2}(?=[\w-]+:\n)/m);
  const outputs = jobs.find((job) => job.startsWith('changes:'))?.match(/^ {4}outputs:\n((?: {6}.*\n)+)/m)?.[1] ?? '';
  return FILTERED.flatMap((name) => {
    const output = outputs.split('\n').includes(`      ${name}: \${{ steps.choose.outputs.${name} }}`);
    const job = jobs.some((text) => {
      const lines = text.split('\n');
      return lines.includes('    needs: changes') && lines.includes(`    if: needs.changes.outputs.${name} == 'true'`);
    });
    return [...(output ? [] : [`${name} has no output`]), ...(job ? [] : [`${name} has no job`])];
  });
}

test('every filtered job is connected in ci.yml: an output of changes, and a job that waits for it and reads it (#578)', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.deepEqual(unconnected(ci), []);
  for (const name of FILTERED) {
    const output = `      ${name}: \${{ steps.choose.outputs.${name} }}\n`;
    const condition = `    needs: changes\n    if: needs.changes.outputs.${name} == 'true'\n`;
    assert.deepEqual(unconnected(ci.replace(output, '')), [`${name} has no output`]);
    assert.deepEqual(unconnected(ci.replace(condition, '    needs: changes\n')), [`${name} has no job`]);
    assert.deepEqual(unconnected(ci.replace(condition, condition.split('\n')[1] + '\n')), [`${name} has no job`]);
  }
});

// #388: the wait covers the queue time of the other jobs (backend-services waited 18 min for a runner in 52197712206).
// A step limit below the budget of the script would cancel the wait without a reason, as the old 5 minutes did.
test('the step that waits for artifacts of other jobs outlasts the budget of the wait, and the job has room for it', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const byDefault = Number(readFileSync(waitScript, 'utf8').match(/^budget="\$\{BUDGET:-(\d+)\}"$/m)[1]);
  const jobs = ci.split(/^ {2}(?=[\w-]+:\n)/m).filter((job) => job.includes('tools/ci/wait-artifact.sh'));
  assert.deepEqual(jobs.map((job) => job.split(':')[0]), ['backend']);
  const steps = jobs[0].split(/^ {6}(?=- )/m).filter((step) => step.includes('tools/ci/wait-artifact.sh'));
  assert.equal(steps.length, 1, 'the wait step was found');
  const calls = steps[0].match(/tools\/ci\/wait-artifact\.sh/g).length;
  const budget = Number(steps[0].match(/^ +BUDGET: '?(\d+)'?$/m)?.[1] ?? byDefault);
  const step = Number(steps[0].match(/^ {8}timeout-minutes: (\d+)$/m)?.[1]);
  const job = Number(jobs[0].match(/^ {4}timeout-minutes: (\d+)$/m)?.[1]);
  assert.ok(step > (calls * budget) / 60, `the step ends at ${step} min, before ${calls} waits of ${budget / 60} min`);
  assert.ok(job >= 30 + step, `the job ends at ${job} min, before 30 for the build plus ${step} for the wait`);
});

test('the container job keeps every check of the trivy-action steps and waits for every background step', () => {
  const job = workflow.slice(workflow.indexOf('\n  container:'), workflow.indexOf('\n  monitoring:'));
  const script = readFileSync(trivy, 'utf8');
  for (const option of ['rootfs', '--scanners vuln', '--severity HIGH,CRITICAL', '--ignore-unfixed', '--exit-code 1']) {
    assert.ok(script.includes(option), option);
  }
  assert.match(job, /trivy-libs\.sh timetable-app\/target\/quarkus-app\/lib timetable-auth\/target\/quarkus-app\/lib/);
  const started = [...job.matchAll(/background\.sh start (\S+)/g)].map((m) => m[1]);
  const waited = [...job.matchAll(/background\.sh wait ([^\n]+)/g)].flatMap((m) => m[1].trim().split(/\s+/));
  assert.ok(started.length >= 4, started.join(' '));
  assert.deepEqual([...started].sort(), [...waited].sort());
  assert.match(job, /docker compose up -d --build --wait --wait-timeout 300/);
  assert.match(job, /smoke\.ps1 -Env stack -Persist/);
  assert.match(job, /background\.sh start maven \.\/mvnw -B -ntp -T 1C verify -Dtest=NoUnitTests /);
  assert.match(job, /if: failure\(\)\n\s+run: docker compose logs/);
  assert.match(job, /if: always\(\)\n\s+run: docker compose down -v/);
});

test('the monitoring job runs every check container had of the profile and waits for every background step (#432)', () => {
  const job = workflow.slice(workflow.indexOf('\n  monitoring:'), workflow.indexOf('\n  e2e:'));
  const started = [...job.matchAll(/background\.sh start (\S+)/g)].map((m) => m[1]);
  const waited = [...job.matchAll(/background\.sh wait ([^\n]+)/g)].flatMap((m) => m[1].trim().split(/\s+/));
  assert.ok(started.length >= 4, started.join(' '));
  assert.deepEqual([...started].sort(), [...waited].sort());
  assert.match(job, /TRACING_OFF: 'false'\n\s+run: docker compose --profile monitoring up -d --wait --wait-timeout 180\n/);
  assert.match(job, /TRACING_OFF: 'false'\n\s+run: \.\/scripts\/smoke\.ps1 -Monitoring\n/);
  assert.match(job, /if: failure\(\)\n\s+run: docker compose --profile monitoring logs/);
  assert.match(job, /if: always\(\)\n\s+run: docker compose --profile monitoring down -v/);
  assert.match(job, /cache: maven\n[\s\S]*cache-read-only: true\n/, 'it runs no tests, so it must not save the Maven cache');
});

test('CI asks for the health of a starting container every second, with the checks of compose.yaml unchanged (#432)', () => {
  const override = readFileSync(new URL('../../compose.ci.yaml', import.meta.url), 'utf8').replace(/^#.*$/gm, '');
  // Only how often is asked and how Keycloak compiles: no other test, no longer limit, no other image or setting.
  assert.equal(override.replace(/\n+/g, '\n').trim(), [
    'x-ask-every-second: &ask-every-second',
    '  start_period: 60s',
    '  start_interval: 1s',
    'services:',
    '  db: { healthcheck: *ask-every-second }',
    '  keycloak-db: { healthcheck: *ask-every-second }',
    '  keycloak:',
    '    healthcheck: *ask-every-second',
    "    environment: { JAVA_OPTS_APPEND: '-XX:TieredStopAtLevel=1' }",
    '  server: { healthcheck: *ask-every-second }',
    '  export: { healthcheck: *ask-every-second }',
    '  auth: { healthcheck: *ask-every-second }',
    '  client: { healthcheck: *ask-every-second }',
  ].join('\n'));
  for (const job of ['container', 'monitoring']) {
    const text = workflow.slice(workflow.indexOf(`\n  ${job}:`)).split(/\n    steps:/)[0];
    assert.match(text, /COMPOSE_FILE: compose\.yaml:compose\.override\.yaml:compose\.ci\.yaml\n?/, job);
  }
});
