#!/usr/bin/env node
// Writes the Grafana dashboards of #313 to monitoring/grafana/dashboards/*.json. The JSON files are what
// Grafana loads at start (provisioning); this file is their source, so a change is made here and the
// files are written again with `node tools/monitoring/build-dashboards.mjs`. The test
// tools/monitoring/dashboards.test.mjs fails when the files differ from what this writes.
// Every panel answers one question, written as its description. Counters are shown since the start of
// the service: they appear at their first event, so increase() over a range would miss that event.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIR = join(dirname(fileURLToPath(import.meta.url)), '../../monitoring/grafana/dashboards');
const SOURCE = { type: 'prometheus', uid: 'prometheus' };

function panel(id, { title, description, unit, expr, legend, type = 'timeseries', x, y, w = 12, h = 8, mappings = [], instant = false }) {
  const targets = (Array.isArray(expr) ? expr : [expr]).map((e, i) => ({
    refId: String.fromCharCode(65 + i),
    datasource: SOURCE,
    expr: e,
    legendFormat: (Array.isArray(legend) ? legend[i] : legend) ?? '__auto',
    range: !instant,
    instant,
  }));
  return {
    id,
    type,
    title,
    description,
    datasource: SOURCE,
    gridPos: { x, y, w, h },
    fieldConfig: { defaults: { unit, mappings }, overrides: [] },
    options: type === 'timeseries' ? { legend: { displayMode: 'list', placement: 'bottom', showLegend: true } } : { reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false } },
    targets,
  };
}

function dashboard(uid, title, description, panels) {
  return {
    uid,
    title,
    description,
    tags: ['timetable'],
    editable: false,
    schemaVersion: 39,
    version: 1,
    refresh: '30s',
    time: { from: 'now-6h', to: 'now' },
    timepicker: {},
    templating: { list: [] },
    annotations: { list: [] },
    panels: panels.map((p, i) => panel(i + 1, p)),
  };
}

const UP = [
  { type: 'value', options: { 0: { text: 'down', color: 'red', index: 0 }, 1: { text: 'up', color: 'green', index: 1 } } },
];

export const DASHBOARDS = {
  'overview.json': dashboard('timetable-overview', 'Timetable: overview', 'Is the application healthy? Services, requests, errors, slow answers and memory (#313).', [
    { title: 'Services up', description: 'Which service answers Prometheus right now (1 up, 0 down)?', unit: 'none', type: 'stat', expr: 'up{job=~"server|export|auth"}', legend: '{{job}}', mappings: UP, x: 0, y: 0, w: 24, h: 4 },
    { title: 'Requests per second', description: 'How many HTTP requests does each service answer per second?', unit: 'reqps', expr: 'sum by (job) (rate(http_server_requests_seconds_count[$__rate_interval]))', legend: '{{job}}', x: 0, y: 4 },
    { title: 'Server errors per second', description: 'How many answers per second end with a 5xx status? 0 is healthy.', unit: 'reqps', expr: 'sum by (job) (rate(http_server_requests_seconds_count{status=~"5.."}[$__rate_interval])) or on() vector(0)', legend: '{{job}}', x: 12, y: 4 },
    { title: 'Slowest answers', description: 'Which five addresses took longest for one answer in the last two minutes?', unit: 's', expr: 'topk(5, max by (job, method, uri) (http_server_requests_seconds_max))', legend: '{{job}} {{method}} {{uri}}', x: 0, y: 12 },
    { title: 'Heap memory used', description: 'How much Java heap does each service use, against the largest heap pool it may grow to?', unit: 'bytes', expr: ['sum by (job) (jvm_memory_used_bytes{area="heap"})', 'max by (job) (jvm_memory_max_bytes{area="heap"})'], legend: ['{{job}} used', '{{job}} max'], x: 12, y: 12 },
  ]),
  'planning.json': dashboard('timetable-planning', 'Timetable: planning', 'How did the last planning runs go? Runs, duration and score, timetables and exams apart (#313).', [
    { title: 'Runs since the server start', description: 'How many timetable and exam runs started, finished, were stopped or failed since the server started?', unit: 'short', type: 'bargauge', expr: 'sum by (kind, event) (timetable_planning_runs_total)', legend: '{{kind}} {{event}}', instant: true, x: 0, y: 0 },
    { title: 'Average run duration', description: 'How long does a timetable or exam run take on average from start to end, by outcome?', unit: 's', expr: 'sum by (kind, outcome) (timetable_planning_duration_seconds_sum) / sum by (kind, outcome) (timetable_planning_duration_seconds_count)', legend: '{{kind}} {{outcome}}', x: 12, y: 0 },
    { title: 'Score of the last finished run', description: 'What score did the last finished timetable and exam run reach per level over time? 0 is best, below is worse.', unit: 'none', expr: 'timetable_planning_score', legend: '{{kind}} {{level}}', x: 0, y: 8, w: 24 },
    { title: 'Imports since the server start', description: 'How many perfokarta imports were accepted or rejected, and how many rows came with a warning?', unit: 'short', type: 'bargauge', expr: ['sum by (outcome) (timetable_import_total) or on() vector(0)', 'sum(timetable_import_rejected_rows_total) or on() vector(0)'], legend: ['{{outcome}}', 'rows with a warning'], instant: true, x: 0, y: 16, w: 24 },
  ]),
  'export-login.json': dashboard('timetable-export-login', 'Timetable: export and login', 'Do exports keep up and do logins work? Waiting events, failures and blocked logins (#313).', [
    { title: 'Oldest waiting export event', description: 'How long has the oldest result waited for its export? 0 means nothing waits.', unit: 's', expr: 'timetable_export_oldest_waiting_seconds', legend: 'oldest waiting', x: 0, y: 0 },
    { title: 'Average export duration', description: 'How long does building and storing the files of one format take on average?', unit: 's', expr: 'sum by (format) (timetable_export_duration_seconds_sum) / sum by (format) (timetable_export_duration_seconds_count)', legend: '{{format}}', x: 12, y: 0 },
    { title: 'Exports since the export service start', description: 'How many exports per format succeeded or failed since the export service started?', unit: 'short', type: 'bargauge', expr: 'sum by (format, outcome) (timetable_export_duration_seconds_count)', legend: '{{format}} {{outcome}}', instant: true, x: 0, y: 8 },
    { title: 'Failed exports', description: 'How many exports failed and were rolled back since the export service started? 0 is healthy.', unit: 'short', type: 'stat', expr: 'sum(timetable_export_failures_total) or on() vector(0)', legend: 'failed', instant: true, x: 12, y: 8 },
    { title: 'Login attempts by outcome', description: 'How many logins succeeded, failed, were blocked or found Keycloak unavailable since the authentication service started?', unit: 'short', type: 'bargauge', expr: 'sum by (outcome) (timetable_login_total) or on() vector(0)', legend: '{{outcome}}', instant: true, x: 0, y: 16 },
    { title: 'Blocked logins', description: 'How many logins did the failed-login limit refuse since the authentication service started?', unit: 'short', type: 'stat', expr: 'sum(timetable_login_total{outcome="blocked"}) or on() vector(0)', legend: 'blocked', instant: true, x: 12, y: 16 },
  ]),
};

export const render = (d) => `${JSON.stringify(d, null, 2)}\n`;

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(DIR, { recursive: true });
  for (const [file, d] of Object.entries(DASHBOARDS)) writeFileSync(join(DIR, file), render(d));
  console.log(`wrote ${Object.keys(DASHBOARDS).length} dashboards to ${DIR}`);
}
