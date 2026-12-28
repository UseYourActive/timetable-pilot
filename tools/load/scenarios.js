// Load test of the running stack with k6 (#320, Q008). Started by tools/load/load.mjs, which prepares a published
// timetable and passes its address; by hand:
//   k6 run -e BASE_URL=http://localhost:8088 -e TIMETABLE_ID=<published id> -e PROFILE=smoke tools/load/scenarios.js
// Every request goes through the web client's proxy, like a browser's. Five scenarios run at the same time:
//   search    public search: filter values, then the sheets of one group and a free text (SearchPage)
//   read      reading a timetable: its status and all its sheets
//   calendar  one group's calendar file, as a calendar app subscribes to it
//   login     a right password through the authentication service (its failed-login limit stays on)
//   planning  one planner plans the sample again while the others read
// PROFILE=smoke runs each scenario once with one user (CI, contract check); PROFILE=ramp grows the readers up to
// USERS (default 200) in four steps, so the first limit shows in the report.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = (__ENV.BASE_URL || 'http://localhost:8088').replace(/\/$/, '');
const PROFILE = __ENV.PROFILE || 'smoke';
const USERS = Number(__ENV.USERS || 200);
const STEP = __ENV.STEP || '1m';
export const SCENARIOS = ['search', 'read', 'calendar', 'login', 'planning'];

function readers(share) {
  if (PROFILE === 'smoke') return { executor: 'per-vu-iterations', vus: 1, iterations: 1, maxDuration: '2m' };
  const top = Math.max(1, Math.round(USERS * share));
  return {
    executor: 'ramping-vus',
    startVUs: 1,
    stages: [0.1, 0.25, 0.5, 1].map((part) => ({ target: Math.max(1, Math.round(top * part)), duration: STEP }))
      .concat([{ target: 0, duration: '20s' }]),
    gracefulRampDown: '10s',
  };
}

function steady(vus) {
  if (PROFILE === 'smoke') return { executor: 'per-vu-iterations', vus: 1, iterations: 1, maxDuration: '3m' };
  return { executor: 'constant-vus', vus, duration: `${4 * parseInt(STEP, 10)}${STEP.replace(/[0-9]/g, '')}` };
}

const scenarios = {
  search: { ...readers(0.5), exec: 'search' },
  read: { ...readers(0.3), exec: 'read' },
  calendar: { ...readers(0.2), exec: 'calendar' },
  login: { ...steady(2), exec: 'login' },
  planning: { ...steady(1), exec: 'planning' },
};

const thresholds = {};
for (const name of SCENARIOS) {
  // Thresholds on the scenario tag make k6 keep a sub-metric per scenario for the report. The limits are those of
  // Q008; a smoke run fails on any error and on any failed check, so a changed contract turns the CI job red, also
  // when only a field of an answer changed and the status stayed 200 (k6 exits 0 on failed checks without this).
  thresholds[`http_reqs{scenario:${name}}`] = ['count>0'];
  thresholds[`http_req_duration{scenario:${name}}`] = name === 'planning' ? ['p(95)<5000'] : ['p(95)<2000'];
  thresholds[`http_req_failed{scenario:${name}}`] = [PROFILE === 'smoke' ? 'rate==0' : 'rate<0.01'];
  if (PROFILE === 'smoke') thresholds[`checks{scenario:${name}}`] = ['rate==1'];
}

export const options = {
  scenarios,
  thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)'],
  discardResponseBodies: false,
  // The machine and the run are written into the report by load.mjs; k6 itself reports nothing to any service.
  noUsageReport: true,
};

function json(response) {
  try {
    return response.json();
  } catch (e) {
    return null;
  }
}

export function setup() {
  const id = __ENV.TIMETABLE_ID;
  if (!id) throw new Error('TIMETABLE_ID is missing: start the test with node tools/load/load.mjs');
  const filters = json(http.get(`${BASE}/api/timetables/${id}/filters`, { tags: { scenario: 'setup' } }));
  const calendars = json(http.get(`${BASE}/api/timetables/${id}/calendars`, { tags: { scenario: 'setup' } })) || [];
  const groups = (filters && filters.groups) || [];
  const specialties = (filters && filters.specialties) || [];
  return {
    id,
    groups: groups.length ? groups : ['1'],
    specialties,
    calendarKeys: calendars.filter((c) => c.kind === 'GROUP').map((c) => c.key),
  };
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function think() {
  if (PROFILE !== 'smoke') sleep(1 + Math.random() * 2);
}

export function search(data) {
  const filters = http.get(`${BASE}/api/timetables/${data.id}/filters`);
  check(filters, {
    'search: filter values 200': (r) => r.status === 200 && Array.isArray((json(r) || {}).groups) && Array.isArray(json(r).specialties),
  });
  const group = pick(data.groups);
  const specialty = data.specialties.length ? `&specialty=${encodeURIComponent(pick(data.specialties))}` : '';
  const sheets = http.get(`${BASE}/api/timetables/${data.id}/sheets?group=${encodeURIComponent(group)}${specialty}`);
  check(sheets, { 'search: sheets of a group 200': (r) => r.status === 200 && Array.isArray(json(r)) });
  const text = http.get(`${BASE}/api/timetables/${data.id}/sheets?q=${encodeURIComponent('лекция')}`);
  check(text, { 'search: free text 200': (r) => r.status === 200 });
  think();
}

export function read(data) {
  const status = http.get(`${BASE}/api/timetables/${data.id}`);
  check(status, { 'read: status 200': (r) => r.status === 200 && json(r) !== null && json(r).id === data.id });
  const sheets = http.get(`${BASE}/api/timetables/${data.id}/sheets`);
  check(sheets, { 'read: all sheets 200': (r) => r.status === 200 && (json(r) || []).length > 0 });
  think();
}

export function calendar(data) {
  if (!data.calendarKeys.length) throw new Error('the timetable has no calendar files of groups');
  const file = http.get(`${BASE}/api/calendars/${pick(data.calendarKeys)}`);
  check(file, { 'calendar: an iCalendar file': (r) => r.status === 200 && String(r.body).startsWith('BEGIN:VCALENDAR') });
  think();
}

function logIn() {
  const response = http.post(
    `${BASE}/auth/login`,
    JSON.stringify({ username: __ENV.STAFF_USER || 'staff.dev', password: __ENV.STAFF_PASSWORD || 'dev-staff-password' }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'login' } },
  );
  return response;
}

export function login() {
  const response = logIn();
  check(response, { 'login: a token': (r) => r.status === 200 && Boolean((json(r) || {}).accessToken) });
  think();
}

export function planning(data) {
  const session = json(logIn());
  const token = session && session.accessToken;
  check(token, { 'planning: staff token': (t) => Boolean(t) });
  if (!token) return;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const source = json(http.get(`${BASE}/api/timetables/${data.id}`, { headers }));
  check(source, { 'planning: dataset of the timetable': (t) => Boolean(t && t.datasetId) });
  const body = JSON.stringify({ datasetId: source && source.datasetId, timeLimitSeconds: Number(__ENV.PLAN_SECONDS || 10) });
  const started = http.post(`${BASE}/api/timetables`, body, { headers });
  const run = json(started);
  check(started, { 'planning: started 202': (r) => r.status === 202 && Boolean(run && run.id) });
  if (!run || !run.id) return;
  let state = run.status;
  for (let i = 0; i < 90 && !['SOLVED', 'FAILED'].includes(state); i++) {
    sleep(2);
    state = (json(http.get(`${BASE}/api/timetables/${run.id}`, { headers })) || {}).status;
  }
  check(state, { 'planning: solved': (s) => s === 'SOLVED' });
}

export function handleSummary(data) {
  return { [__ENV.SUMMARY || 'summary.json']: JSON.stringify(data, null, 1) };
}
