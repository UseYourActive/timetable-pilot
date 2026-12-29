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

function panel(id, { title, description, unit, expr, legend, type = 'timeseries', x, y, w = 12, h = 8, mappings = [], instant = false, format, overrides = [], options, transformations }) {
  const targets = (Array.isArray(expr) ? expr : [expr]).map((e, i) => ({
    refId: String.fromCharCode(65 + i),
    datasource: SOURCE,
    expr: e,
    legendFormat: (Array.isArray(legend) ? legend[i] : legend) ?? '__auto',
    range: !instant,
    instant,
    ...(format && { format }),
  }));
  return {
    id,
    type,
    title,
    description,
    datasource: SOURCE,
    gridPos: { x, y, w, h },
    fieldConfig: { defaults: { unit, mappings }, overrides },
    options: options ?? (type === 'timeseries' ? { legend: { displayMode: 'list', placement: 'bottom', showLegend: true } } : { reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false } }),
    ...(transformations && { transformations }),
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

// The ten queries of the timetable database with the longest mean time (#316). The text carries $1 instead of values.
const TEXT = 'max by (queryid, query) (pg_stat_statements_query_id{job="db"})';
const CALLS = 'sum by (queryid) (pg_stat_statements_calls_total{datname="timetable"})';
const SLOWEST = `topk(10, sum by (queryid) (pg_stat_statements_seconds_total{datname="timetable"}) / ${CALLS})`;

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
  'databases.json': dashboard('timetable-databases', 'Timetable: databases and login', 'Is a database or Keycloak the cause? Size, connections, slowest queries and the numbers of Keycloak (#316).', [
    { title: 'Databases and Keycloak up', description: 'Do both databases answer their exporter and does Keycloak answer Prometheus right now (1 up, 0 down)?', unit: 'none', type: 'stat', expr: ['pg_up', 'up{job="keycloak"}'], legend: ['{{job}}', '{{job}}'], mappings: UP, x: 0, y: 0, w: 24, h: 4 },
    { title: 'Database size', description: 'How large are the timetable database and the database of Keycloak, and do they grow?', unit: 'bytes', expr: 'pg_database_size_bytes{datname=~"timetable|keycloak"}', legend: '{{datname}}', x: 0, y: 4, w: 8 },
    { title: 'Free disk', description: 'How much of the disk that holds the databases is free? At 0 they stop writing.', unit: 'percentunit', expr: 'disk_free_bytes{job="server"} / disk_total_bytes{job="server"}', legend: 'free', x: 8, y: 4, w: 8 },
    { title: 'Connections', description: 'How many connections does each database have, against the number PostgreSQL allows?', unit: 'short', expr: ['pg_stat_database_numbackends{datname=~"timetable|keycloak"}', 'min(pg_settings_max_connections)'], legend: ['{{datname}}', 'allowed'], x: 16, y: 4, w: 8 },
    {
      title: 'Ten slowest queries of the timetable database', description: 'Which ten queries take longest on average per call since the statistics began, and how often do they run? $1 stands for a value.', unit: 's', type: 'table', format: 'table', instant: true,
      expr: [`${SLOWEST} * on (queryid) group_left (query) ${TEXT}`, `(${CALLS} * on (queryid) group_left (query) ${TEXT}) and on (queryid) ${SLOWEST}`],
      transformations: [{ id: 'merge', options: {} }, { id: 'organize', options: { excludeByName: { Time: true, queryid: true }, indexByName: { query: 0, 'Value #A': 1, 'Value #B': 2 }, renameByName: { query: 'Query', 'Value #A': 'Mean time', 'Value #B': 'Calls' } } }],
      overrides: [{ matcher: { id: 'byName', options: 'Calls' }, properties: [{ id: 'unit', value: 'short' }, { id: 'custom.width', value: 110 }] }, { matcher: { id: 'byName', options: 'Mean time' }, properties: [{ id: 'custom.width', value: 130 }] }],
      options: { showHeader: true, cellHeight: 'sm', sortBy: [{ displayName: 'Mean time', desc: true }] }, x: 0, y: 12, w: 24, h: 13,
    },
    { title: 'Average answer time of Keycloak', description: 'How long does Keycloak take on average for one answer?', unit: 's', expr: 'sum(rate(http_server_requests_seconds_sum{job="keycloak",uri!="/metrics"}[$__rate_interval])) / (sum(rate(http_server_requests_seconds_count{job="keycloak",uri!="/metrics"}[$__rate_interval])) > 0) or on() vector(0)', legend: 'keycloak', x: 0, y: 25 },
    { title: 'Server errors of Keycloak per second', description: 'How many answers of Keycloak per second end with a 5xx status? 0 is healthy.', unit: 'reqps', expr: 'sum(rate(http_server_requests_seconds_count{job="keycloak",status=~"5.."}[$__rate_interval])) or on() vector(0)', legend: 'keycloak', x: 12, y: 25 },
    { title: 'Logins in Keycloak', description: 'How many logins, token refreshes and logouts did Keycloak answer since its start, and with which error?', unit: 'short', type: 'bargauge', expr: 'sum by (event, error) (keycloak_user_events_total) or on() vector(0)', legend: '{{event}} {{error}}', instant: true, x: 0, y: 33, w: 8 },
    { title: 'Database connections of Keycloak', description: 'Does Keycloak wait for its database? In use, free, and requests waiting for a connection.', unit: 'short', expr: ['agroal_active_count{job="keycloak"}', 'agroal_available_count{job="keycloak"}', 'agroal_awaiting_count{job="keycloak"}'], legend: ['in use', 'free', 'waiting'], x: 8, y: 33, w: 8 },
    { title: 'Heap memory of Keycloak', description: 'How much Java heap does Keycloak use, against the largest heap it may grow to?', unit: 'bytes', expr: ['sum(jvm_memory_used_bytes{job="keycloak",area="heap"})', 'max(jvm_memory_max_bytes{job="keycloak",area="heap"})'], legend: ['used', 'max'], x: 16, y: 33, w: 8 },
  ]),
};

export const render = (d) => `${JSON.stringify(d, null, 2)}\n`;

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(DIR, { recursive: true });
  for (const [file, d] of Object.entries(DASHBOARDS)) writeFileSync(join(DIR, file), render(d));
  console.log(`wrote ${Object.keys(DASHBOARDS).length} dashboards to ${DIR}`);
}
