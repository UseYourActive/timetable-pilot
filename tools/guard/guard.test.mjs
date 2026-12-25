import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guard, jobs } from './guard.mjs';

const change = (path, before, after, extra = {}) => [{ path, before, after, ...extra }];
const CI = 'on: push\njobs:\n  backend:\n    steps: []\n  ci-ok:\n    steps: []\n';

test('accepts ordinary changes', () => {
  assert.deepEqual(guard(change('src/main/java/A.java', 'a', 'b')), []);
  assert.deepEqual(guard(change('app/pom.xml', '<x.minimum>0.90</x.minimum>', '<x.minimum>0.95</x.minimum>')), []);
  assert.deepEqual(guard(change('.github/workflows/ci.yml', CI, CI.replace('ci-ok', 'docs:\n    steps: []\n  ci-ok'))), []);
});

test('rejects lower or missing thresholds', () => {
  assert.equal(guard(change('app/pom.xml', '<x.minimum>0.90</x.minimum>', '<x.minimum>0.5</x.minimum>')).length, 1);
  assert.equal(guard(change('app/pom.xml', '<pit.threshold>80</pit.threshold>', '')).length, 1);
});

test('rejects removed and skipped tests, accepts moved ones', () => {
  const two = '@Test void a(){}\n@Test void b(){}';
  assert.equal(guard(change('a/src/test/java/T.java', two, null)).length, 1);
  assert.equal(guard(change('a/src/test/java/T.java', two, `@Disabled ${two}`)).length, 1);
  assert.equal(guard(change('f/x.test.ts', "it('a', f)", "it.only('a', f)\nit('b', f)")).length, 1);
  assert.deepEqual(guard([
    ...change('a/src/test/java/T.java', two, null),
    ...change('b/src/test/java/T.java', null, two),
  ]), []);
});

test('rejects weaker CI', () => {
  assert.equal(guard(change('.github/workflows/ci.yml', CI, CI.replace('backend', 'other'))).length, 1);
  assert.equal(guard(change('.github/workflows/ci.yml', CI, `${CI}    continue-on-error: true\n`)).length, 1);
  assert.equal(guard(change('.github/workflows/x.yml', CI, CI, { oldPath: '.github/workflows/ci.yml' })).length, 2);
});

test('protects itself', () => {
  assert.equal(guard(change('tools/guard/guard.mjs', 'a', 'b')).length, 1);
  assert.equal(guard(change('.github/workflows/gate-guard.yml', 'a', null)).length, 1);
});

test('reads job ids', () => assert.deepEqual(jobs(CI), ['backend', 'ci-ok']));
