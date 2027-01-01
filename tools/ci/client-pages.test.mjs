// The browser tests without a server in two jobs (#1013): ui-speed runs the speed tests of Q005 alone and then the first
// half of the others, client-pages the second half, so together they run every test and no speed is measured beside one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const ci = read('.github/workflows/ci.yml');
const config = read('frontend/playwright.config.ts');

/** What is wrong with the two jobs in a text of ci.yml and of playwright.config.ts. */
function gaps(yaml, settings) {
  const jobs = yaml.split(/^jobs:\n/m)[1].split(/^ {2}(?=[\w-]+:\n)/m);
  const command = (name) => jobs.find((job) => job.startsWith(`${name}:\n`))?.match(/^ {8}run: npm run e2e:client(.*)$/m)?.[1];
  return [
    // Nothing else on the line: a filter would leave tests out.
    ...(command('ui-speed') === ' -- --shard=1/2' ? [] : ['ui-speed: first half with the speed tests']),
    ...(command('client-pages') === ' -- --no-deps --project=chromium --shard=2/2' ? [] : ['client-pages: second half']),
    ...(/name: 'speed', testMatch: SPEED, fullyParallel: false, workers: 1,/.test(settings) ? [] : ['the speed tests share the processor']),
    ...(/name: 'chromium', testIgnore: \[SPEED, \.\.\.WITH_SERVER\], dependencies: \['speed'\],/.test(settings) ? [] : ['the others do not wait for the speed tests']),
  ];
}

test('ui-speed and client-pages together run every browser test without a server, the speed tests alone (#1013)', () => {
  assert.deepEqual(gaps(ci, config), []);
  const broken = (text, from, to) => {
    assert.ok(text.includes(from), from);
    return text.replace(from, to);
  };
  assert.deepEqual(gaps(broken(ci, '--shard=1/2', '--shard=1/3'), config), ['ui-speed: first half with the speed tests']);
  assert.deepEqual(gaps(broken(ci, '-- --shard=1/2', '-- --no-deps --shard=1/2'), config), ['ui-speed: first half with the speed tests']);
  assert.deepEqual(gaps(broken(ci, '--shard=2/2', '--shard=1/2'), config), ['client-pages: second half']);
  assert.deepEqual(gaps(ci, broken(config, 'workers: 1,', 'workers: 4,')), ['the speed tests share the processor']);
  assert.deepEqual(gaps(ci, broken(config, "dependencies: ['speed'], ", '')), ['the others do not wait for the speed tests']);
});
