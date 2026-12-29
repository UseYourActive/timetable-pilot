import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DASHBOARDS, DIR, render } from './build-dashboards.mjs';
import { check, documentedNames, emptyPanels, loadDashboards, metricsOf, namesOfExposition, runnable } from './dashboards.mjs';

const EXPOSITION = `# HELP http_server_requests_seconds_count
http_server_requests_seconds_count{method="GET",status="200",uri="/api/time-grid"} 3.0
http_server_requests_seconds_sum{method="GET",status="200",uri="/api/time-grid"} 0.1
http_server_requests_seconds_max{method="GET",status="200",uri="/api/time-grid"} 0.05
jvm_memory_used_bytes{area="heap",id="G1 Eden Space"} 1.0E7
jvm_memory_max_bytes{area="heap",id="G1 Eden Space"} -1.0
up 1
`;
const CONCEPTS = readFileSync(new URL('../../docs/architecture/08-concepts.md', import.meta.url), 'utf8');
const published = () => new Set([...namesOfExposition(EXPOSITION), ...documentedNames(CONCEPTS)]);

const one = (panel) => [{ file: 'x.json', dashboard: { uid: 'x', title: 'X', panels: [{ id: 1, title: 'T', description: 'Why?', fieldConfig: { defaults: { unit: 's' } }, datasource: { uid: 'prometheus' }, ...panel }] } }];

test('metricsOf reads metric names, not functions, labels, ranges or keywords', () => {
  assert.deepEqual(metricsOf('sum by (job) (rate(http_server_requests_seconds_count{status=~"5.."}[$__rate_interval])) or on() vector(0)'), ['http_server_requests_seconds_count']);
  assert.deepEqual(metricsOf('sum by (kind) (a_sum) / sum by (kind) (a_count)'), ['a_sum', 'a_count']);
  assert.deepEqual(metricsOf('topk(5, max by (job, uri) (x_max)) offset 5m'), ['x_max']);
  assert.deepEqual(metricsOf('up{job="server"} == 1e3'), ['up']);
});

test('the names of a /q/metrics answer and of the documented meters', () => {
  assert.ok(namesOfExposition(EXPOSITION).has('jvm_memory_used_bytes'));
  assert.ok(!namesOfExposition(EXPOSITION).has('HELP'));
  const documented = documentedNames(CONCEPTS);
  for (const n of ['timetable_planning_runs_total', 'timetable_planning_duration_seconds_count', 'timetable_export_failures_total', 'timetable_login_total', 'pg_database_size_bytes', 'keycloak_user_events_total']) {
    assert.ok(documented.has(n), n);
  }
});

test('the check finds a panel that asks for a metric the application does not publish', () => {
  const problems = check(one({ targets: [{ refId: 'A', expr: 'rate(timetable_planning_runs_totl[5m])' }] }), published());
  assert.deepEqual(problems, ['x.json: panel 1 "T" asks for timetable_planning_runs_totl, which the application does not publish']);
});

test('the check finds a panel without title, unit or description, or with an unknown data source', () => {
  const problems = check(one({ title: '', description: ' ', fieldConfig: { defaults: {} }, datasource: { uid: 'other' }, targets: [{ refId: 'A', expr: 'up' }] }), published());
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.match(problems.join('\n'), /no title[\s\S]*no description[\s\S]*no unit[\s\S]*not provisioned/);
});

test('the dashboards in the repository pass the check against the names of /q/metrics', () => {
  const dashboards = loadDashboards();
  assert.deepEqual(dashboards.map((d) => d.dashboard.uid).sort(), ['timetable-databases', 'timetable-export-login', 'timetable-overview', 'timetable-planning']);
  assert.deepEqual(check(dashboards, published()), []);
});

test('the dashboard files are what build-dashboards.mjs writes', () => {
  for (const [file, d] of Object.entries(DASHBOARDS)) assert.equal(readFileSync(join(DIR, file), 'utf8'), render(d), `${file}: run node tools/monitoring/build-dashboards.mjs`);
});

test('emptyPanels reports a query without series or with an error, with the Grafana variables replaced', async () => {
  const asked = [];
  const answers = [{ status: 'success', data: { result: [] } }, { status: 'error', error: 'bad' }];
  const dashboards = one({ targets: [{ refId: 'A', expr: 'rate(up[$__rate_interval])' }, { refId: 'B', expr: 'increase(up[$__range])' }] });
  const problems = await emptyPanels(dashboards, 'http://p', async (url) => (asked.push(decodeURIComponent(url)), answers.shift()));
  assert.deepEqual(asked, ['http://p/api/v1/query?query=rate(up[1m])', 'http://p/api/v1/query?query=increase(up[1h])']);
  assert.deepEqual(problems, ['x.json: panel 1 "T" query A is empty', 'x.json: panel 1 "T" query B fails: bad']);
  assert.equal(runnable('x[$__interval]'), 'x[1m]');
});
