import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { report } from './checks-watch.mjs';
import { CI_JOBS } from './decide.mjs';

const run = (id, name, conclusion) => ({ id, name, conclusion, status: conclusion ? 'completed' : 'in_progress', html_url: `https://example.org/${id}` });

test('the agent sees what failed, what still runs, and only the newest run of a check', () => {
  const { text, running } = report('abcdef123', [run(1, 'backend', 'failure'), run(2, 'docs', 'failure'), run(3, 'docs', 'success'), run(4, 'mutation', null), run(5, 'ci-ok', null)]);
  assert.equal(running, true);
  assert.match(text, /## Failed\n- backend: https:\/\/example\.org\/1\n## Still running\n- mutation\n## Passed\ndocs/);
});

test('nothing runs any more when only the sum of the checks is missing', () => {
  assert.equal(report('abcdef123', [run(1, 'backend', 'failure'), run(5, 'ci-ok', null)]).running, false);
});

test('the gate guard is a commit status: red with its message and link, green by name; reviews stay out', () => {
  const runs = [run(1, 'docs', 'success')];
  const status = (context, state) => ({ context, state, description: 'Fewer tests', target_url: 'https://example.org/guard' });
  const review = status('agent-review/code-reviewer', 'failure');
  const red = report('abcdef123', runs, [review, status('gate-guard', 'failure'), status('gate-guard', 'success')]);
  assert.match(red.text, /## Failed\n- gate-guard: Fewer tests https:\/\/example\.org\/guard\n## Still running\n- none\n## Passed\ndocs\n$/);
  const green = report('abcdef123', runs, [status('gate-guard', 'success'), review]);
  assert.match(green.text, /## Failed\n- none\n[^]*## Passed\ndocs, gate-guard\n$/);
  const pending = report('abcdef123', runs, [status('gate-guard', 'pending')]);
  for (const r of [red, green, pending]) assert.equal(r.running, false, 'only check runs count as running');
  for (const r of [red, green]) assert.doesNotMatch(r.text, /agent-review/);
  assert.doesNotMatch(report('abcdef123', runs, [review]).text, /gate-guard|agent-review/);
});

test('CI_JOBS are the jobs that ci-ok waits for', () => {
  const needs = readFileSync('.github/workflows/ci.yml', 'utf8').match(/ci-ok:\r?\n\s+if: always\(\)\r?\n\s+needs: \[([^\]]+)\]/)[1];
  assert.deepEqual([...CI_JOBS].sort(), needs.split(',').map((x) => x.trim()).sort());
});
