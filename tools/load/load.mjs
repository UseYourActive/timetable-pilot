#!/usr/bin/env node
// Load test of the local containers (#320, Q008). One command, after
// `docker compose --profile monitoring up -d --build --wait`:
//   node tools/load/load.mjs [--profile ramp|smoke] [--users 200] [--step 1m] [--out .run/load]
// It logs in through the web client's proxy as the development user staff.dev, makes sure a published timetable
// with calendar files exists (imports, plans and publishes data/ai-sit.json once otherwise), runs
// tools/load/scenarios.js with k6 (the local binary, or the pinned grafana/k6 image), asks Prometheus what the
// services used during the run, and writes report.md with the machine, every scenario and the first bottleneck.
// The failed-login limit of the authentication service stays as configured: nothing here sets
// TIMETABLE_AUTH_LIMIT_*, and the report shows the limit the container runs with.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
export const K6_IMAGE = 'grafana/k6:1.4.2';
export const SCENARIOS = ['search', 'read', 'calendar', 'login', 'planning'];
// Above this share of its limit a resource counts as used up (Q008).
export const SATURATED = 0.8;

export function parseArgs(argv) {
  const args = { profile: 'ramp', users: 200, step: '1m', out: path.join(ROOT, '.run/load') };
  for (let i = 0; i < argv.length; i++) {
    const [key, value] = [argv[i].replace(/^--/, ''), argv[i + 1]];
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = key === 'users' ? Number(value) : value;
    i++;
  }
  if (!['ramp', 'smoke'].includes(args.profile)) throw new Error(`--profile is ramp or smoke, not ${args.profile}`);
  if (!Number.isInteger(args.users) || args.users < 1) throw new Error('--users is a whole number above 0');
  return args;
}

/** Requests per second, median, 95th percentile and share of errors of each scenario, from the k6 summary. */
export function scenarioRows(summary) {
  const metric = (name, scenario) => summary.metrics?.[`${name}{scenario:${scenario}}`]?.values;
  return SCENARIOS.map((scenario) => {
    const reqs = metric('http_reqs', scenario);
    const duration = metric('http_req_duration', scenario);
    const failed = metric('http_req_failed', scenario);
    if (!reqs || !duration || !failed) throw new Error(`the k6 summary has no numbers of the scenario ${scenario}`);
    return {
      scenario,
      requests: reqs.count,
      perSecond: reqs.rate,
      median: duration.med,
      p95: duration['p(95)'],
      errors: failed.rate,
    };
  });
}

/** The Prometheus queries of the resources that can give way, each as a share of its limit (0..1). */
export function resourceQueries(seconds) {
  const w = `${Math.max(30, Math.ceil(seconds))}s`;
  const queries = [];
  for (const job of ['server', 'auth', 'export']) {
    queries.push(
      { resource: `${job}: CPU of the process`, job, query: `max_over_time(process_cpu_usage{job="${job}"}[${w}])` },
      {
        resource: `${job}: heap memory`,
        job,
        query: `max_over_time((sum by (job) (jvm_memory_used_bytes{job="${job}",area="heap"}) / sum by (job) (jvm_memory_max_bytes{job="${job}",area="heap"} > 0))[${w}:15s])`,
      },
      { resource: `${job}: worker threads busy`, job, query: `max_over_time(max by (job) (worker_pool_ratio{job="${job}"})[${w}:15s])` },
      { resource: `${job}: time in garbage collection`, job, query: `max_over_time(jvm_gc_overhead{job="${job}"}[${w}])` },
    );
  }
  queries.push({ resource: 'machine: CPU of all containers and k6', job: 'server', query: `max_over_time(system_cpu_usage{job="server"}[${w}])` });
  return queries;
}

/** The first bottleneck: the resource with the largest share of its limit; null without any number. */
export function firstBottleneck(resources) {
  const known = resources.filter((r) => Number.isFinite(r.value));
  if (!known.length) return null;
  return known.reduce((top, r) => (r.value > top.value ? r : top));
}

/** The scenario whose answers broke Q008 first: errors at or above 1 %, or a 95th percentile above its limit. */
export function brokenScenarios(rows) {
  return rows.filter((r) => r.errors >= 0.01 || r.p95 > (r.scenario === 'planning' ? 5000 : 2000)).map((r) => r.scenario);
}

const pct = (x) => `${(100 * x).toFixed(1)} %`;
const ms = (x) => `${Math.round(x)} ms`;

export function renderReport({ machine, run, rows, resources, limit }) {
  const top = firstBottleneck(resources);
  const broken = brokenScenarios(rows);
  const lines = [
    `# Load test of ${run.date}`,
    '',
    `Profile \`${run.profile}\`, up to ${run.users} readers in four steps of ${run.step}, ${Math.round(run.seconds)} s, against \`${run.base}\` (the local containers).`,
    `Machine: ${machine.cpus} × ${machine.cpuModel}, ${machine.memoryGb} GB memory, ${machine.os}; k6 ${run.k6} on the same machine.`,
    `Failed-login limit of the authentication service: ${limit}.`,
    '',
    '| Scenario | Requests | Requests/s | Median | 95th percentile | Errors |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...rows.map((r) => `| ${r.scenario} | ${r.requests} | ${r.perSecond.toFixed(1)} | ${ms(r.median)} | ${ms(r.p95)} | ${pct(r.errors)} |`),
    '',
    '## Used share of each limit (Prometheus, highest value during the run)',
    '',
    '| Resource | Highest share |',
    '| --- | ---: |',
    ...resources.map((r) => `| ${r.resource} | ${Number.isFinite(r.value) ? pct(r.value) : 'no data'} |`),
    '',
    '## First bottleneck',
    '',
    top
      ? `**${top.resource}** at ${pct(top.value)} (\`${top.query}\`)${top.value >= SATURATED ? `, above the ${pct(SATURATED)} of Q008` : `, below the ${pct(SATURATED)} of Q008: no resource was used up`}.`
      : 'Prometheus gave no number: was the stack started with `--profile monitoring`?',
    broken.length
      ? `Scenarios beyond the limits of Q008: ${broken.join(', ')}.`
      : 'Every scenario stayed within the limits of Q008 (95th percentile 2 s, planning 5 s, errors below 1 %).',
    '',
  ];
  return lines.join('\n');
}

// ---- Running against the containers ----

async function http(method, url, { body, token, type = 'application/json' } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = type;
  const response = await fetch(url, { method, headers, body });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${url}: HTTP ${response.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

function compose(args, env = {}) {
  return execFileSync('docker', ['compose', ...args], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' });
}

async function keycloakSecret(keycloak, clientId) {
  const master = await fetch(`${keycloak}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: process.env.KEYCLOAK_ADMIN ?? 'admin',
      password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? 'admin',
    }),
  }).then((r) => r.json());
  const token = master.access_token;
  const [client] = await http('GET', `${keycloak}/admin/realms/timetable/clients?clientId=${clientId}`, { token });
  return (await http('GET', `${keycloak}/admin/realms/timetable/clients/${client.id}/client-secret`, { token })).value;
}

/** A token of staff.dev through the proxy; on a fresh stack the services get their Keycloak secrets first. */
async function staffToken(base, keycloak) {
  const login = () =>
    http('POST', `${base}/auth/login`, {
      body: JSON.stringify({ username: process.env.STAFF_USER ?? 'staff.dev', password: process.env.STAFF_PASSWORD ?? 'dev-staff-password' }),
    });
  try {
    return (await login()).accessToken;
  } catch (e) {
    console.log(`login failed (${e.message.slice(0, 80)}); giving auth and export their Keycloak secrets`);
    compose(['up', '-d', '--wait', 'auth', 'export'], {
      AUTH_CLIENT_SECRET: await keycloakSecret(keycloak, 'timetable-auth'),
      EXPORT_CLIENT_SECRET: await keycloakSecret(keycloak, 'timetable-export'),
    });
    return (await login()).accessToken;
  }
}

async function publishedTimetable(base, token) {
  const visible = await http('GET', `${base}/api/timetables`);
  for (const t of visible) {
    if (t.status === 'SOLVED' && (await http('GET', `${base}/api/timetables/${t.id}/calendars`)).length) return t.id;
  }
  console.log('no published timetable with calendars: importing, planning and publishing data/ai-sit.json');
  const dataset = await http('POST', `${base}/api/datasets?name=load-test`, {
    body: readFileSync(path.join(ROOT, 'data/ai-sit.json')),
    token,
    type: 'application/json; charset=utf-8',
  });
  const run = await http('POST', `${base}/api/timetables`, { body: JSON.stringify({ datasetId: dataset.id, timeLimitSeconds: 20 }), token });
  for (let i = 0; i < 90; i++) {
    const status = await http('GET', `${base}/api/timetables/${run.id}`, { token });
    if (status.status === 'FAILED') throw new Error(`planning ${run.id} failed`);
    if (status.status === 'SOLVED') break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  await http('POST', `${base}/api/timetables/${run.id}/publish`, { token });
  for (let i = 0; i < 60; i++) {
    if ((await http('GET', `${base}/api/timetables/${run.id}/calendars`)).length) return run.id;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`timetable ${run.id} has no calendar files after 120 s`);
}

function authLimit() {
  const env = compose(['exec', '-T', 'auth', 'env']);
  const override = env.split('\n').filter((l) => /^TIMETABLE_AUTH_LIMIT_/.test(l));
  return override.length
    ? `changed in the container: ${override.join(', ')}`
    : 'on, as in timetable-auth/src/main/resources/application.properties (5 per name, 20 per address in 15 minutes); no override in the container';
}

function runK6(args, timetableId) {
  const env = { BASE_URL: args.base, TIMETABLE_ID: timetableId, PROFILE: args.profile, USERS: String(args.users), STEP: args.step };
  const local = spawnSync('k6', ['version'], { encoding: 'utf8' });
  let command;
  let version;
  if (local.status === 0) {
    version = local.stdout.trim();
    command = ['k6', ['run', '-e', `SUMMARY=${path.join(args.out, 'summary.json')}`, ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), path.join(HERE, 'scenarios.js')]];
  } else {
    version = K6_IMAGE;
    command = [
      'docker',
      ['run', '--rm', '--network', 'host', '-u', `${process.getuid?.() ?? 0}`, '-v', `${HERE}:/scripts:ro`, '-v', `${args.out}:/out`,
        K6_IMAGE, 'run', '-e', 'SUMMARY=/out/summary.json',
        ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), '/scripts/scenarios.js'],
    ];
  }
  const result = spawnSync(command[0], command[1], { stdio: 'inherit' });
  return { status: result.status, version };
}

async function resources(prometheus, seconds) {
  const out = [];
  for (const q of resourceQueries(seconds)) {
    try {
      const answer = await http('GET', `${prometheus}/api/v1/query?query=${encodeURIComponent(q.query)}`);
      const values = answer.data.result.map((r) => Number(r.value[1]));
      out.push({ ...q, value: values.length ? Math.max(...values) : NaN });
    } catch {
      out.push({ ...q, value: NaN });
    }
  }
  return out;
}

async function main(argv) {
  const args = parseArgs(argv);
  args.base = process.env.LOAD_BASE_URL ?? `http://localhost:${process.env.CLIENT_PORT ?? 8088}`;
  const keycloak = `http://localhost:${process.env.KEYCLOAK_PORT ?? 8180}`;
  const prometheus = `http://localhost:${process.env.PROMETHEUS_PORT ?? 9090}`;
  mkdirSync(args.out, { recursive: true });
  const token = await staffToken(args.base, keycloak);
  const timetableId = await publishedTimetable(args.base, token);
  console.log(`published timetable ${timetableId}; k6 starts (${args.profile})`);
  const started = Date.now();
  const k6 = runK6(args, timetableId);
  const seconds = (Date.now() - started) / 1000;
  const summaryFile = path.join(args.out, 'summary.json');
  if (!existsSync(summaryFile)) throw new Error('k6 wrote no summary');
  // One more scrape, so the last seconds of the run are in Prometheus.
  if (args.profile === 'ramp') await new Promise((r) => setTimeout(r, 16000));
  const rows = scenarioRows(JSON.parse(readFileSync(summaryFile, 'utf8')));
  const report = renderReport({
    machine: {
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model.trim() ?? 'unknown CPU',
      memoryGb: (os.totalmem() / 2 ** 30).toFixed(1),
      os: `${os.type()} ${os.release()}`,
    },
    run: { date: new Date(started).toISOString().slice(0, 16).replace('T', ' ') + ' UTC', profile: args.profile, users: args.users, step: args.step, seconds, base: args.base, k6: k6.version },
    rows,
    resources: await resources(prometheus, seconds + 20),
    limit: authLimit(),
  });
  writeFileSync(path.join(args.out, 'report.md'), report);
  console.log(report);
  // k6 exits 99 when a threshold of Q008 was crossed: the report is still written, the exit code says it.
  return k6.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`load test failed: ${e.message}`);
      process.exit(1);
    },
  );
}
