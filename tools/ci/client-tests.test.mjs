// The client tests in parts (#1012): together the client-tests jobs of ci.yml run every test file exactly once, they
// differ only in their number, and the coverage of each part reaches the SonarQube analysis.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JOBS } from './unreliable.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const ci = read('.github/workflows/ci.yml');
const pom = read('frontend/pom.xml');
const CHECKS = ['npm run typecheck', 'npm run lint', 'npm run build'];

/** What is wrong with the client jobs in a text of ci.yml and of frontend/pom.xml. */
function gaps(yaml, xml) {
  const jobs = yaml.split(/^jobs:\n/m)[1].split(/^ {2}(?=[\w-]+:\n)/m);
  const parts = jobs.filter((job) => /^client-tests-\d+:\n/.test(job));
  const count = parts.length;
  const block = (name) => jobs.find((job) => job.startsWith(`${name}:\n`)) ?? '';
  const waits = block('backend').match(/run: tools\/ci\/wait-artifact\.sh (.*)/)?.[1] ?? '';
  const reports = xml.match(/<sonar\.javascript\.lcov\.reportPaths>(.*)</)?.[1].split(',') ?? [];
  // Without comments and with its number taken out, every part has the same text.
  const plain = (job, n) => job.replace(/^ *#.*\n/gm, '').replaceAll(`client-tests-${n}`, 'client-tests-N')
    .replaceAll(`client-coverage-${n}`, 'client-coverage-N').replace(`--shard=${n}/${count} `, '--shard=N ');
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  return [
    ...(count > 1 ? [] : ['no parts']),
    ...numbers.flatMap((n) => {
      const job = block(`client-tests-${n}`);
      return [
        ...(job.includes(`run: npm run coverage -- --shard=${n}/${count} `) ? [] : [`${n}: shard`]),
        ...(plain(job, n) === plain(block('client-tests-1'), 1) ? [] : [`${n}: differs`]),
        ...(waits.includes(`client-coverage-${n} client-tests-${n}`) ? [] : [`${n}: backend does not wait`]),
        ...(reports.includes(`coverage/client-coverage-${n}/lcov.info`) ? [] : [`${n}: not analysed`]),
      ];
    }),
    ...(reports.length === count ? [] : ['the analysis reads another number of reports']),
    ...(block('backend').includes('with: { pattern: client-coverage-*, path: frontend/coverage }') ? [] : ['no download']),
    ...CHECKS.filter((check) => !block('frontend').includes(`- run: ${check}\n`)),
  ];
}

test('the client-tests jobs run every part once and the analysis reads the coverage of each (#1012)', () => {
  assert.deepEqual(gaps(ci, pom), []);
  const broken = (from, to) => {
    assert.ok(ci.includes(from), from);
    return gaps(ci.replace(from, to), pom);
  };
  assert.deepEqual(broken('--shard=2/3', '--shard=1/3'), ['2: shard', '2: differs']);
  assert.ok(broken('--shard=3/3', '--shard=3/4').includes('3: shard'));
  assert.deepEqual(broken('client-coverage-3 client-tests-3 ', ''), ['3: backend does not wait']);
  assert.deepEqual(broken('pattern: client-coverage-*', 'name: client-coverage-1'), ['no download']);
  const [before, after] = ci.split(/^(?= {2}frontend:\n)/m);
  for (const check of CHECKS) assert.deepEqual(gaps(before + after.replace(`- run: ${check}\n`, '- run: npm --version\n'), pom), [check]);
  assert.deepEqual(gaps(ci, pom.replace(',coverage/client-coverage-3/lcov.info', '')), ['3: not analysed', 'the analysis reads another number of reports']);
});

test('the results of every part are searched for unreliable tests (#327)', () => {
  const parts = [...ci.matchAll(/name: test-results-(client-tests-\d+),/g)].map((m) => m[1]);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.filter((name) => !JOBS.includes(name)), []);
});
