// Hidden check of the task build-dispatch-inputs: the tests of PR #102 that concern run-result.mjs and run.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { afterBuild, dispatchInputs, resultOf } from './run-result.mjs';

const here = (file) => new URL(file, import.meta.url);

test('the orchestrator never sets the rehearsal switch', () => {
  const inputs = dispatchInputs({ type: 'run', role: 'debugger', issue: 7, pr: null, reason: 'resume', rehearse: true });
  assert.deepEqual(inputs, { role: 'debugger', issue: '7', pr: '', reason: 'resume' });
  assert.match(readFileSync(here('run.mjs'), 'utf8'), /dispatchInputs\(action\)/);
  const workflow = readFileSync(here('../../.github/workflows/agent.yml'), 'utf8');
  assert.match(workflow, /rehearse-limit: \{ type: boolean, default: false \}/);
});

test('a run that ends at the limit rests with agent:waiting', () => {
  const stopped = { planOutcome: 'failure', backupOutcome: 'skipped', raw: '' };
  assert.equal(resultOf(stopped), null);
  assert.equal(resultOf({ ...stopped, raw: '{"done":true}' }), null); // an unfinished step has no answer
  assert.deepEqual(afterBuild({ result: resultOf(stopped), changed: true, pr: '' }), { openPr: false, rest: true });
});

test('a finished build opens its PR; unfinished or unchanged work rests', () => {
  const done = resultOf({ planOutcome: 'success', raw: JSON.stringify({ done: true, title: 't', summary: 's' }) });
  assert.equal(done.done, true);
  assert.deepEqual(resultOf({ planOutcome: 'failure', backupOutcome: 'success', raw: '{"done":false}' }), { done: false });
  assert.deepEqual(afterBuild({ result: done, changed: true, pr: '' }), { openPr: true, rest: false });
  assert.deepEqual(afterBuild({ result: done, changed: false, pr: '' }), { openPr: true, rest: false });
  assert.deepEqual(afterBuild({ result: done, changed: false, pr: '12' }), { openPr: true, rest: true });
  assert.deepEqual(afterBuild({ result: done, changed: true, pr: '12' }), { openPr: true, rest: false });
  assert.deepEqual(afterBuild({ result: { done: false }, changed: true, pr: '' }), { openPr: false, rest: false });
  assert.deepEqual(afterBuild({ result: { done: false }, changed: false, pr: '12' }), { openPr: false, rest: true });
});
