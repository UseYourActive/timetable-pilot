// #280: the container job starts the client image, Postgres, Keycloak and the trivy scans in the background.
// A background command that fails must still fail the job and show its log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const background = fileURLToPath(new URL('./background.sh', import.meta.url));
const trivy = fileURLToPath(new URL('./trivy-libs.sh', import.meta.url));
const workflow = readFileSync(fileURLToPath(new URL('../../.github/workflows/ci.yml', import.meta.url)), 'utf8');

const run = (dir, args, env = {}) =>
  spawnSync('bash', [background, ...args], {
    env: { ...process.env, BACKGROUND_DIR: dir, ...env },
    encoding: 'utf8',
    timeout: 30000,
  });

test('a background command that succeeds passes the wait and shows its log', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bg-'));
  assert.equal(run(dir, ['start', 'ok', 'bash', '-c', 'sleep 0.3; echo built the client']).status, 0);
  const wait = run(dir, ['wait', 'ok']);
  assert.equal(wait.status, 0, wait.stderr);
  assert.match(wait.stdout, /built the client/);
});

test('a background command that fails makes the wait fail and prints its log', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bg-'));
  run(dir, ['start', 'ok', 'true']);
  run(dir, ['start', 'broken', 'bash', '-c', 'echo "no such service: nosuch"; exit 3']);
  const wait = run(dir, ['wait', 'ok', 'broken']);
  assert.notEqual(wait.status, 0);
  assert.match(wait.stdout, /::error::broken failed in the background \(exit status 3/);
  assert.match(wait.stdout, /no such service: nosuch/);
  assert.match(wait.stderr, /failed in the background: broken$/m);
});

test('an unknown command fails like any other', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bg-'));
  run(dir, ['start', 'missing', 'no-such-command-280']);
  const wait = run(dir, ['wait', 'missing']);
  assert.notEqual(wait.status, 0);
  assert.match(wait.stdout, /missing failed in the background \(exit status 127/);
});

test('a name that was never started fails the wait', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bg-'));
  const wait = run(dir, ['wait', 'never']);
  assert.notEqual(wait.status, 0);
  assert.match(wait.stdout, /never was never started/);
});

test('a command that outlasts the limit fails the wait instead of holding the job', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bg-'));
  run(dir, ['start', 'slow', 'bash', '-c', 'echo still pulling; sleep 20']);
  const started = Date.now();
  const wait = run(dir, ['wait', 'slow'], { BACKGROUND_TIMEOUT: '2' });
  assert.notEqual(wait.status, 0);
  assert.ok(Date.now() - started < 10000);
  assert.match(wait.stdout, /slow failed in the background \(exit status timeout/);
  assert.match(wait.stdout, /still pulling/);
});

test('the trivy scan fails when a directory to scan is missing, instead of scanning nothing', () => {
  const scan = spawnSync('bash', [trivy, join(tmpdir(), 'no-such-lib-280')], {
    env: { ...process.env, TRIVY_CACHE: mkdtempSync(join(tmpdir(), 'trivy-')) },
    encoding: 'utf8',
  });
  assert.notEqual(scan.status, 0);
  assert.match(scan.stderr, /is no directory; nothing was scanned/);
});

test('the container job keeps every check of the trivy-action steps and waits for every background step', () => {
  const job = workflow.slice(workflow.indexOf('\n  container:'), workflow.indexOf('\n  monitoring:'));
  const script = readFileSync(trivy, 'utf8');
  for (const option of ['rootfs', '--scanners vuln', '--severity HIGH,CRITICAL', '--ignore-unfixed', '--exit-code 1']) {
    assert.ok(script.includes(option), option);
  }
  assert.match(job, /trivy-libs\.sh timetable-app\/target\/quarkus-app\/lib timetable-auth\/target\/quarkus-app\/lib/);
  const started = [...job.matchAll(/background\.sh start (\S+)/g)].map((m) => m[1]);
  const waited = [...job.matchAll(/background\.sh wait ([^\n]+)/g)].flatMap((m) => m[1].trim().split(/\s+/));
  assert.ok(started.length >= 4, started.join(' '));
  assert.deepEqual([...started].sort(), [...waited].sort());
  assert.match(job, /docker compose up -d --build --wait --wait-timeout 300/);
  assert.match(job, /smoke\.ps1 -Env stack -Persist/);
  assert.match(job, /background\.sh start maven \.\/mvnw -B -ntp -T 1C verify -Dtest=NoUnitTests /);
  assert.match(job, /if: failure\(\)\n\s+run: docker compose logs/);
  assert.match(job, /if: always\(\)\n\s+run: docker compose down -v/);
});

test('the monitoring job runs every check container had of the profile and waits for every background step (#432)', () => {
  const job = workflow.slice(workflow.indexOf('\n  monitoring:'), workflow.indexOf('\n  e2e:'));
  const started = [...job.matchAll(/background\.sh start (\S+)/g)].map((m) => m[1]);
  const waited = [...job.matchAll(/background\.sh wait ([^\n]+)/g)].flatMap((m) => m[1].trim().split(/\s+/));
  assert.ok(started.length >= 4, started.join(' '));
  assert.deepEqual([...started].sort(), [...waited].sort());
  assert.match(job, /TRACING_OFF: 'false'\n\s+run: docker compose --profile monitoring up -d --wait --wait-timeout 180\n/);
  assert.match(job, /TRACING_OFF: 'false'\n\s+run: \.\/scripts\/smoke\.ps1 -Monitoring\n/);
  assert.match(job, /if: failure\(\)\n\s+run: docker compose --profile monitoring logs/);
  assert.match(job, /if: always\(\)\n\s+run: docker compose --profile monitoring down -v/);
  assert.match(job, /cache: maven\n[\s\S]*cache-read-only: true\n/, 'it runs no tests, so it must not save the Maven cache');
});

test('CI asks for the health of a starting container every second, with the checks of compose.yaml unchanged (#432)', () => {
  const override = readFileSync(new URL('../../compose.ci.yaml', import.meta.url), 'utf8').replace(/^#.*$/gm, '');
  // Only how often is asked and how Keycloak compiles: no other test, no longer limit, no other image or setting.
  assert.equal(override.replace(/\n+/g, '\n').trim(), [
    'x-ask-every-second: &ask-every-second',
    '  start_period: 60s',
    '  start_interval: 1s',
    'services:',
    '  db: { healthcheck: *ask-every-second }',
    '  keycloak-db: { healthcheck: *ask-every-second }',
    '  keycloak:',
    '    healthcheck: *ask-every-second',
    "    environment: { JAVA_OPTS_APPEND: '-XX:TieredStopAtLevel=1' }",
    '  server: { healthcheck: *ask-every-second }',
    '  export: { healthcheck: *ask-every-second }',
    '  auth: { healthcheck: *ask-every-second }',
    '  client: { healthcheck: *ask-every-second }',
  ].join('\n'));
  for (const job of ['container', 'monitoring']) {
    const text = workflow.slice(workflow.indexOf(`\n  ${job}:`)).split(/\n    steps:/)[0];
    assert.match(text, /COMPOSE_FILE: compose\.yaml:compose\.override\.yaml:compose\.ci\.yaml\n?/, job);
  }
});

test('until returns once the log holds every text while the command still runs, and keeps its exit status for wait', () => {
  const dir = mkdtempSync(join(tmpdir(), 'background-'));
  run(dir, ['start', 'build', 'bash', '-c', 'echo "(merge) @ app"; sleep 1; echo "(merge) @ auth"; sleep 4; echo tests failed; exit 3']);
  const until = run(dir, ['until', 'build', '(merge) @ app', '(merge) @ auth']);
  assert.equal(until.status, 0, until.stdout + until.stderr);
  assert.equal(existsSync(join(dir, 'build.status')), false, 'the command was still running');
  assert.notEqual(run(dir, ['wait', 'build']).status, 0, 'its later failure is seen');
});

test('until fails with the log when the command failed, never started or takes too long, and goes on when it ended well', () => {
  const dir = mkdtempSync(join(tmpdir(), 'background-'));
  run(dir, ['start', 'broken', 'bash', '-c', 'echo packaged; echo compile error; exit 1']);
  run(dir, ['wait', 'broken']);
  const broken = run(dir, ['until', 'broken', 'packaged']);
  assert.notEqual(broken.status, 0);
  assert.match(broken.stdout, /broken failed in the background \(exit status 1\)[\s\S]*compile error/);
  run(dir, ['start', 'fine', 'echo', 'other words']);
  assert.equal(run(dir, ['until', 'fine', 'packaged']).status, 0);
  assert.notEqual(run(dir, ['until', 'nobody', 'packaged']).status, 0);
  run(dir, ['start', 'slow', 'sleep', '6']);
  const slow = run(dir, ['until', 'slow', 'packaged'], { BACKGROUND_TIMEOUT: '1' });
  assert.notEqual(slow.status, 0);
  assert.match(slow.stdout, /slow did not reach 'packaged' within 1 s/);
});
