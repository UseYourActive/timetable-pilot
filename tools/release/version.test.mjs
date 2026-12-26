import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { newest } from './version.mjs';

test('takes the first released section with its text', () => {
  const log = '# Changelog\n\n## [Unreleased]\n\n- later\n\n## [0.2.0] - 2026-12-26\n\n### Added\n- Exams\n\n## [0.1.0] - 2026-12-20\n- First\n';
  assert.deepEqual(newest(log), { version: '0.2.0', notes: '### Added\n- Exams' });
  assert.deepEqual(newest(log.replaceAll('\n', '\r\n')), { version: '0.2.0', notes: '### Added\n- Exams' });
});

test('without a dated version there is no release', () => {
  assert.equal(newest('# Changelog\n\n## [Unreleased]\n- a\n\n## Slice 1\n- b\n'), null);
  assert.equal(newest('## [1.0]\n- a\n'), null);
});

test('CHANGELOG.md keeps a place for unreleased changes', () => {
  assert.match(readFileSync('CHANGELOG.md', 'utf8'), /^## \[Unreleased\]$/m);
});
