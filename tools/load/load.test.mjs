import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brokenScenarios, firstBottleneck, parseArgs, renderReport, resourceQueries, scenarioRows, SCENARIOS } from './load.mjs';

function summary(overrides = {}) {
  const metrics = {};
  for (const s of SCENARIOS) {
    metrics[`http_reqs{scenario:${s}}`] = { values: { count: 100, rate: 12.5 } };
    metrics[`http_req_duration{scenario:${s}}`] = { values: { med: 40, 'p(95)': 180 } };
    metrics[`http_req_failed{scenario:${s}}`] = { values: { rate: 0 } };
  }
  return { metrics: { ...metrics, ...overrides } };
}

test('every scenario gets requests per second, median, 95th percentile and error share', () => {
  const rows = scenarioRows(summary({ 'http_req_duration{scenario:read}': { values: { med: 55, 'p(95)': 2400 } } }));
  assert.deepEqual(rows.map((r) => r.scenario), ['search', 'read', 'calendar', 'login', 'planning']);
  assert.deepEqual(rows[1], { scenario: 'read', requests: 100, perSecond: 12.5, median: 55, p95: 2400, errors: 0 });
});

test('a scenario missing from the k6 summary is an error, not a row of zeros', () => {
  const s = summary();
  delete s.metrics['http_req_failed{scenario:login}'];
  assert.throws(() => scenarioRows(s), /scenario login/);
});

test('the first bottleneck is the resource with the largest share of its limit', () => {
  const top = firstBottleneck([
    { resource: 'server: CPU', value: 0.62 },
    { resource: 'server: heap', value: NaN },
    { resource: 'server: workers', value: 0.91 },
    { resource: 'auth: CPU', value: 0.9 },
  ]);
  assert.equal(top.resource, 'server: workers');
  assert.equal(firstBottleneck([{ resource: 'x', value: NaN }]), null);
});

test('a scenario breaks Q008 at 1 % errors or a 95th percentile above 2 s, planning above 5 s', () => {
  const row = (scenario, p95, errors) => ({ scenario, p95, errors });
  assert.deepEqual(
    brokenScenarios([row('search', 2000, 0.0099), row('read', 2001, 0), row('calendar', 10, 0.01), row('planning', 5000, 0), row('login', 1, 0)]),
    ['read', 'calendar'],
  );
});

test('the report names the machine, each scenario, every resource and the first bottleneck with its number', () => {
  const rows = scenarioRows(summary({ 'http_req_failed{scenario:search}': { values: { rate: 0.025 } } }));
  const report = renderReport({
    machine: { cpus: 4, cpuModel: 'Test CPU', memoryGb: '16.0', os: 'Linux 6' },
    run: { date: '2026-12-28 07:00 UTC', profile: 'ramp', users: 400, step: '1m', seconds: 260, base: 'http://localhost:8088', k6: 'k6 v1' },
    rows,
    resources: [
      { resource: 'server: CPU of the process', value: 0.93, query: 'max_over_time(process_cpu_usage{job="server"}[290s])' },
      { resource: 'auth: heap memory', value: NaN, query: 'q' },
    ],
    limit: 'on',
  });
  assert.match(report, /4 × Test CPU, 16\.0 GB memory, Linux 6/);
  // A bare address becomes a link that the site build rejects as dead.
  assert.match(report, /against `http:\/\/localhost:8088` \(the local containers\)/);
  assert.match(report, /\| search \| 100 \| 12\.5 \| 40 ms \| 180 ms \| 2\.5 % \|/);
  assert.match(report, /\| planning \| 100 \| 12\.5 \| 40 ms \| 180 ms \| 0\.0 % \|/);
  assert.match(report, /\*\*server: CPU of the process\*\* at 93\.0 % .*above the 80\.0 % of Q008/);
  assert.match(report, /\| auth: heap memory \| no data \|/);
  assert.match(report, /Scenarios beyond the limits of Q008: search\./);
  assert.match(report, /Failed-login limit of the authentication service: on\./);
});

test('a run without monitoring says so instead of naming a bottleneck', () => {
  const report = renderReport({
    machine: { cpus: 1, cpuModel: 'c', memoryGb: '1', os: 'o' },
    run: { date: 'd', profile: 'smoke', users: 1, step: '1m', seconds: 10, base: 'b', k6: 'k' },
    rows: scenarioRows(summary()),
    resources: [{ resource: 'server: CPU', value: NaN, query: 'q' }],
    limit: 'on',
  });
  assert.match(report, /Prometheus gave no number/);
  assert.match(report, /Every scenario stayed within the limits of Q008/);
});

test('Prometheus is asked for CPU, heap, workers and garbage collection of server, auth and export', () => {
  const queries = resourceQueries(250);
  for (const job of ['server', 'auth', 'export']) {
    for (const metric of ['process_cpu_usage', 'jvm_memory_used_bytes', 'worker_pool_ratio', 'jvm_gc_overhead']) {
      assert.ok(queries.some((q) => q.job === job && q.query.includes(metric) && q.query.includes(`job="${job}"`)), `${job} ${metric}`);
    }
  }
  assert.ok(queries.every((q) => q.query.includes('[250s')));
  assert.ok(resourceQueries(5).every((q) => q.query.includes('[30s')), 'at least two scrapes');
});

test('options: ramp is the default, smoke and a number of users can be chosen', () => {
  assert.equal(parseArgs([]).profile, 'ramp');
  const args = parseArgs(['--profile', 'smoke', '--users', '50', '--step', '30s']);
  assert.deepEqual([args.profile, args.users, args.step], ['smoke', 50, '30s']);
  assert.throws(() => parseArgs(['--profile', 'soak']), /ramp or smoke/);
  assert.throws(() => parseArgs(['--users', '0']), /above 0/);
  assert.throws(() => parseArgs(['--limit', 'off']), /unknown option/);
});

test('the failed-login limit is never switched off for the test', () => {
  for (const file of ['load.mjs', 'scenarios.js', '../../.github/workflows/load.yml']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /TIMETABLE_AUTH_LIMIT_[A-Z_]+\s*[:=]/, file);
    assert.doesNotMatch(text, /limit\.max-per/, file);
  }
});

test('k6 keeps one sub-metric per scenario, which the report reads', () => {
  const script = readFileSync(new URL('scenarios.js', import.meta.url), 'utf8');
  assert.match(script, /export const SCENARIOS = \['search', 'read', 'calendar', 'login', 'planning'\]/);
  for (const name of ['http_reqs', 'http_req_duration', 'http_req_failed']) assert.match(script, new RegExp(`\\\`${name}\\{scenario:\\$\\{name\\}\\}\\\``));
  assert.match(script, /'med'/);
  assert.match(script, /'p\(95\)'/);
});

// Evaluates scenarios.js outside k6: its two k6 imports are replaced by stubs, __ENV is the given profile.
async function k6Options(env) {
  const source = readFileSync(new URL('scenarios.js', import.meta.url), 'utf8')
    .replace("import http from 'k6/http';", 'const http = {};')
    .replace("import { check, sleep } from 'k6';", 'const check = () => true; const sleep = () => {};');
  globalThis.__ENV = env;
  try {
    const module = await import(`data:text/javascript;base64,${Buffer.from(`${source}\n// ${Math.random()}`).toString('base64')}`);
    return module.options;
  } finally {
    delete globalThis.__ENV;
  }
}

test('a smoke run fails on any failed check of a scenario, so a renamed field of an answer turns CI red', async () => {
  const { thresholds, scenarios } = await k6Options({ PROFILE: 'smoke' });
  for (const name of SCENARIOS) {
    assert.equal(scenarios[name].exec, name);
    assert.deepEqual(thresholds[`checks{scenario:${name}}`], ['rate==1'], name);
    assert.deepEqual(thresholds[`http_req_failed{scenario:${name}}`], ['rate==0'], name);
  }
  const ramp = await k6Options({ PROFILE: 'ramp', USERS: '40', STEP: '30s' });
  assert.deepEqual(ramp.thresholds['http_req_failed{scenario:read}'], ['rate<0.01']);
  assert.equal(ramp.scenarios.search.executor, 'ramping-vus');
});
