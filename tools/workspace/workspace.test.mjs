import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changedFiles, citedPaths, componentTests, LEFT_TO_CI, MAX_TESTS, missingOffline, plan as planOf, problems, resultOf, runCheck, SERVER_MODULES, testsFor, toolTestsFor, unableReason, usersOf, workflowGuards } from './check.mjs';
import { firstChange, median } from './first-change.mjs';
import { ensurePortFree, fetchQuarkusArtifacts, installClientPackages, lastLines, readOnlyUser, SetupError, startAndWait } from './setup.mjs';

/** plan() without reading the repository: no other Java sources, no cited files and no guards unless a test gives them. */
const plan = (files, exists, sources = () => [], cited = () => [], guards = () => []) => planOf(files, exists, sources, cited, guards);
const only = (...present) => (file) => present.includes(file);
const names = (checks) => checks.map((c) => c.name);
const MAIN = 'timetable-app/src/main/java/bg/tuvarna/timetable/';
const TEST = 'timetable-app/src/test/java/bg/tuvarna/timetable/';

test('a production class maps to its own test and the architecture test', () => {
  const exists = only(`${TEST}planning/control/RoomCatalogTest.java`);
  assert.deepEqual(testsFor(`${MAIN}planning/control/RoomCatalog.java`, exists), ['RoomCatalogTest']);
  assert.deepEqual(testsFor(`${MAIN}planning/control/Nothing.java`, exists), []);
  assert.deepEqual(testsFor(`${TEST}planning/control/RoomCatalogTest.java`, exists), ['RoomCatalogTest']);
  assert.deepEqual(testsFor(`${TEST}planning/control/LessonMother.java`, exists), []);

  const [backend] = plan([`${MAIN}planning/control/RoomCatalog.java`], exists);
  assert.equal(backend.cmd, './mvnw');
  assert.ok(backend.args.includes('-Dtest=RoomCatalogTest,ArchitectureTest'));
  assert.ok(backend.args.includes('spotless:check'));
  assert.ok(backend.args.includes('-o'));
  assert.deepEqual(backend.args.slice(backend.args.indexOf('-pl'), backend.args.indexOf('-pl') + 2), ['-pl', 'timetable-app']);
});

test('a test-only change runs just that test, without the architecture test', () => {
  const [backend] = plan([`${TEST}exams/ExamThingTest.java`], only());
  assert.ok(backend.args.includes('-Dtest=ExamThingTest'));
});

test('a migration or resource compiles the server without tests', () => {
  const [backend] = plan(['timetable-app/src/main/resources/db/migration/V9__x.sql'], only());
  assert.ok(backend.args.includes('-DskipTests'));
  assert.ok(backend.name.includes('compile'));
});

test('the contract builds both modules and checks the client against it', () => {
  const checks = plan(['timetable-api/src/main/openapi/openapi.yaml'], only());
  assert.deepEqual(names(checks), [
    'backend (format, compile api render app export, AccessRulesTest)', 'client from the contract', 'frontend types', 'frontend tests',
  ]);
  assert.ok(checks[0].args.includes('install'));
  assert.ok(checks[0].args.includes('timetable-api,timetable-render,timetable-app,timetable-export'));
});

test('a changed pom builds every server module online', () => {
  const [backend] = plan(['pom.xml'], only());
  assert.ok(!backend.args.includes('-o'));
  assert.ok(backend.args.includes(SERVER_MODULES.join(',')));
  const [module] = plan(['timetable-auth/pom.xml'], only());
  assert.ok(!module.args.includes('-o'));
  assert.ok(module.args.includes('timetable-auth'));
});

test('a compile or format error in any server module is found: each module is formatted and compiled (#210)', () => {
  const cases = {
    'timetable-api/src/main/openapi/openapi.yaml': 'timetable-api,timetable-render,timetable-app,timetable-export',
    'timetable-render/src/main/java/bg/tuvarna/timetable/render/control/HtmlRenderer.java': 'timetable-render,timetable-app,timetable-export',
    'timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/RoomCatalog.java': 'timetable-app',
    'timetable-export/src/main/java/bg/tuvarna/timetable/export/control/Exporter.java': 'timetable-export',
    'timetable-auth/src/main/java/bg/tuvarna/timetable/session/control/KeycloakSessions.java': 'timetable-auth',
    'timetable-it/src/test/java/bg/tuvarna/timetable/it/SomeIT.java': 'timetable-export,timetable-it',
    'timetable-requests/src/main/java/bg/tuvarna/timetable/requests/entity/RequestNumber.java': 'timetable-requests,timetable-app,timetable-export,timetable-auth',
  };
  for (const [file, modules] of Object.entries(cases)) {
    const [backend] = plan([file], only());
    assert.equal(backend.cmd, './mvnw', file);
    assert.deepEqual(backend.args.slice(backend.args.indexOf('-pl'), backend.args.indexOf('-pl') + 2), ['-pl', modules], file);
    assert.ok(backend.args.indexOf('spotless:check') < backend.args.findIndex((a) => a === 'test' || a === 'install'), file);
  }
  // A module others take from the local repository is installed; a leaf module only tested.
  assert.ok(plan([Object.keys(cases)[1]], only())[0].args.includes('install'));
  assert.ok(plan([Object.keys(cases)[3]], only())[0].args.includes('test'));
  // Each module has its own ArchitectureTest.
  const [auth] = plan([Object.keys(cases)[4]], only('timetable-auth/src/test/java/bg/tuvarna/timetable/session/control/KeycloakSessionsTest.java'));
  assert.ok(auth.args.includes('-Dtest=KeycloakSessionsTest,ArchitectureTest'));
});

test('the tests of the classes that use a changed class run too (#210)', () => {
  const changed = `${MAIN}planning/control/RoomCatalog.java`;
  const sources = [
    { file: changed, text: 'package bg.tuvarna.timetable.planning.control;\nclass RoomCatalog {}' },
    { file: `${MAIN}planning/control/Assigner.java`, text: 'package bg.tuvarna.timetable.planning.control;\nclass Assigner { RoomCatalog rooms; }' },
    { file: `${MAIN}exams/control/ExamRooms.java`, text: 'package bg.tuvarna.timetable.exams.control;\nimport bg.tuvarna.timetable.planning.control.RoomCatalog;\nclass ExamRooms { RoomCatalog r; }' },
    { file: `${MAIN}exams/control/Star.java`, text: 'package x;\nimport bg.tuvarna.timetable.planning.control.*;\nclass Star { RoomCatalog r; }' },
    { file: `${MAIN}exams/control/Other.java`, text: 'package bg.tuvarna.timetable.exams.control;\nimport bg.tuvarna.timetable.other.RoomCatalog;\nclass Other { RoomCatalog r; }' },
    { file: `${MAIN}exams/control/Mention.java`, text: 'package bg.tuvarna.timetable.exams.control;\n// RoomCatalogue\nclass Mention {}' },
    { file: `${TEST}planning/control/RoomFixture.java`, text: 'package bg.tuvarna.timetable.planning.control;\nclass RoomFixture { RoomCatalog r; }' },
    { file: `${TEST}planning/control/SolverTest.java`, text: 'package bg.tuvarna.timetable.planning.control;\nclass SolverTest { RoomCatalog r; }' },
  ];
  assert.deepEqual(usersOf(changed, sources), [
    `${MAIN}planning/control/Assigner.java`, `${MAIN}exams/control/ExamRooms.java`, `${MAIN}exams/control/Star.java`,
    `${TEST}planning/control/RoomFixture.java`, `${TEST}planning/control/SolverTest.java`,
  ]);
  const exists = only(`${TEST}planning/control/RoomCatalogTest.java`, `${TEST}planning/control/AssignerTest.java`, `${TEST}exams/control/ExamRoomsTest.java`);
  const [backend] = plan([changed], exists, () => sources);
  assert.ok(backend.args.includes('-Dtest=RoomCatalogTest,ArchitectureTest,AssignerTest,ExamRoomsTest,SolverTest'), backend.args.join(' '));
});

test('more tests of users than fit into the minute are left to CI, and the check says so (#210)', () => {
  const changed = `${MAIN}planning/control/RoomCatalog.java`;
  const sources = Array.from({ length: MAX_TESTS + 5 }, (_, i) => ({
    file: `${TEST}planning/control/User${i}Test.java`, text: 'package bg.tuvarna.timetable.planning.control;\nclass U { RoomCatalog r; }',
  }));
  const [backend] = plan([changed], only(), () => sources);
  const tests = backend.args.find((a) => a.startsWith('-Dtest=')).slice('-Dtest='.length).split(',');
  assert.equal(tests.length, MAX_TESTS);
  assert.equal(tests[0], 'ArchitectureTest');
  assert.match(backend.name, /6 tests of users left to CI/);
});

const COMPONENT = '@QuarkusTest\n@Tag("component")\n';
const testsOf = (backend) => backend.args.find((a) => a.startsWith('-Dtest=')).slice('-Dtest='.length).split(',');

test('a component test of a changed resource is named as left to CI and not run (#715)', () => {
  const own = `${TEST}settings/boundary/SettingsResourceTest.java`;
  const sources = [{ file: own, text: `package bg.tuvarna.timetable.settings.boundary;\n${COMPONENT}class SettingsResourceTest {}` }];
  assert.deepEqual([...componentTests([...sources, { file: `${TEST}ATest.java`, text: '// not @Tag("component")\nclass ATest {}' }])], ['SettingsResourceTest']);
  const [backend] = plan([`${MAIN}settings/boundary/SettingsResource.java`], only(own), () => sources);
  assert.deepEqual(testsOf(backend), ['ArchitectureTest', 'AccessRulesTest']);
  assert.equal(backend.name, 'backend (format, compile app, ArchitectureTest AccessRulesTest, component tests left to CI: SettingsResourceTest)');
});

test('a changed component test alone is formatted and compiled, not run (#715)', () => {
  const file = `${TEST}settings/control/SettingsStoreTest.java`;
  const [backend] = plan([file], only(file), () => [{ file, text: `package bg.tuvarna.timetable.settings.control;\n${COMPONENT}class SettingsStoreTest {}` }]);
  assert.ok(backend.args.includes('spotless:check') && backend.args.includes('test') && backend.args.includes('-DskipTests'));
  assert.ok(!backend.args.some((a) => a.startsWith('-Dtest=')));
  assert.equal(backend.name, 'backend (format, compile app, component tests left to CI: SettingsStoreTest)');
});

test('component tests among the users take no place of the tests that run (#715)', () => {
  const user = (name, tag) => ({ file: `${TEST}planning/control/${name}.java`, text: `package bg.tuvarna.timetable.planning.control;\n${tag}class ${name} { RoomCatalog r; }` });
  const sources = Array.from({ length: MAX_TESTS + 5 }, (_, i) => [user(`Server${i}Test`, COMPONENT), user(`Unit${i}Test`, '')]).flat();
  const [backend] = plan([`${MAIN}planning/control/RoomCatalog.java`], only(), () => sources);
  assert.equal(testsOf(backend).length, MAX_TESTS);
  assert.ok(testsOf(backend).every((t) => t === 'ArchitectureTest' || t.startsWith('Unit')), backend.name);
  assert.match(backend.name, /, 6 tests of users left to CI, component tests left to CI: Server0Test .*Server29Test\)$/);
});

test('an endpoint change runs the access rules (#210)', () => {
  const [backend] = plan([`${MAIN}rooms/boundary/RoomsResource.java`], only());
  assert.ok(backend.args.includes('-Dtest=ArchitectureTest,AccessRulesTest'));
  const [control] = plan([`${MAIN}rooms/control/Rooms.java`], only());
  assert.ok(!control.args.join(' ').includes('AccessRulesTest'));
});

test('a check that cannot run is told apart from a failed one (#210)', () => {
  assert.match(unableReason('[ERROR] Failed to execute goal: Could not transfer artifact a:b:1 from/to central: UnknownHostException'), /Could not transfer artifact/);
  assert.match(unableReason('Error: spawn ./mvnw ENOENT'), /ENOENT/);
  assert.equal(unableReason('[ERROR] /w/A.java:[3,1] cannot find symbol'), null);
  const offline = { cmd: './mvnw', args: ['-o', 'test'] };
  assert.ok(missingOffline(offline, 'Cannot access central in offline mode and the artifact x has not been downloaded'));
  assert.ok(!missingOffline({ cmd: './mvnw', args: ['test'] }, 'in offline mode'));
  const check = { name: 'backend' };
  const base = { checks: [check], seconds: 3, commit: 'c', tree: 't' };
  assert.equal(resultOf({ ...base, failed: [], unable: [] }).state, 'passed');
  assert.equal(resultOf({ ...base, failed: [{ check }], unable: [] }).state, 'failed');
  const unable = resultOf({ ...base, failed: [], unable: [{ check, reason: 'no network' }] });
  assert.deepEqual([unable.state, unable.reason, unable.tree], ['unable', 'backend: no network', 't']);
  assert.equal(resultOf({ ...base, failed: [{ check }], unable: [{ check, reason: 'x' }] }).state, 'failed');
});

const QUARKUS_MISSING = '[ERROR] Failed to execute goal io.quarkus.platform:quarkus-maven-plugin:3.40.2.1:generate-code (default) on project timetable-export: '
  + 'Quarkus code generation phase has failed: Failed to collect dependencies of io.quarkus:quarkus-scheduler-deployment:jar:3.40.2.1: '
  + 'either its POM could not be resolved from the available Maven repositories or the artifact does not have any dependencies';
const COMPILE_ERROR = '[ERROR] /w/timetable-export/src/main/java/A.java:[3,1] cannot find symbol';
const OFFLINE = { name: 'backend', cmd: './mvnw', args: ['-B', '-o', 'test'] };
const ONLINE = { ...OFFLINE, args: ['-B', 'test'] };

test('a missing artifact in the words of Quarkus is worth an online run, a real problem is not (#759)', () => {
  assert.ok(missingOffline(OFFLINE, QUARKUS_MISSING));
  assert.ok(missingOffline(OFFLINE, 'Cannot access central in offline mode and the artifact x has not been downloaded'));
  assert.ok(!missingOffline(ONLINE, QUARKUS_MISSING));
  assert.ok(!missingOffline({ ...OFFLINE, cmd: 'npm' }, QUARKUS_MISSING));
  for (const real of [COMPILE_ERROR, '[ERROR] Tests run: 3, Failures: 1, Errors: 0, Skipped: 0', '[ERROR] The following files had format violations:']) {
    assert.ok(!missingOffline(OFFLINE, real), real);
  }
});

test('the online run after a missing artifact decides the result (#759)', async () => {
  const run = async (check, ...outputs) => {
    const commands = [];
    const result = await runCheck(check, async ({ args }) => {
      commands.push(args.join(' '));
      const out = outputs.shift();
      return { status: out === '' ? 0 : 1, out };
    });
    return { ...result, commands };
  };
  const both = ['-B -o test', '-B test'];
  assert.deepEqual(await run(OFFLINE, QUARKUS_MISSING, ''), { state: 'passed', commands: both });
  const unable = await run(OFFLINE, QUARKUS_MISSING, QUARKUS_MISSING);
  assert.deepEqual([unable.state, unable.commands], ['unable', both]);
  assert.match(unable.reason, /^Failed to collect dependencies of io\.quarkus:quarkus-scheduler-deployment:jar:3\.40\.2\.1/);
  assert.deepEqual(await run(OFFLINE, QUARKUS_MISSING, COMPILE_ERROR), { state: 'failed', out: COMPILE_ERROR, commands: both });
  assert.deepEqual(await run(OFFLINE, COMPILE_ERROR), { state: 'failed', out: COMPILE_ERROR, commands: ['-B -o test'] });
  // Online from the start, because a pom changed: the artifact may be missing because the pom is wrong.
  assert.equal((await run(ONLINE, QUARKUS_MISSING)).state, 'failed');
});

test('setup fetches the Quarkus artifacts of export and auth, and goes on without them (#759)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'setup-'));
  try {
    const pom = join(dir, 'pom.xml');
    writeFileSync(pom, '<properties><quarkus.platform.version>9.8.7</quarkus.platform.version></properties>');
    const runs = [];
    assert.equal(fetchQuarkusArtifacts({ pom, run: (_, cmd, args) => runs.push([cmd, ...args].join(' ')), note: assert.fail }), true);
    assert.deepEqual(runs, ['./mvnw -B -ntp -pl timetable-export,timetable-auth io.quarkus.platform:quarkus-maven-plugin:9.8.7:go-offline']);
    const notes = [];
    const fail = () => {
      throw new SetupError('libraries failed (exit code 1): HTTP 429');
    };
    assert.equal(fetchQuarkusArtifacts({ pom, run: fail, note: (text) => notes.push(text) }), false);
    writeFileSync(pom, '<project/>');
    assert.equal(fetchQuarkusArtifacts({ pom, run: assert.fail, note: (text) => notes.push(text) }), false);
    assert.match(notes[0], /HTTP 429/);
    assert.match(notes[1], /no quarkus\.platform\.version/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('client code runs the type check and only the related tests', () => {
  const checks = plan(['frontend/src/pages/Timetable.tsx', 'frontend/src/api/schema.d.ts'], only());
  assert.deepEqual(names(checks), ['frontend types', 'frontend tests (related)']);
  assert.deepEqual(checks[1].args.slice(-1), ['src/pages/Timetable.tsx']);
  assert.ok(checks.every((c) => c.cwd === 'frontend'));
});

test('a changed client file is linted alone, without warnings; a deleted one is not', () => {
  const checks = plan(['frontend/src/pages/SearchPage.tsx', 'frontend/src/pages/Gone.tsx'], only('frontend/src/pages/SearchPage.tsx'));
  assert.deepEqual(names(checks), ['frontend types', 'frontend lint (changed)', 'frontend tests (related)']);
  assert.deepEqual(checks[1].args, ['eslint', '--max-warnings', '0', 'src/pages/SearchPage.tsx']);
  assert.equal(checks[1].cwd, 'frontend');
});

test('a changed linter configuration or dependency lints the whole client', () => {
  for (const file of ['frontend/eslint.config.js', 'frontend/package.json']) {
    const checks = plan([file], only(file));
    assert.ok(names(checks).includes('frontend lint'), file);
    assert.deepEqual(checks.find((c) => c.name === 'frontend lint').args, ['run', '-s', 'lint']);
  }
});

test('tools run their own node tests; shell and workflows get a syntax check', () => {
  const exists = only('tools/orchestrator/decide.mjs', 'tools/orchestrator/decide.test.mjs', 'tools/orchestrator/checkpoint.sh', '.github/workflows/agent.yml');
  const checks = plan(['tools/orchestrator/decide.mjs', 'tools/orchestrator/checkpoint.sh', '.github/workflows/agent.yml'], exists);
  assert.deepEqual(names(checks), [
    'syntax tools/orchestrator/decide.mjs', 'tool tests', 'syntax tools/orchestrator/checkpoint.sh', 'workflow syntax',
  ]);
  assert.deepEqual(checks[1].args, ['--test', 'tools/orchestrator/decide.test.mjs']);
  assert.deepEqual(toolTestsFor('tools/x/y.mjs', only()), []);
});

test('a changed workflow runs the workflow test (#224)', () => {
  const checks = plan(['.github/workflows/pages.yml'], only('tools/github/workflows.test.mjs', '.github/workflows/pages.yml'));
  assert.deepEqual(names(checks), ['tool tests', 'workflow syntax']);
  assert.deepEqual(checks[0].args, ['--test', 'tools/github/workflows.test.mjs']);
});

test('.nvmrc, the client image or a workflow runs the test of the Node version (#606)', () => {
  const own = 'tools/github/node-version.test.mjs';
  for (const file of ['.nvmrc', 'frontend/Dockerfile']) {
    const checks = plan([file], only(own, file));
    assert.deepEqual(names(checks), ['tool tests'], file);
    assert.deepEqual(checks[0].args, ['--test', own], file);
  }
  assert.ok(plan(['.github/workflows/ci.yml'], only(own))[0].args.includes(own));
});

test('a removed workflow runs the workflow test, but its syntax is not checked (#624)', () => {
  const [gone, left] = ['.github/workflows/first-failure.yml', '.github/workflows/pages.yml'];
  assert.deepEqual(names(plan([gone], only('tools/github/workflows.test.mjs'))), ['tool tests']);
  const syntax = plan([gone, left], only(left)).find((c) => c.name === 'workflow syntax');
  assert.ok(syntax.args.includes(left) && !syntax.args.includes(gone));
});

const CI = '.github/workflows/ci.yml';
const GUARDS = ['tools/ci/ci-workflow.test.mjs', 'tools/ci/summary-workflow.test.mjs', 'tools/design/report.test.mjs', 'tools/github/node-version.test.mjs', 'tools/github/workflows.test.mjs'];
/** The arguments of the one check `tool tests` for the changed files, sorted. */
const guardRun = (files, exists = () => true) => {
  const runs = plan(files, exists, undefined, undefined, () => GUARDS).filter((c) => c.name === 'tool tests');
  assert.equal(runs.length, 1, 'one check for all tests');
  assert.equal(runs[0].args[0], '--test');
  return runs[0].args.slice(1).sort();
};

test('a changed, new or removed workflow runs every test that reads a workflow, each once (#969)', () => {
  assert.deepEqual(guardRun([CI]), GUARDS);
  assert.deepEqual(guardRun(['.github/workflows/new.yaml']), GUARDS);
  const gone = (file) => file !== CI;
  assert.deepEqual(guardRun([CI], gone), GUARDS);
  assert.ok(!names(plan([CI], gone, undefined, undefined, () => GUARDS)).includes('workflow syntax'), 'a removed workflow has no syntax');
  assert.deepEqual(guardRun([CI], (file) => file !== GUARDS[0]), GUARDS.slice(1), 'a removed guard does not run');
});

test('a test that changed together with a workflow runs once, also the one that is left to CI (#969)', () => {
  assert.deepEqual(guardRun([CI, GUARDS[1]]), GUARDS);
  assert.deepEqual(guardRun([CI, LEFT_TO_CI]), [...GUARDS, LEFT_TO_CI].sort());
});

test('without a changed workflow the tests that read one are not looked for (#969)', () => {
  const none = () => { throw new Error('no guards needed'); };
  for (const file of ['tools/ci/changes.mjs', '.nvmrc', '.github/actions/agent/action.yml', 'docs/spec.md', 'frontend/src/App.tsx', `${MAIN}rooms/control/Rooms.java`]) {
    assert.deepEqual(plan([file], () => true, undefined, undefined, none), plan([file], () => true), file);
  }
});

test('the tests that read a workflow are found in the repository, without the one left to CI and the tasks of the evaluation (#969)', () => {
  const found = workflowGuards();
  for (const guard of [...GUARDS, 'tools/ci/reuse.test.mjs']) assert.ok(found.includes(guard), guard);
  assert.ok(!found.includes(LEFT_TO_CI));
  assert.deepEqual(found.filter((f) => f.startsWith('tools/agent-eval/tasks/')), []);
  const args = planOf([CI], existsSync, () => [], () => []).filter((c) => c.name === 'tool tests').flatMap((c) => c.args);
  for (const guard of [...GUARDS, 'tools/ci/reuse.test.mjs']) assert.equal(args.filter((a) => a === guard).length, 1, guard);
  assert.ok(!args.includes(LEFT_TO_CI));
});

/**
 * The lines that read a workflow or could: its path in a call that reads or joins, relative to the test or alone in a
 * constant, and a `new URL` of the repository whose path is not written out, as in `read('.github/workflows/ci.yml')`.
 */
const workflowReads = (text) => text.split('\n').filter((line) =>
  /\b(read\w*|open\w*|join|resolve)\(.*\.github\/workflows|\/\.github\/workflows|\w\s*=\s*['"`]\.github\/workflows/.test(line)
  || /\bnew URL\((?!'[^']*')[^)]*import\.meta\.url/.test(line));

test('the test left to CI reads no workflow, so no guard hides there (#969)', () => {
  for (const line of [
    "const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');",
    "const yaml = readFileSync('.github/workflows/pulse.yml', 'utf8');",
    "const files = readdirSync(join(root, '.github/workflows'));",
    "const CI = '.github/workflows/ci.yml';",
    'const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), \'utf8\');',
  ]) assert.deepEqual(workflowReads(line), [line]);
  for (const file of [LEFT_TO_CI, 'tools/ci/ci-helpers.mjs']) {
    assert.deepEqual(workflowReads(readFileSync(file, 'utf8')), [], `move the case to tools/ci/ci-workflow.test.mjs, which the quick check runs: ${file}`);
  }
});

test('a changed playbook or AGENTS.md runs the playbook test', () => {
  const exists = only('tools/docs/playbooks.test.mjs');
  for (const file of ['agents/playbooks/planning-rule.md', 'AGENTS.md']) {
    const checks = plan([file], exists);
    assert.deepEqual(names(checks), ['tool tests']);
    assert.deepEqual(checks[0].args, ['--test', 'tools/docs/playbooks.test.mjs']);
  }
  assert.deepEqual(plan(['agents/roles/architect.md'], exists), []);
});

test('a changed role, MCP file, agent workflow, playbook or prompt runs the role test', () => {
  const exists = only('tools/docs/playbooks.test.mjs', 'tools/docs/roles.test.mjs');
  for (const file of ['agents/roles/architect.md', 'agents/mcp/docs.json', '.github/workflows/agent.yml']) {
    const tests = plan([file], exists).find((c) => c.name === 'tool tests');
    assert.deepEqual(tests.args, ['--test', 'tools/docs/roles.test.mjs'], file);
  }
  assert.deepEqual(plan(['AGENTS.md'], exists)[0].args, ['--test', 'tools/docs/playbooks.test.mjs', 'tools/docs/roles.test.mjs']);
  assert.ok(plan(['tools/orchestrator/run-result.mjs'], exists).some((c) => c.args.includes('tools/docs/roles.test.mjs')));
  assert.equal(plan(['docs/agents/README.md'], exists).length, 0);
});

test('changed lessons run the test of their form (#586)', () => {
  for (const file of ['docs/lessons.md', 'docs/lessons/ci/621-a-new-one.md']) {
    const checks = plan([file], only('tools/docs/lessons.test.mjs'));
    assert.deepEqual(names(checks), ['tool tests'], file);
    assert.deepEqual(checks[0].args, ['--test', 'tools/docs/lessons.test.mjs'], file);
  }
});

const CLAIMER = 'timetable-export/src/main/java/bg/tuvarna/timetable/outbox/control/OutboxClaimer.java';
const SOLVER_CONFIG = 'timetable-app/src/main/resources/solverConfig.xml';
const APPENDIX = 'thesis/chapters/А-source-code.md'; // the first letter is Cyrillic
const THESIS_TEST = 'tools/thesis/thesis.test.mjs';
/** How often the plan for the changed files runs the test of the listings. */
const listingTests = (files, exists = only(THESIS_TEST, ...files)) =>
  plan(files, exists, () => [], () => [CLAIMER, SOLVER_CONFIG]).filter((c) => c.name === 'tool tests').flatMap((c) => c.args).filter((a) => a === THESIS_TEST).length;

test('a changed file that a listing of the thesis copies runs the test of the listings once (#761)', () => {
  assert.equal(listingTests([CLAIMER]), 1);
  assert.equal(listingTests([SOLVER_CONFIG]), 1);
  assert.equal(listingTests([CLAIMER, SOLVER_CONFIG]), 1);
  assert.equal(listingTests([CLAIMER], only(THESIS_TEST)), 1, 'a deleted file');
  assert.equal(listingTests([CLAIMER, CLAIMER.replace('Claimer', 'Taker')]), 1, 'a moved file');
});

test('a changed chapter or the reader of the listings runs the test of the listings once (#761)', () => {
  assert.equal(listingTests([APPENDIX]), 1);
  assert.equal(listingTests(['tools/thesis/sections.mjs']), 1);
  assert.equal(listingTests([APPENDIX, 'tools/thesis/sections.mjs', THESIS_TEST, CLAIMER]), 1);
});

test('a file that no listing copies does not run the test of the listings (#761)', () => {
  assert.equal(listingTests([`${MAIN}planning/control/RoomCatalog.java`]), 0);
  assert.equal(listingTests(['thesis/outline.md']), 0);
});

test('a migration or a chapter runs the test of the schema in the thesis', () => {
  const schemaTest = 'tools/thesis/schema.test.mjs';
  const toolTests = (file) => plan([file], only(schemaTest, file)).filter((c) => c.name === 'tool tests').flatMap((c) => c.args);
  assert.deepEqual(toolTests('timetable-app/src/main/resources/db/migration/V99__x.sql'), ['--test', schemaTest]);
  assert.deepEqual(toolTests('thesis/chapters/4.1-physical-model.md'), ['--test', schemaTest]);
  assert.deepEqual(toolTests('thesis/outline.md'), []);
});

test('the contract, a class of the two models or a chapter runs the test of the numbers in the thesis', () => {
  const countsTest = 'tools/thesis/counts.test.mjs';
  const runs = (file) => plan([file], only(countsTest, file), () => [], () => []).some((c) => c.args.includes(countsTest));
  assert.ok(runs('timetable-api/src/main/openapi/openapi.yaml'));
  assert.ok(runs(`${MAIN}planning/control/constraints/BuildingChange.java`));
  assert.ok(runs(`${MAIN}exams/entity/Exam.java`));
  assert.ok(runs('thesis/chapters/3.4.5-package-diagram.md'));
  assert.ok(!runs(`${MAIN}rooms/control/RoomCatalog.java`));
  assert.ok(!runs('thesis/outline.md'));
});

test('the cited paths are those of the listings, not the sources of a chapter (#761)', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cited-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'thesis', 'chapters'), { recursive: true });
  writeFileSync(join(root, APPENDIX), '---\nsection: "А"\nsources: [src/Read.java]\n---\nListing: A {#lst:a}\n```java include=src/Copied.java from="a"\n```\n');
  assert.deepEqual(citedPaths(root), ['src/Copied.java']);
  assert.equal(planOf(['src/Read.java'], () => true, () => [], () => citedPaths(root)).length, 0);
});

test('the listings of the real chapters are found (#761)', () => {
  const cited = citedPaths(join(import.meta.dirname, '..', '..'));
  assert.ok(cited.includes(CLAIMER), cited.join('\n'));
  assert.ok(cited.includes(SOLVER_CONFIG), cited.join('\n'));
});

test('changed files have their real names, and a moved file has both (#761)', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'changed-'));
  // Without the settings of the developer: core.quotePath=false would hide the fault.
  const settings = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const before = Object.fromEntries(Object.keys(settings).map((k) => [k, process.env[k]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    rmSync(root, { recursive: true, force: true });
  });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd: root });
  const write = (file, text) => writeFileSync(join(root, file), text);
  git('init', '-q', '-b', 'main');
  mkdirSync(join(root, 'thesis', 'chapters'), { recursive: true });
  write(APPENDIX, 'one\n');
  write('Old.java', 'class Old {\n  int a;\n  int b;\n}\n');
  write('Gone.java', 'class Gone {}\n');
  write('Same.java', 'class Same {}\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  write(APPENDIX, 'two\n');
  write('thesis/chapters/Б-manual.md', 'new\n');
  renameSync(join(root, 'Old.java'), join(root, 'New.java'));
  rmSync(join(root, 'Gone.java'));
  git('add', 'Old.java', 'New.java');
  assert.deepEqual(changedFiles('main', root).sort(), ['Gone.java', 'New.java', 'Old.java', APPENDIX, 'thesis/chapters/Б-manual.md'].sort());
});

test('a broken listing is named with its file and line (#761)', () => {
  const missing = `Error: ${APPENDIX}:68: the listing ends at "for update skip locked", which ${CLAIMER} no longer contains after its start`;
  const output = [
    '✖ every listing of the thesis that is copied from the code finds its file and lines (13.1ms)',
    'ℹ tests 40',
    'ℹ fail 1',
    '✖ failing tests:',
    'test at tools/thesis/thesis.test.mjs:403:1',
    `  ${missing}`,
    '      at includedLines (file:///w/tools/thesis/sections.mjs:151:28)',
  ].join('\n');
  assert.deepEqual(problems(output).map((l) => l.slice(0, 100)), ['test at tools/thesis/thesis.test.mjs:403:1', `  ${missing}`.slice(0, 100)]);
});

test('docs or tickets alone need no server build', () => {
  assert.deepEqual(plan(['docs/agents/README.md', 'AGENTS.md', 'thesis/text/01.md', '.github/ISSUE_TEMPLATE/task.md'], only()), []);
  assert.deepEqual(plan(['docs/agents/README.md'], only(), () => { throw new Error('no sources needed'); }), []);
});

test('failures are reduced to the lines with file and line', () => {
  const maven = [
    '[INFO] Compiling 120 source files',
    '[ERROR] /w/timetable-app/src/main/java/bg/A.java:[12,5] cannot find symbol',
    '[ERROR] ',
    '[ERROR] -> [Help 1]',
    '[ERROR]   RoomCatalogTest.picksTheLab:42 expected: <1> but was: <2>',
  ].join('\n');
  assert.deepEqual(problems(maven), [
    '[ERROR] /w/timetable-app/src/main/java/bg/A.java:[12,5] cannot find symbol',
    '[ERROR]   RoomCatalogTest.picksTheLab:42 expected: <1> but was: <2>',
  ]);
  assert.deepEqual(problems("src/App.tsx(3,7): error TS2322: Type 'string' is not assignable"), [
    "src/App.tsx(3,7): error TS2322: Type 'string' is not assignable",
  ]);
  assert.deepEqual(problems('a\nb\nsomething broke'), ['a', 'b', 'something broke']);
});

test('the setup fails with a clear message when the application does not start', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'setup-')), 'app.log');
  await assert.rejects(
    startAndWait({
      name: 'the server',
      cmd: process.execPath,
      args: ['-e', 'console.error("ERROR Port 8095 seems to be in use"); process.exit(1)'],
      url: 'http://127.0.0.1:9/',
      timeoutMs: 10_000,
      out,
    }),
    (error) => error instanceof SetupError && /the server did not start: it ended with 1/.test(error.message) && /in use/.test(error.message),
  );
  assert.match(readFileSync(out, 'utf8'), /in use/);
});

test('the setup fails with a clear message when the application never answers', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'setup-')), 'app.log');
  await assert.rejects(
    startAndWait({
      name: 'the server',
      cmd: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 60000)'],
      url: 'http://127.0.0.1:9/',
      timeoutMs: 1500,
      out,
    }),
    /the server did not answer at http:\/\/127.0.0.1:9\/ within 2 s/,
  );
});

test('a failure message keeps the error lines, not the maven noise', () => {
  assert.equal(lastLines('[INFO] ok\n[ERROR] Failed to execute goal x\n[ERROR] -> [Help 1]\n'), '[ERROR] Failed to execute goal x');
});

test('time to the first change counts from the job start and ignores older commits', () => {
  const start = '2026-12-25T20:00:00Z';
  assert.equal(firstChange(start, ['2026-12-25T19:00:00Z', '2026-12-25T20:03:00Z', '2026-12-25T20:01:30Z']), 90);
  assert.equal(firstChange(start, ['2026-12-25T19:00:00Z']), null);
  assert.equal(median([90, null, 30, 300]), 90);
  assert.equal(median([10, 20]), 15);
  assert.equal(median([]), null);
});

test('the setup refuses a port that another program already uses', async () => {
  const { createServer } = await import('node:net');
  const other = createServer().listen(0);
  await new Promise((r) => other.once('listening', r));
  const { port } = other.address();
  try {
    await assert.rejects(ensurePortFree(port, 'the server'), new RegExp(`port ${port} for the server is in use by another program`));
  } finally {
    other.close();
  }
  await ensurePortFree(port, 'the server');
});

test('the setup makes the read-only database user as owner and fails when its check fails', async () => {
  const calls = [];
  const owner = (sql, opts) => calls.push({ sql, opts });
  const line = await readOnlyUser({ owner, check: async () => 'reader sees 1 rows in dataset; writing is refused (15 probes)', note: () => {} });
  assert.equal(line, 'reader sees 1 rows in dataset; writing is refused (15 probes)');
  assert.equal(calls.length, 1, 'the owner runs the SQL of the reader once');
  assert.match(calls[0].sql, /default_transaction_read_only = on/);
  assert.match(calls[0].sql, /REVOKE EXECUTE ON FUNCTION lo_creat/);
  const failing = async () => {
    throw new Error('the reader could run: SELECT lo_create(0)');
  };
  await assert.rejects(readOnlyUser({ owner, check: failing, note: () => {} }), (e) => e instanceof SetupError && /read-only database user: the reader could run/.test(e.message));
});

/** A client folder with a lockfile and a stand-in for `npm ci`, which empties node_modules as the real one does. */
function clientFolder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'client-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const modules = join(dir, 'node_modules');
  const client = {
    modules,
    mark: join(modules, '.setup-lock'),
    installs: 0,
    lock: (text) => writeFileSync(join(dir, 'package-lock.json'), text),
    setup: (install = client.npmCi) => installClientPackages({ dir, install }),
    npmCi: () => {
      client.installs++;
      rmSync(modules, { recursive: true, force: true });
      mkdirSync(modules);
    },
  };
  client.lock('{"lockfileVersion":3}\n');
  return client;
}

test('the setup installs the client packages once for the same lockfile (#655)', (t) => {
  const client = clientFolder(t);
  assert.equal(client.setup(), true);
  assert.equal(client.installs, 1);
  assert.match(readFileSync(client.mark, 'utf8'), /^[0-9a-f]{64}$/);
  assert.equal(client.setup(), false);
  assert.equal(client.installs, 1);
});

test('the setup installs the client packages again once after any change of the lockfile (#655)', (t) => {
  const client = clientFolder(t);
  client.setup();
  for (const [i, text] of ['{"lockfileVersion":3}\n\n', '{"lockfileVersion":3,"packages":{}}\n'].entries()) {
    client.lock(text);
    client.setup();
    assert.equal(client.installs, i + 2);
    client.setup();
    assert.equal(client.installs, i + 2);
  }
});

test('the setup installs over a node_modules without a mark (#655)', (t) => {
  const client = clientFolder(t);
  mkdirSync(join(client.modules, 'half-installed'), { recursive: true });
  client.setup();
  assert.equal(client.installs, 1);
  assert.ok(!existsSync(join(client.modules, 'half-installed')));
  assert.ok(existsSync(client.mark));
});

test('a failed installation of the client packages leaves no mark and is tried again (#655)', (t) => {
  const client = clientFolder(t);
  client.setup();
  client.lock('invalid');
  const error = new SetupError('npm ci failed (exit code 1): npm error');
  // As npm does with an invalid lockfile: it fails and leaves the old folder in place.
  const failing = () => {
    throw error;
  };
  assert.throws(() => client.setup(failing), (e) => e === error);
  assert.ok(existsSync(client.modules));
  assert.ok(!existsSync(client.mark));
  client.setup();
  assert.equal(client.installs, 2);
  assert.ok(existsSync(client.mark));
});
