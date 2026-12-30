#!/usr/bin/env node
// Prepares the workspace of an agent on Linux: installs the client packages, generates the client,
// builds the server, starts it with its own Postgres, imports the sample and checks that it answers.
// Prints one line; the full output goes to .run/setup.log and the result to .run/setup.json.
//
//   node tools/workspace/setup.mjs             prepare and start (the server keeps running)
//   node tools/workspace/setup.mjs --frontend  also start the client dev server on port 5173
//   node tools/workspace/setup.mjs --wait      wait for a setup started in the background, print its result
//   node tools/workspace/setup.mjs --stop      stop the server, the client and the database
import { spawn, spawnSync } from 'node:child_process';
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkReader, psql, readerSql } from '../database/server.mjs';

const PORT = Number(process.env.QUARKUS_HTTP_PORT ?? 8095);
const FRONTEND_PORT = Number(process.env.FRONTEND_PORT ?? 5173);
const DB = 'timetable-agent-db';
const DB_PORT = Number(process.env.AGENT_DB_PORT ?? 55432);
const SAMPLE = 'data/ai-sit.json';
/**
 * The server checks bearer tokens (#26). The workspace has no Keycloak, so it trusts a key pair made
 * here and signs its own tokens shaped like the realm's (docs/architecture/access.md).
 */
function workspaceKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicDer = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = (user, roles) => {
    const now = Math.floor(Date.now() / 1000);
    const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
      sub: user, preferred_username: user, aud: 'timetable-api', iat: now, exp: now + 7 * 24 * 3600,
      realm_access: { roles },
    })}`;
    return `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey).toString('base64url')}`;
  };
  return { publicDer, token };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class SetupError extends Error {}

let logFile = join('.run', 'setup.log');
const log = (text) => appendFileSync(logFile, `${text}\n`);

/** Runs a command to its end; throws a SetupError with the last lines of its output when it fails. */
export function step(name, cmd, args, opts = {}) {
  log(`\n=== ${name}\n$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  log(out);
  if (r.status !== 0) {
    const reason = r.error ? r.error.message : `exit code ${r.status}`;
    throw new SetupError(`${name} failed (${reason}): ${lastLines(out)}`);
  }
  return out;
}

/** The last meaningful lines of a log, joined on one line, for a short failure message. */
export function lastLines(text, count = 3) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim());
  const errors = lines.filter((l) => /error|exception|failed|refused|in use/i.test(l) && !/^\[ERROR\]\s*(->|To see|Re-run|For more|\[Help|$)/.test(l));
  const pick = (errors.length ? errors : lines.filter(Boolean)).slice(-count);
  return pick.join(' | ').slice(0, 600) || '(no output)';
}

/**
 * Starts a long-running process and waits until `url` answers below 500. Fails with a clear message
 * when the process ends first or does not answer within `timeoutMs`.
 */
export async function startAndWait({ name, cmd, args, env, cwd, url, timeoutMs, out }) {
  const fd = openSync(out, 'w');
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', fd, fd], detached: true });
  let exit = null;
  child.on('exit', (code, signal) => (exit = { code, signal }));
  child.on('error', (error) => (exit = { code: null, signal: error.message }));
  child.unref();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exit) {
      throw new SetupError(`${name} did not start: it ended with ${exit.code ?? exit.signal}. ${tail(out)}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.status < 500) return child;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  try {
    process.kill(-child.pid);
  } catch {
    // already gone
  }
  throw new SetupError(`${name} did not answer at ${url} within ${Math.round(timeoutMs / 1000)} s. ${tail(out)}`);
}

function tail(file) {
  if (!existsSync(file)) return '';
  return `Last lines of ${file}: ${lastLines(readFileSync(file, 'utf8'))}`;
}

/** Fails when another program already listens on the port, so its answer is not taken for ours. */
export async function ensurePortFree(port, what) {
  const free = await new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });
  if (!free) throw new SetupError(`port ${port} for ${what} is in use by another program (set ${what === 'the client' ? 'FRONTEND_PORT' : 'QUARKUS_HTTP_PORT'} or stop it)`);
}

function killPid(file) {
  if (!existsSync(file)) return;
  const pid = Number(readFileSync(file, 'utf8'));
  try {
    process.kill(-pid);
  } catch {
    try {
      process.kill(pid);
    } catch {
      // already gone
    }
  }
  rmSync(file, { force: true });
}

function stop() {
  killPid('.run/backend.pid');
  killPid('.run/frontend.pid');
  spawnSync('docker', ['rm', '-f', DB], { stdio: 'ignore' });
}

function need(cmd, args, what) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new SetupError(`${what} is missing or not working (${cmd} ${args.join(' ')})`);
}

/** The text of a file, or undefined when it does not exist; no separate check, so nothing can change in between. */
function readIfPresent(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Installs the client packages unless `node_modules` was installed from the present lockfile (#655).
 * The mark in `node_modules` holds the hash of that lockfile and is written only after a success, so an
 * interrupted or failed installation is repeated. Returns whether it installed.
 */
export function installClientPackages({
  dir = 'frontend',
  install = () => step('npm ci', 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir }),
} = {}) {
  const mark = join(dir, 'node_modules', '.setup-lock');
  const hash = createHash('sha256').update(readFileSync(join(dir, 'package-lock.json'))).digest('hex');
  if (readIfPresent(mark) === hash) return false;
  rmSync(mark, { force: true });
  install();
  writeFileSync(mark, hash);
  return true;
}

/**
 * Fetches what export and auth need, which the server build does not: the quick check runs Maven offline, and the
 * Quarkus build looks up the `*-deployment` artifacts only while it runs (#759). The server does not need them and
 * the check can still fetch them, so a failure is only written to the log. Returns whether it fetched them.
 */
export function fetchQuarkusArtifacts({ pom = 'pom.xml', run = step, note = log } = {}) {
  const name = 'libraries of export and auth';
  try {
    const version = /<quarkus\.platform\.version>([^<]+)</.exec(readFileSync(pom, 'utf8'))?.[1];
    if (!version) throw new SetupError(`${name}: no quarkus.platform.version in ${pom}`);
    run(name, './mvnw', [
      '-B', '-ntp', '-pl', 'timetable-export,timetable-auth', `io.quarkus.platform:quarkus-maven-plugin:${version}:go-offline`,
    ], { timeout: 120_000 });
    return true;
  } catch (error) {
    note(`${error.message}\nThe setup goes on; the quick check fetches them when it needs them.`);
    return false;
  }
}

async function setup({ frontend }) {
  need('java', ['-version'], 'Java 21');
  need('node', ['--version'], 'Node');
  need('docker', ['info'], 'Docker (needed for Postgres)');
  stop();

  installClientPackages();
  step('client from the contract', 'npm', ['run', '-s', 'gen'], { cwd: 'frontend' });
  // One quick test resolves the test runner too, so the quick check can work offline.
  step('server build', './mvnw', [
    '-B', '-ntp', '-Pfast', '-pl', 'timetable-api,timetable-app', '-am', 'install',
    '-Dtest=ArchitectureTest', '-Dsurefire.failIfNoSpecifiedTests=false',
  ]);
  fetchQuarkusArtifacts();
  // A copy, so that later builds in target/ do not change the running server.
  rmSync('.run/app', { recursive: true, force: true });
  cpSync('timetable-app/target/quarkus-app', '.run/app', { recursive: true });

  step('database', 'docker', [
    'run', '-d', '--name', DB, '-p', `127.0.0.1:${DB_PORT}:5432`,
    '-e', 'POSTGRES_DB=timetable', '-e', 'POSTGRES_USER=timetable', '-e', 'POSTGRES_PASSWORD=timetable',
    'postgres:17-alpine',
  ]);
  const dbDeadline = Date.now() + 60_000;
  while (spawnSync('docker', ['exec', DB, 'pg_isready', '-q', '-U', 'timetable', '-d', 'timetable']).status !== 0) {
    if (Date.now() > dbDeadline) throw new SetupError('database did not become ready within 60 s (docker logs timetable-agent-db)');
    await sleep(500);
  }

  await ensurePortFree(PORT, 'the server');
  const keys = workspaceKeys();
  const staffToken = keys.token('agent', ['staff']);
  // For curl: -H "Authorization: Bearer $(cat .run/staff-token)" (admin-token likewise).
  writeFileSync('.run/staff-token', staffToken);
  writeFileSync('.run/admin-token', keys.token('agent-admin', ['admin']));
  const backend = await startAndWait({
    name: 'the server',
    cmd: 'java',
    args: ['-jar', '.run/app/quarkus-run.jar'],
    env: {
      QUARKUS_HTTP_PORT: String(PORT),
      QUARKUS_DATASOURCE_JDBC_URL: `jdbc:postgresql://127.0.0.1:${DB_PORT}/timetable`,
      QUARKUS_DATASOURCE_USERNAME: 'timetable',
      QUARKUS_DATASOURCE_PASSWORD: 'timetable',
      // A server URL wins over the key in quarkus-oidc; the profile "standalone" clears it.
      QUARKUS_PROFILE: 'prod,standalone',
      QUARKUS_OIDC_PUBLIC_KEY: keys.publicDer,
    },
    url: `http://localhost:${PORT}/api/time-grid`,
    timeoutMs: 120_000,
    out: '.run/backend.log',
  });
  writeFileSync('.run/backend.pid', String(backend.pid));

  const response = await fetch(`http://localhost:${PORT}/api/datasets?name=ai-sit.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8', authorization: `Bearer ${staffToken}` },
    body: readFileSync(SAMPLE),
  });
  const text = await response.text();
  log(`\n=== sample import: HTTP ${response.status}\n${text.slice(0, 2000)}`);
  if (!response.ok) throw new SetupError(`the server did not accept ${SAMPLE}: HTTP ${response.status} ${text.replace(/\s+/g, ' ').slice(0, 300)}`);
  const dataset = JSON.parse(text);

  // The user of the MCP server "database" (#78): made here, not in a migration of the application,
  // after Flyway and the import, and proved to read the sample while writing is refused.
  const reader = await readOnlyUser();

  let client = '';
  if (frontend) {
    await ensurePortFree(FRONTEND_PORT, 'the client');
    const child = await startAndWait({
      name: 'the client',
      cmd: 'npm',
      args: ['run', 'dev', '--', '--port', String(FRONTEND_PORT), '--strictPort'],
      cwd: 'frontend',
      env: { VITE_BACKEND_URL: `http://localhost:${PORT}` },
      url: `http://localhost:${FRONTEND_PORT}/`,
      timeoutMs: 60_000,
      out: '.run/frontend.log',
    });
    writeFileSync('.run/frontend.pid', String(child.pid));
    client = `, client http://localhost:${FRONTEND_PORT}`;
  }
  return `server http://localhost:${PORT} with dataset ${dataset.id} (${dataset.lessons} weekly classes), database ${reader}${client}`;
}

/** Creates the read-only user of the database tool and checks it; a SetupError names what failed. */
export async function readOnlyUser({ owner = psql, check = checkReader, note = log } = {}) {
  note('\n=== read-only database user');
  try {
    owner(readerSql(), { csv: false });
    const line = await check();
    note(line);
    return line;
  } catch (error) {
    throw new SetupError(`read-only database user: ${error.message}`);
  }
}

function alive(pid) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

async function waitForResult() {
  const deadline = Date.now() + 15 * 60_000;
  while (Date.now() < deadline) {
    if (existsSync('.run/setup.json')) {
      const result = JSON.parse(readFileSync('.run/setup.json', 'utf8'));
      if (result.state !== 'running') return result;
      if (!alive(result.pid)) return { state: 'failed', line: 'setup failed: it stopped without a result, see .run/setup.log' };
    } else if (!existsSync('.run/setup.log')) {
      return { state: 'failed', line: 'setup failed: it was never started (run node tools/workspace/setup.mjs)' };
    }
    await sleep(2000);
  }
  return { state: 'failed', line: 'setup failed: still running after 15 minutes, see .run/setup.log' };
}

async function main(argv) {
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim();
  if (root) process.chdir(root);
  mkdirSync('.run', { recursive: true });
  if (argv.includes('--stop')) {
    stop();
    rmSync('.run/setup.json', { force: true });
    console.log('setup stopped: server, client and database');
    return 0;
  }
  if (argv.includes('--wait')) {
    const result = await waitForResult();
    console.log(result.line);
    return result.state === 'ok' ? 0 : 1;
  }
  logFile = join('.run', 'setup.log');
  writeFileSync(logFile, '');
  const write = (state, line) => writeFileSync('.run/setup.json', JSON.stringify({ state, line, pid: process.pid }));
  write('running', 'setup running');
  const started = Date.now();
  try {
    const what = await setup({ frontend: argv.includes('--frontend') });
    const line = `setup ok in ${Math.round((Date.now() - started) / 1000)} s: ${what}`;
    write('ok', line);
    console.log(line);
    return 0;
  } catch (error) {
    const message = error instanceof SetupError ? error.message : String(error?.stack ?? error);
    stop(); // nothing half started stays behind
    const line = `setup failed after ${Math.round((Date.now() - started) / 1000)} s: ${message} (full output: .run/setup.log)`;
    log(line);
    write('failed', line);
    console.log(line);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
