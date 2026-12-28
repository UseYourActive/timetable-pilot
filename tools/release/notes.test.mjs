import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupOf, lastRelease, mergedSince, releaseNotes } from './notes.mjs';

test('the type and scope of the title choose the group', () => {
  assert.equal(groupOf('feat(planning): rule R14'), 'Features');
  assert.equal(groupOf('feat!: new contract'), 'Features');
  assert.equal(groupOf('fix(frontend): load the export'), 'Fixes');
  assert.equal(groupOf('chore(deps): bump quarkus'), 'Updates');
  assert.equal(groupOf('chore(deps-dev): bump vitest in /frontend'), 'Updates');
  assert.equal(groupOf('build(deps): take 10 of 11 updates'), 'Updates');
  assert.equal(groupOf('docs: contributing guide'), 'Other changes');
  assert.equal(groupOf('Update README'), 'Other changes');
  assert.equal(groupOf('chore(release): 0.1.0'), null);
});

test('a test run of the release notes shows features, fixes and updates in separate groups', () => {
  const notes = releaseNotes([
    { number: 12, title: 'chore(deps): bump assertj' },
    { number: 3, title: 'fix(auth): logout twice' },
    { number: 7, title: 'feat(exams): exam calendars' },
    { number: 5, title: 'feat(planning): rule R14' },
    { number: 9, title: 'docs: security policy' },
    { number: 10, title: 'chore(release): 0.1.0' },
  ]);
  assert.equal(notes, [
    '## Merged pull requests', '',
    '### Features', '', '- feat(planning): rule R14 (#5)', '- feat(exams): exam calendars (#7)', '',
    '### Fixes', '', '- fix(auth): logout twice (#3)', '',
    '### Updates', '', '- chore(deps): bump assertj (#12)', '',
    '### Other changes', '', '- docs: security policy (#9)', '',
  ].join('\n'));
  assert.doesNotMatch(releaseNotes([{ number: 1, title: 'fix: a' }]), /Features|Updates/);
  assert.equal(releaseNotes([]), '');
});

test('the pull requests merged since the newest release are asked from GitHub', () => {
  const calls = [];
  const run = (...args) => { calls.push(args); return args[0] === 'release' ? '2026-12-20T10:00:00Z\n' : '[{"number":1,"title":"fix: a"}]'; };
  assert.equal(lastRelease(run), '2026-12-20T10:00:00Z');
  assert.deepEqual(mergedSince('2026-12-20T10:00:00Z', run), [{ number: 1, title: 'fix: a' }]);
  assert.ok(calls[1].includes('merged:>2026-12-20T10:00:00Z') && calls[1].includes('main'));
  mergedSince('', run);
  assert.ok(!calls[2].includes('--search'), 'the first release lists every merged pull request');
});
