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

test('only main is checked out and run, never the code of the triggering run', () => {
  assert.match(job, /actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+ref: main\n\s+persist-credentials: false/);
  assert.doesNotMatch(yaml, /workflow_run\.head_(sha|branch)|github\.head_ref/);
});
