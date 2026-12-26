import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { due, REGULAR, runName } from './pulse.mjs';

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

test('starts one role per pulse, also when all have never run', () => {
  assert.deepEqual(names([]), ['unstick.yml', 'improver', 'ticket-upkeep.yml', 'nightly.yml', 'sonar-tickets.yml', 'held-updates.yml', 'agent-eval.yml']);
  assert.deepEqual(names([...fresh, ['scheduled-agents.yml improver', 0], ['scheduled-agents.yml innovator', 0]]), ['improver']);
});

test('everything regular can be started by hand, exists, and names its role', () => {
  for (const { file, role } of REGULAR) {
    assert.match(readFileSync(`.github/workflows/${file}`, 'utf8'), /^ {2}workflow_dispatch:/m, file);
    if (role) assert.ok(existsSync(`agents/roles/${role}.md`), role);
  }
  const scheduled = readFileSync('.github/workflows/scheduled-agents.yml', 'utf8');
  assert.ok(scheduled.includes(`run-name: ${runName('${{ inputs.role }}')}`));
});

test('a pulse always starts the next one, also after a failure', () => {
  const yaml = readFileSync('.github/workflows/pulse.yml', 'utf8');
  assert.match(yaml, /if: always\(\)\n\s+run: gh workflow run pulse\.yml/);
  assert.match(yaml, /environment: pulse/);
});
