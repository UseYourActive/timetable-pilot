import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filesOfTicket, overlap } from './overlap.mjs';

const MAIN = 'https://github.com/o/r';
const ticket = (body, labels = []) => ({ body, labels });

test('a ticket names its files in links and backticks, but only in the sections about its work', () => {
  const body = `## Current state\n\`tools/old/a.mjs\` is slow.\n\n## Where to look\n- [a](${MAIN}/blob/main/tools/a.mjs)\n- [b](${MAIN}/tree/main/frontend/src/pages/)\n\n`
    + `## Alerts\n- \`tools/thesis/check.mjs:43\` (high)\n\n## References\n- [c](${MAIN}/blob/main/docs/decisions/0001.md)`;
  assert.deepEqual(filesOfTicket(ticket(body)), ['tools/a.mjs', 'frontend/src/pages', 'tools/thesis/check.mjs']);
  assert.deepEqual(filesOfTicket(ticket(body.replaceAll('\n', '\r\n'))).length, 3);
  assert.deepEqual(filesOfTicket(ticket(null)), []);
  assert.deepEqual(filesOfTicket(ticket(`## Where to look\n- [s](${MAIN}/blob/main/docs/spec.md)`)), [], 'shared texts do not count');
});

test('chapters of the thesis are written one after the other, next to all other work', () => {
  const chapter = ticket(`## Where to look\n- [a](${MAIN}/tree/main/frontend/src/pages)`, ['role:thesis-writer']);
  assert.equal(overlap(filesOfTicket(chapter), filesOfTicket(chapter)), true);
  assert.equal(overlap(filesOfTicket(chapter), ['frontend/src/pages/A.tsx']), false);
});

test('a folder contains its files, similar names do not match', () => {
  assert.equal(overlap(['frontend/src/pages'], ['frontend/src/pages/A.tsx']), true);
  assert.equal(overlap(['frontend/src/pages/A.tsx'], ['frontend/src/pages']), true);
  assert.equal(overlap(['tools/a'], ['tools/ab.mjs']), false);
  assert.equal(overlap(['CHANGELOG.md'], ['CHANGELOG.md']), false);
});

test('the API contract and documents are shared, migrations and code are not', () => {
  const main = 'timetable-app/src/main';
  for (const shared of ['timetable-api/src/main/openapi/openapi.yaml', `${main}/resources/application.properties`, 'docs/architecture/flows.md']) assert.equal(overlap([shared], [shared]), false, shared);
  assert.equal(overlap([`${main}/resources/db/migration`], [`${main}/resources/db/migration/V11__x.sql`]), true);
  assert.equal(overlap(['frontend/src/App.tsx'], ['frontend/src/App.tsx']), true);
});

test('the list of checks is shared, other workflows and the scripts of the checks are not', () => {
  assert.equal(overlap(['.github/workflows/ci.yml'], ['.github/workflows/ci.yml']), false);
  for (const own of ['.github/workflows/agent.yml', 'tools/ci/changes.mjs']) assert.equal(overlap([own], [own]), true, own);
});

test('test files that rarely conflict are shared, code and other test files are not', () => {
  for (const shared of ['tools/ci/ci.test.mjs', 'tools/github/workflows.test.mjs']) assert.equal(overlap([shared], [shared]), false, shared);
  const code = 'timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/TimetableService.java';
  for (const own of ['tools/orchestrator/decide.mjs', 'tools/orchestrator/decide.test.mjs', code]) assert.equal(overlap([own], [own]), true, own);
});
