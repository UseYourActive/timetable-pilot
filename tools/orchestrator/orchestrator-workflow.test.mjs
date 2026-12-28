import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// SonarQube githubactions:S7631: a workflow_run of a fork must never run code with the app key.
const yaml = readFileSync('.github/workflows/orchestrator.yml', 'utf8');
const job = yaml.slice(yaml.indexOf('  decide:'));
const condition = job.slice(job.indexOf('if:'), job.indexOf('runs-on:')).replace(/\s+/g, ' ');

test('a run started from a fork is skipped before the app key is used', () => {
  assert.match(yaml, /^ {2}workflow_run:/m);
  assert.ok(
    condition.includes("github.event_name != 'workflow_run' || github.event.workflow_run.head_repository.full_name == github.repository"),
    condition,
  );
  assert.ok(job.indexOf('if:') < job.indexOf('AGENT_APP_PRIVATE_KEY'));
});

test('the orchestrator starts after every workflow that judges a pull request, and after an agent (#624)', () => {
  const [, names, types] = yaml.match(/^ {2}workflow_run:\n {4}workflows: \[([^\]]+)\]\n {4}types: \[([^\]]+)\]/m);
  assert.deepEqual(names.split(',').map((n) => n.trim()).sort(), ['Agent', 'CI', 'CodeQL', 'Gate guard']);
  assert.equal(types, 'completed');
  // A wrong name is no error for GitHub, the start just never comes
  assert.match(readFileSync('.github/workflows/codeql.yml', 'utf8'), /^name: CodeQL$/m);
});

test('only main is checked out and run, never the code of the triggering run', () => {
  assert.doesNotMatch(job, /actions\/checkout@/);
  assert.match(job, /git fetch -q --depth 1 "\$GITHUB_SERVER_URL\/\$GITHUB_REPOSITORY" main\n\s+git checkout -q FETCH_HEAD/);
  assert.ok(job.indexOf('git checkout -q FETCH_HEAD') < job.indexOf('node tools/orchestrator/run.mjs'));
  assert.doesNotMatch(yaml, /workflow_run\.head_(sha|branch)|github\.head_ref/);
});
