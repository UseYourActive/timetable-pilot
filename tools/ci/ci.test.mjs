import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ALL, FILTERED, choose } from './changes.mjs';
import { gate } from './gate.mjs';
import { count, judge, percentage, threshold } from './mutation-score.mjs';

const runs = (files) => Object.keys(choose(files)).filter((job) => choose(files)[job]);

test('a document change runs none of the slow jobs', () => {
  assert.deepEqual(runs(['docs/spec.md', 'README.md', 'thesis/text/01.md', 'site/src/index.astro', 'agents/roles/x.md']), []);
});

test('a client change runs the backend (client coverage for the analysis) and the container, not mutation', () => {
  assert.deepEqual(runs(['frontend/src/App.tsx']), ['backend', 'container']);
});

test('a server change runs everything', () => {
  assert.deepEqual(runs(['timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/X.java']), FILTERED);
  assert.deepEqual(runs(['timetable-export/src/main/java/A.java']), FILTERED);
});

test('shared files run every job that can test them', () => {
  assert.deepEqual(runs(['pom.xml']), FILTERED);
  assert.deepEqual(runs(['timetable-api/src/main/openapi/openapi.yaml']), FILTERED);
  assert.deepEqual(runs(['data/ai-sit.json']), FILTERED);
  assert.deepEqual(runs(['.github/workflows/ci.yml']), FILTERED);
  assert.deepEqual(runs(['tools/ci/changes.mjs']), FILTERED);
  assert.deepEqual(runs(['.mvn/wrapper/maven-wrapper.properties']), FILTERED);
  assert.deepEqual(runs(['mvnw']), FILTERED);
});

test('the authentication service and the black-box tests run backend or container, not mutation', () => {
  assert.deepEqual(runs(['timetable-auth/src/main/java/A.java']), ['backend', 'container']);
  assert.deepEqual(runs(['timetable-it/src/test/java/A.java']), ['container']);
  assert.deepEqual(runs(['compose.yaml']), ['container']);
  assert.deepEqual(runs(['scripts/smoke.ps1']), ['container']);
});

test('the access table is read by the backend tests, so a change to it runs them (Q004)', () => {
  const jobs = runs(['docs/architecture/access.md']);
  assert.ok(jobs.includes('backend'), 'AccessRulesTest and AccessTest read it');
  assert.ok(jobs.includes('mutation'), 'PIT runs the tests of timetable-app');
  assert.deepEqual(runs(['docs/architecture/database.md']), [], 'other documents stay paperwork');
});

test('the Keycloak realm and users run the backend, whose authentication tests import them', () => {
  assert.deepEqual(runs(['keycloak/realm/timetable-realm.json']), ['backend', 'container']);
  assert.deepEqual(runs(['keycloak/dev/timetable-users-0.json']), ['backend', 'container']);
});

// The job that runs the tests of each module: its files outside the module are inputs of that job.
const TESTED_BY = {
  'timetable-api': ['backend', 'mutation'],
  'timetable-render': ['backend', 'mutation'],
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
  assert.deepEqual(runs(['docs/spec.md', 'timetable-app/pom.xml']), FILTERED);
  assert.deepEqual(runs(['docs/nested/README.md', 'timetable-app/README.md']), FILTERED);
});

test('agent tools and other workflows run no slow job', () => {
  assert.deepEqual(runs(['tools/orchestrator/decide.mjs', '.github/workflows/agent.yml']), []);
});

test('outside a pull request every job runs', () => {
  assert.deepEqual(ALL, { backend: true, container: true, mutation: true });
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
