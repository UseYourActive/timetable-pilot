import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { crashedRoles, due, REGULAR, runName } from './pulse.mjs';

const HOUR = 3_600_000;
const NOW = 10_000 * HOUR;
const names = (last) => due({ now: NOW, last: new Map(last) }).map((x) => x.role ?? x.file);
const fresh = REGULAR.map((x) => [x.role ? `${x.file} ${x.role}` : x.file, NOW]);

test('starts only what is due', () => {
  assert.deepEqual(names(fresh), []);
  assert.deepEqual(names([...fresh, ['unstick.yml', NOW - HOUR]]), ['unstick.yml']);
  assert.deepEqual(names([...fresh, ['nightly.yml', NOW - 23 * HOUR]]), []);
  assert.deepEqual(names([...fresh, ['nightly.yml', NOW - 24 * HOUR]]), ['nightly.yml']);
});

test('the caches are cleaned again within an hour, also when the run at the close of a pull request failed', () => {
  const pulse = 15;
  const { every } = REGULAR.find((x) => x.file === 'caches.yml');
  assert.ok(every + pulse <= 60, `${every} + ${pulse}`);
});

test('starts one role per pulse, also when all have never run', () => {
  assert.deepEqual(names([]), ['unstick.yml', 'caches.yml', 'improver', 'ticket-upkeep.yml', 'nightly.yml', 'pages.yml', 'sonar-tickets.yml', 'ci-times.yml', 'held-updates.yml', 'agent-eval.yml', 'scorecard.yml']);
  assert.deepEqual(names([...fresh, ['scheduled-agents.yml improver', 0], ['scheduled-agents.yml innovator', 0]]), ['improver']);
});

test('a crashed role is tried again after an hour, then more and more rarely, at most once a day', () => {
  const started = (hours) => [...fresh, ['scheduled-agents.yml docs-keeper', NOW - hours * HOUR]];
  const roles = (hours, count, crashed = hours) => due({ now: NOW, last: new Map(started(hours)), crashes: new Map([['docs-keeper', { count, last: NOW - crashed * HOUR + 1000 }]]) }).map((x) => x.role);
  assert.deepEqual(roles(0.5, 1), []);
  assert.deepEqual(roles(1.1, 1), ['docs-keeper']);
  assert.deepEqual(roles(3, 3), []);
  assert.deepEqual(roles(4.1, 3), ['docs-keeper']);
  assert.deepEqual(roles(23, 9), []);
  assert.deepEqual(roles(24.1, 9), ['docs-keeper']);
  assert.deepEqual(roles(0.2, 1, 5), [], 'the repetition is running');
});

test('only crashes of regular work since its last success count', () => {
  const run = (role, conclusion, issue = '-') => ({ display_title: `${role} · issue ${issue} · PR - · scheduled`, conclusion, updated_at: '2026-12-26T10:00:00Z' });
  const found = crashedRoles([run('innovator', 'success'), run('innovator', 'failure'), run('docs-keeper', 'failure'), run('docs-keeper', 'failure'), run('test-writer', 'failure', 94)]);
  assert.deepEqual([...found].map(([role, c]) => [role, c.count]), [['docs-keeper', 2]]);
});

test('everything regular can be started by hand, exists, and names its role', () => {
  for (const { file, role } of REGULAR) {
    assert.match(readFileSync(`.github/workflows/${file}`, 'utf8'), /^ {2}workflow_dispatch:/m, file);
    if (role) assert.ok(existsSync(`agents/roles/${role}.md`), role);
  }
  const scheduled = readFileSync('.github/workflows/scheduled-agents.yml', 'utf8');
  assert.ok(scheduled.includes(`run-name: ${runName('${{ inputs.role }}')}`));
});

test('the docs site is built every day, so the status page stays fresh', () => {
  assert.deepEqual(names([...fresh, ['pages.yml', NOW - 24 * HOUR]]), ['pages.yml']);
});

test('a pulse always starts the next one, also after a failure', () => {
  const yaml = readFileSync('.github/workflows/pulse.yml', 'utf8');
  const last = yaml.slice(yaml.indexOf('- name: Next pulse'));
  assert.match(last, /if: always\(\)/);
  assert.match(last, /for try in \$\(seq 14\)[\s\S]*if gh workflow run pulse\.yml [^\n]*; then exit 0; fi[\s\S]*sleep 240/, 'also when no requests are left for up to an hour');
  assert.match(yaml, /environment: pulse/);
});

test('the watcher of all checks asks with the job token, not with the requests of the agents', () => {
  const yaml = readFileSync('.github/workflows/first-failure.yml', 'utf8');
  assert.match(yaml, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(yaml, /permissions:\n\s+actions: read\n/);
  assert.equal([...yaml.matchAll(/APP_TOKEN"? gh /g)].length, 1);
  assert.match(yaml, /GH_TOKEN="\$APP_TOKEN" gh workflow run orchestrator\.yml/);
});
