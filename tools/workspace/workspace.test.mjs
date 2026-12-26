import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plan, problems, testsFor, toolTestsFor } from './check.mjs';
import { firstChange, median } from './first-change.mjs';
import { ensurePortFree, lastLines, readOnlyUser, SetupError, startAndWait } from './setup.mjs';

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
  assert.deepEqual(names(checks), ['backend (format, compile)', 'client from the contract', 'frontend types', 'frontend tests']);
  assert.ok(checks[0].args.includes('-am'));
  assert.ok(checks[0].args.includes('timetable-api,timetable-app'));
});

test('a changed pom builds online', () => {
  const [backend] = plan(['pom.xml'], only());
  assert.ok(!backend.args.includes('-o'));
});

test('client code runs the type check and only the related tests', () => {
  const checks = plan(['frontend/src/pages/Timetable.tsx', 'frontend/src/api/schema.d.ts'], only());
  assert.deepEqual(names(checks), ['frontend types', 'frontend tests (related)']);
  assert.deepEqual(checks[1].args.slice(-1), ['src/pages/Timetable.tsx']);
  assert.ok(checks.every((c) => c.cwd === 'frontend'));
});

test('tools run their own node tests; shell and workflows get a syntax check', () => {
  const exists = only('tools/orchestrator/decide.mjs', 'tools/orchestrator/decide.test.mjs', 'tools/orchestrator/checkpoint.sh');
  const checks = plan(['tools/orchestrator/decide.mjs', 'tools/orchestrator/checkpoint.sh', '.github/workflows/agent.yml'], exists);
  assert.deepEqual(names(checks), [
    'syntax tools/orchestrator/decide.mjs', 'tool tests', 'syntax tools/orchestrator/checkpoint.sh', 'workflow syntax',
  ]);
  assert.deepEqual(checks[1].args, ['--test', 'tools/orchestrator/decide.test.mjs']);
  assert.deepEqual(toolTestsFor('tools/x/y.mjs', only()), []);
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

test('docs alone need no check', () => {
  assert.deepEqual(plan(['docs/agents/README.md', 'AGENTS.md', 'thesis/text/01.md'], only()), []);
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
