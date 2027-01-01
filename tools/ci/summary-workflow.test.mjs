// The test summary of #327 in the workflows: every test job writes one, it cannot change the job's
// result, and no job of a pull request gets more rights for it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const ci = read('.github/workflows/ci.yml');

/** The text of one job of a workflow (two-space indent under "jobs:"). */
const job = (yaml, name) => yaml.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [\\w-]+:\\n|$)`))?.[1] ?? '';
/** The steps of a job, each as its text. */
const steps = (text) => text.split(/\n {6}- /).slice(1);

const TEST_JOBS = {
  backend: /\.\/mvnw .* verify$/m,
  'backend-services': /\.\/mvnw .*timetable-export,timetable-auth verify$/m,
  container: /\.\/mvnw .*-Dtest=NoUnitTests/,
  'client-tests-1': /npm run coverage\b/,
  'client-tests-2': /npm run coverage\b/,
  'client-tests-3': /npm run coverage\b/,
  tools: /node --test /,
};

for (const [name, runsTests] of Object.entries(TEST_JOBS)) {
  test(`the ${name} job writes a summary after its tests, even when they fail, and keeps the results`, () => {
    const all = steps(job(ci, name));
    const tests = all.findIndex((s) => runsTests.test(s));
    const summary = all.findIndex((s) => s.includes(`node tools/ci/test-report.mjs --job ${name} `));
    assert.ok(tests >= 0 && summary > tests, `the summary follows the tests in ${name}`);
    assert.match(all[summary], /\n {8}if: always\(\)\n/, 'it runs also after a failed test step');
    const upload = all[summary + 1];
    assert.match(upload, /actions\/upload-artifact@/);
    assert.match(upload, /if: always\(\)/);
    assert.match(upload, new RegExp(`name: test-results-${name},`));
  });
}

test('the summary steps can never fail or hide a failure: no step is allowed to fail and none has its own rights', () => {
  assert.doesNotMatch(ci, /continue-on-error/);
  assert.doesNotMatch(ci, /\|\|\s*true/);
  // Job blocks may add read rights (the backend job reads artifacts of the run, #196), never write rights. The one
  // exception, by name and right: the job design keeps its comment on the pull request (#446).
  const COMMENT = 'pull-requests: write';
  assert.equal(ci.split(COMMENT).length - 1, 1, 'one job may write, and only comments');
  assert.match(job(ci, 'design'), /\n {4}permissions:\n {6}contents: read\n {6}pull-requests: write #[^\n]*\n {4}steps:/);
  assert.equal(steps(job(ci, 'design')).filter((s) => s.includes('github.token')).length, 1, 'only its comment step gets the token');
  const blocks = [...ci.matchAll(/^( *)permissions:(.*)\n((?:\1 {2}.*\n)*)/gm)];
  assert.equal(blocks.filter((m) => m[1] === '').length, 1, 'one permissions block at the top');
  for (const [, , inline, body] of blocks) {
    assert.equal(inline.trim(), '', 'rights are listed, not given as read-all or write-all');
    const rights = body.split('\n').filter((l) => l.trim()).map((l) => l.replace(/#.*/, '').trim());
    assert.ok(rights.length > 0 && rights.every((r) => r === COMMENT || /^[\w-]+: read$/.test(r)), `only read rights: ${rights.join(', ')}`);
  }
  assert.match(ci, /^permissions:\n {2}contents: read\njobs:|^permissions:\n {2}contents: read\nconcurrency:/m);
});

test('the reporters of client and tools write JUnit next to their usual output, so their exit code stays', () => {
  for (const n of [1, 2, 3]) assert.match(job(ci, `client-tests-${n}`), /npm run coverage -- --shard=\d\/3 --reporter=default --reporter=junit --outputFile\.junit=reports\/junit\.xml/);
  assert.match(job(ci, 'tools'), /node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=test-reports\/tools\.xml tools\/\*\/\*\.test\.mjs/);
});

test('the unreliable tests run from main with their own token, outside the jobs of the pull request', () => {
  const flow = read('.github/workflows/unreliable-tests.yml');
  assert.match(flow, /on:\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]/);
  assert.match(flow, /^permissions: \{\}$/m);
  assert.deepEqual([...flow.matchAll(/^ {4}permissions:\n((?: {6}.*\n)+)/gm)].map((m) => m[1].trim()), ['actions: read']);
  assert.doesNotMatch(flow, /actions\/checkout@/, 'plain git fetches main, so no checkout of the run can creep in');
  assert.match(flow, /git fetch -q --depth 1 "\$GITHUB_SERVER_URL\/\$GITHUB_REPOSITORY" main\n {10}git checkout -q FETCH_HEAD/);
  assert.doesNotMatch(flow, /head_branch|pull_request\.head|\$\{\{ github\.event\.workflow_run\.(?!id|head_sha|run_attempt|conclusion)/, 'nothing of the pull request is checked out or run');
  const condition = flow.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m)?.[1].replace(/\s+/g, ' ').trim();
  assert.equal(condition, "vars.AGENTS_ENABLED == 'true' && github.event.workflow_run.conclusion != 'cancelled' && github.event.workflow_run.head_repository.full_name == github.repository", 'runs of forks, whose artifacts anybody writes, are left out');
  assert.match(flow, /node tools\/ci\/unreliable\.mjs/);
});
