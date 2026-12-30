#!/usr/bin/env node
// Quick check: runs only the checks that belong to the files changed against main (commits, staged,
// unstaged and new files). Prints one line on success; on failure the problems with file and line.
// The full output goes to .run/check.log, the result with the checked tree to .run/check.json (read by
// tools/orchestrator/finish.mjs). Exit 0 passed, 1 failed, 2 could not run. Usage: node tools/workspace/check.mjs [--base <ref>] [--list]
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readSections } from '../thesis/sections.mjs';

const PLAYBOOK_TEST = 'tools/docs/playbooks.test.mjs';
const ROLES_TEST = 'tools/docs/roles.test.mjs';
const LESSONS_TEST = 'tools/docs/lessons.test.mjs';
const WORKFLOWS_TEST = 'tools/github/workflows.test.mjs';
const NODE_VERSION_TEST = 'tools/github/node-version.test.mjs';
const LISTINGS_TEST = 'tools/thesis/thesis.test.mjs';
const SCHEMA_TEST = 'tools/thesis/schema.test.mjs';
const COUNTS_TEST = 'tools/thesis/counts.test.mjs';
/** Names workflows only as examples and tries shell scripts with real waits for 44 s: CI runs it (#969). */
export const LEFT_TO_CI = 'tools/ci/ci.test.mjs';

/** The server modules of pom.xml; api, render and requests are used by the modules after them. */
export const SERVER_MODULES = ['timetable-api', 'timetable-render', 'timetable-requests', 'timetable-app', 'timetable-export', 'timetable-auth', 'timetable-it'];
/** The modules that compile against a module (pom.xml dependencies); timetable-it only runs integration tests. */
const USED_BY = {
  'timetable-api': ['timetable-render', 'timetable-app', 'timetable-export'],
  'timetable-render': ['timetable-app', 'timetable-export'],
  'timetable-requests': ['timetable-app', 'timetable-export', 'timetable-auth'],
  // timetable-it needs the export jar, which setup does not install, so it is built together with it.
  'timetable-it': ['timetable-export'],
};
/** Modules that others take from the local repository: a change installs them, so later checks see it. */
const UPSTREAM = new Set(['timetable-api', 'timetable-render', 'timetable-requests']);
/** More test classes than this do not fit into the minute; the tests of users beyond it are left to CI. */
export const MAX_TESTS = 25;

export const moduleOf = (file) => SERVER_MODULES.find((m) => file.startsWith(`${m}/`));
const mainDir = (m) => `${m}/src/main/java/`;
const testDir = (m) => `${m}/src/test/java/`;

/** The test classes that belong to a changed Java file: the file itself if it is a test, else <Name>Test. */
export function testsFor(file, exists = existsSync) {
  const m = moduleOf(file);
  if (!m || !file.endsWith('.java')) return [];
  if (file.startsWith(testDir(m))) {
    const name = basename(file, '.java');
    return /Test$/.test(name) ? [name] : [];
  }
  if (file.startsWith(mainDir(m))) {
    const rel = file.slice(mainDir(m).length, -'.java'.length);
    return exists(`${testDir(m)}${rel}Test.java`) ? [basename(rel) + 'Test'] : [];
  }
  return [];
}

/** Package and class of a Java file under src/main/java or src/test/java, or null. */
function javaName(file) {
  const m = moduleOf(file);
  const dir = m && [mainDir(m), testDir(m)].find((d) => file.startsWith(d));
  if (!dir || !file.endsWith('.java')) return null;
  const parts = file.slice(dir.length, -'.java'.length).split('/');
  return { name: parts.pop(), pkg: parts.join('.') };
}

/**
 * The Java files that use a changed class directly: they name it and are in its package or import it
 * (also with `*` or statically). `sources` is a list of { file, text } of the server modules.
 */
export function usersOf(file, sources) {
  const own = javaName(file);
  if (!own) return [];
  const word = new RegExp(`\\b${own.name}\\b`);
  const imported = new RegExp(`^import\\s+(static\\s+)?${own.pkg.replaceAll('.', '\\.')}\\.(${own.name}\\b|\\*;)`, 'm');
  return sources
    .filter(({ file: other, text }) => {
      const them = javaName(other);
      if (!them || other === file || !word.test(text)) return false;
      return them.pkg === own.pkg || imported.test(text);
    })
    .map((s) => s.file);
}

/** Every Java file of the server modules with its text; read only when a Java file changed. */
export function javaSources(root = '.') {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', ...SERVER_MODULES.map((m) => `${m}/*.java`)], { cwd: root, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  return files.filter((f) => existsSync(join(root, f))).map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
}

/**
 * The names of the component test classes among { file, text } sources: they start the server (Docker), and the
 * Maven profile `fast` leaves them out without a word, also when -Dtest names them.
 */
export function componentTests(sources) {
  return new Set(sources
    .filter(({ file, text }) => file.includes('/src/test/java/') && /^@Tag\("component"\)/m.test(text))
    .map(({ file }) => basename(file, '.java')));
}

/**
 * The Maven run of the changed server files: format, compile and the tests of the changed classes, the architecture
 * and access rules, then the tests of the classes that use them, as many as fit into MAX_TESTS. Component tests
 * do not run here: they are only named, as left to CI.
 */
export function backendCheck(files, exists = existsSync, sources = javaSources) {
  const rootPom = files.includes('pom.xml');
  const changed = new Set(rootPom ? SERVER_MODULES : files.map(moduleOf).filter(Boolean));
  if (!changed.size) return null;
  const poms = rootPom || files.some((f) => moduleOf(f) && f.endsWith('/pom.xml'));
  const modules = new Set(changed);
  for (const m of changed) for (const user of USED_BY[m] ?? []) modules.add(user);
  const ordered = SERVER_MODULES.filter((m) => modules.has(m));
  const upstream = ordered.some((m) => UPSTREAM.has(m) && changed.has(m));

  const java = files.filter((f) => javaName(f));
  const own = java.flatMap((f) => testsFor(f, exists));
  const fixed = [];
  if (java.some((f) => f.startsWith(mainDir(moduleOf(f))))) fixed.push('ArchitectureTest');
  // An endpoint or its access changed: AccessRulesTest checks that every operation has its rule.
  if (changed.has('timetable-api') || java.some((f) => f.startsWith(`${mainDir('timetable-app')}`) && f.includes('/boundary/'))) {
    fixed.push('AccessRulesTest');
  }
  const all = java.length ? sources() : [];
  const users = java.flatMap((f) => usersOf(f, all)).filter((u) => !java.includes(u)).flatMap((u) => testsFor(u, exists));
  const component = componentTests(all);
  const forCi = [...new Set([...own, ...users])].filter((t) => component.has(t));
  const first = [...new Set([...own, ...fixed])].filter((t) => !component.has(t));
  const more = [...new Set(users)].filter((t) => !first.includes(t) && !component.has(t));
  const room = Math.max(0, MAX_TESTS - first.length);
  const tests = [...first, ...more.slice(0, room)];
  const left = more.length - Math.min(more.length, room);

  // Offline unless a pom changed: setup has fetched everything, and offline saves the update checks.
  const args = ['-B', '-ntp', '-q', ...(poms ? [] : ['-o']), '-Pfast', '-pl', ordered.join(',')];
  // Format first: it fails within seconds, before the compiler starts.
  args.push('spotless:check', upstream || poms ? 'install' : 'test');
  if (tests.length) args.push(`-Dtest=${tests.join(',')}`, '-Dsurefire.failIfNoSpecifiedTests=false');
  else args.push('-DskipTests');
  const what = [`format, compile ${ordered.map((m) => m.replace('timetable-', '')).join(' ')}`];
  if (tests.length) what.push(tests.join(' '));
  if (left) what.push(`${left} tests of users left to CI`);
  if (forCi.length) what.push(`component tests left to CI: ${forCi.join(' ')}`);
  return { name: `backend (${what.join(', ')})`, cmd: './mvnw', args, modules: ordered, left };
}

/** The node test files that belong to a changed file under tools/. */
export function toolTestsFor(file, exists = existsSync) {
  if (file.endsWith('.test.mjs')) return [file];
  const own = file.replace(/\.mjs$/, '.test.mjs');
  if (file.endsWith('.mjs') && exists(own)) return [own];
  return [];
}

/** The files of which the listings of the thesis copy lines (`include=`), each once. */
export function citedPaths(root = '.') {
  const blocks = readSections(join(root, 'thesis', 'chapters')).flatMap((s) => s.blocks);
  return [...new Set(blocks.filter((b) => b.include).map((b) => b.include.path))];
}

/**
 * The tests that may read a workflow: those of `tools/<folder>/` that contain the path of the workflows. A few only
 * use it as an example; running them costs almost nothing.
 */
export function workflowGuards(root = '.') {
  return readdirSync(join(root, 'tools'), { withFileTypes: true }).filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(join(root, 'tools', d.name)).filter((f) => f.endsWith('.test.mjs')).map((f) => `tools/${d.name}/${f}`))
    .filter((f) => f !== LEFT_TO_CI && readFileSync(join(root, f), 'utf8').includes('.github/workflows'))
    .sort();
}

/**
 * Maps changed files to the checks that cover them. Pure apart from `exists`, `sources`, `cited` and `guards`, so it is unit tested.
 * Each check is { name, cmd, args, cwd? }; the order is cheap first.
 */
export function plan(files, exists = existsSync, sources = javaSources, cited = citedPaths, guards = workflowGuards) {
  const checks = [];
  const contract = files.some((f) => f.startsWith('timetable-api/'));
  const frontend = files.filter((f) => f.startsWith('frontend/') && !f.startsWith('frontend/src/api/schema.d.ts'));
  const tools = files.filter((f) => f.startsWith('tools/') && f.endsWith('.mjs'));
  const workflows = files.filter((f) => f.startsWith('.github/workflows/') && /\.ya?ml$/.test(f));
  const shell = files.filter((f) => f.endsWith('.sh'));

  for (const file of tools) {
    if (exists(file)) checks.push({ name: `syntax ${file}`, cmd: 'node', args: ['--check', file] });
  }
  // The playbooks name files of the whole repository; their test checks that each one exists.
  const playbooks = files.some((f) => f === 'AGENTS.md' || (f.startsWith('agents/playbooks/') && f.endsWith('.md')));
  // The roles must not repeat AGENTS.md or a playbook, and get only the tools and MCP servers the workflows give.
  const roles = playbooks || files.some((f) => /^agents\/(roles|mcp)\//.test(f)
    || ['.github/workflows/agent.yml', '.github/workflows/dependency-analysis.yml', 'tools/orchestrator/run-result.mjs'].includes(f));
  // A listing of the thesis copies lines of a source file: a change of either can break it or make it far longer.
  const citedFiles = new Set(files.length ? cited() : []);
  const listings = files.some((f) => f.startsWith('thesis/chapters/') || f === 'tools/thesis/sections.mjs' || citedFiles.has(f));
  // Section 4.1 of the thesis shows the schema and names the newest migration.
  const schema = files.some((f) => /\/db\/migration\/[^/]+\.sql$/.test(f) || f.startsWith('thesis/chapters/'));
  // The thesis counts the operations of the contract and the classes that depend on Timefold.
  const counts = files.some((f) => f.endsWith('/openapi.yaml') || f.startsWith('thesis/chapters/')
    || /^timetable-app\/src\/main\/java\/.*\/(planning|exams)\/(control|entity)\/.*\.java$/.test(f));
  // CI and the client image must have the same major version of Node (#606).
  const nodeVersion = workflows.length > 0 || files.some((f) => f === '.nvmrc' || f === 'frontend/Dockerfile');
  const toolTests = [...new Set([...tools.flatMap((f) => toolTestsFor(f, exists)), ...(playbooks ? [PLAYBOOK_TEST] : []), ...(roles ? [ROLES_TEST] : []),
    ...(files.some((f) => f === 'docs/lessons.md' || f.startsWith('docs/lessons/')) ? [LESSONS_TEST] : []),
    ...(listings ? [LISTINGS_TEST] : []),
    ...(schema ? [SCHEMA_TEST] : []),
    ...(counts ? [COUNTS_TEST] : []),
    ...(workflows.length ? [WORKFLOWS_TEST, ...guards()] : []),
    ...(nodeVersion ? [NODE_VERSION_TEST] : [])])]
    .filter((f) => exists(f));
  if (toolTests.length) checks.push({ name: 'tool tests', cmd: 'node', args: ['--test', ...toolTests] });
  for (const file of shell) {
    if (exists(file)) checks.push({ name: `syntax ${file}`, cmd: 'bash', args: ['-n', file] });
  }
  const present = workflows.filter((f) => exists(f)); // a removed workflow has no syntax
  if (present.length) {
    checks.push({
      name: 'workflow syntax',
      cmd: 'docker',
      args: ['run', '--rm', '-v', `${process.cwd()}:/repo`, '-w', '/repo', 'rhysd/actionlint:1.7.7', '-color=false', ...present],
      optional: 'docker',
    });
  }

  const backend = backendCheck(files, exists, sources);
  if (backend) checks.push(backend);

  const frontendCode = frontend.filter((f) => /\.(tsx?|jsx?|css)$/.test(f) || f.endsWith('package.json'));
  if (contract || frontendCode.length) {
    if (contract) checks.push({ name: 'client from the contract', cmd: 'npm', args: ['run', '-s', 'gen'], cwd: 'frontend' });
    checks.push({ name: 'frontend types', cmd: 'npx', args: ['tsc', '--noEmit', '-p', 'tsconfig.json'], cwd: 'frontend' });
    const related = frontendCode.filter((f) => /\.(tsx?|jsx?)$/.test(f)).map((f) => f.slice('frontend/'.length));
    // The linter (#331): its configuration or a dependency changed lints the whole client, else only the changed files.
    if (frontend.some((f) => f === 'frontend/eslint.config.js' || f.endsWith('package.json'))) {
      checks.push({ name: 'frontend lint', cmd: 'npm', args: ['run', '-s', 'lint'], cwd: 'frontend' });
    } else {
      const linted = related.filter((f) => exists(`frontend/${f}`));
      if (linted.length) checks.push({ name: 'frontend lint (changed)', cmd: 'npx', args: ['eslint', '--max-warnings', '0', ...linted], cwd: 'frontend' });
    }
    if (contract || frontend.some((f) => f.endsWith('package.json'))) {
      checks.push({ name: 'frontend tests', cmd: 'npx', args: ['vitest', 'run'], cwd: 'frontend' });
    } else if (related.length) {
      checks.push({
        name: 'frontend tests (related)',
        cmd: 'npx',
        args: ['vitest', 'related', '--run', '--passWithNoTests', ...related],
        cwd: 'frontend',
      });
    }
  }
  return checks;
}

const PROBLEM = [
  /\.(java|tsx?|jsx?|mjs|js|ya?ml|sh|sql|xml|md)(:\[?\d+|\(\d+,\d+\)|:\d+)/, // file with line
  /^\[ERROR\]\s+(Tests run:|Failures:|\S+\.\S+:\d+)/, // surefire summary
  /format violations|spotless:apply/i,
  /^\[ERROR\]\s+\S+\.java\s*$/, // a file spotless would reformat
  /^\s*(not ok|✗|×|FAIL)\b/,
  /AssertionError|expected .* (but|to)/i,
];
const NOISE = /^\s*at |node:internal|^\[ERROR\]\s*$|^\[ERROR\] (->|To see|Re-run|For more|\[Help)/;

/** The lines of a failed check's output that point to a file and line, at most `max`. */
export function problems(output, max = 15) {
  const lines = output.split(/\r?\n/).map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trimEnd());
  const hits = [...new Set(lines.filter((l) => l && !NOISE.test(l) && PROBLEM.some((p) => p.test(l))))];
  const chosen = hits.length ? hits : lines.filter((l) => l.trim()).slice(-10);
  return chosen.slice(0, max).map((l) => (l.length > 220 ? `${l.slice(0, 217)}...` : l));
}

/** Output of a check that could not run at all: no network, a missing program, nothing downloaded yet. */
const UNABLE = /Could not transfer artifact|UnknownHostException|Network is unreachable|Connection timed out|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|spawn \S+ ENOENT|in offline mode/;

/** Why a failed check could not run, or null when it ran and found a problem. */
export function unableReason(output) {
  const line = output.split(/\r?\n/).find((l) => UNABLE.test(l));
  return line ? line.replace(/^\[ERROR\]\s*/, '').trim().slice(0, 200) : null;
}

/** How the Quarkus build words an artifact that is missing (`<extension>-deployment`), offline and online alike (#759). */
const QUARKUS_MISSING = /either its POM could not be resolved/;

/** Maven offline could not find an artifact that setup did not fetch: worth one try online. */
export const missingOffline = (check, output) => check.cmd === './mvnw' && check.args.includes('-o')
  && (/in offline mode/.test(output) || QUARKUS_MISSING.test(output));

/** Why the online run after an offline one could not run either, or null when it found a problem. */
function stillMissing(output) {
  const line = output.split(/\r?\n/).find((l) => QUARKUS_MISSING.test(l));
  // The goal and the phase before it would push the artifact out of the shortened reason.
  return line ? line.replace(/^.*?(?=Failed to collect dependencies of )/, '').replace(/^\[ERROR\]\s*/, '').trim().slice(0, 200) : null;
}

/**
 * Runs a check with `spawnOne`, once more online when Maven offline missed an artifact, and says what came out:
 * { state: 'passed' }, { state: 'unable', reason } or { state: 'failed', out }.
 */
export async function runCheck(check, spawnOne) {
  let run = await spawnOne(check);
  // Setup does not build every module: the libraries of another one may still have to be fetched.
  const again = run.status !== 0 && missingOffline(check, run.out);
  if (again) run = await spawnOne({ ...check, args: check.args.filter((a) => a !== '-o') });
  if (run.status === 0) return { state: 'passed' };
  if (check.optional && run.error) return { state: 'passed', skipped: true };
  // Only after a second run: one that was online from the start may miss an artifact because the changed pom is wrong.
  const reason = unableReason(run.out) ?? (again ? stillMissing(run.out) : null);
  return reason ? { state: 'unable', reason } : { state: 'failed', out: run.out };
}

/**
 * The result that finish.mjs reads: the state, and the tree of the checked files, so a commit of exactly
 * these files still counts as checked. `unable` names the checks that could not run.
 */
export function resultOf({ failed, unable, checks, seconds, commit, tree }) {
  const state = failed.length ? 'failed' : unable.length ? 'unable' : 'passed';
  const reason = state === 'failed'
    ? failed.map((f) => f.check.name).join('; ')
    : unable.map((u) => `${u.check.name}: ${u.reason}`).join('; ');
  return { state, commit, tree, checks: checks.map((c) => c.name), seconds, ...(reason ? { reason } : {}), at: new Date().toISOString() };
}

/** The tree of the working files as `git add -A` would commit them (ignored files, such as .agent/, left out). */
export function workingTree() {
  const index = join('.run', `check-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    execFileSync('git', ['read-tree', 'HEAD'], { env });
    execFileSync('git', ['add', '-A'], { env });
    return execFileSync('git', ['write-tree'], { env, encoding: 'utf8' }).trim();
  } finally {
    rmSync(index, { force: true });
  }
}

export const RESULT_FILE = join('.run', 'check.json');

function save(result) {
  writeFileSync(RESULT_FILE, `${JSON.stringify(result, null, 2)}\n`);
}

function git(args, cwd = '.') {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

/**
 * Files changed against the merge base with main, plus uncommitted and untracked ones; a moved file with its old
 * and its new name. `-z` gives the real names: without it git writes Cyrillic letters as codes in quotes.
 */
export function changedFiles(base, cwd = '.') {
  const ref = base ?? ['origin/main', 'main'].find((r) => spawnSync('git', ['rev-parse', '-q', '--verify', r], { cwd }).status === 0);
  const since = ref ? git(['merge-base', ref, 'HEAD'], cwd) : 'HEAD';
  const list = [
    git(['diff', '--name-only', '--no-renames', '-z', since], cwd),
    git(['ls-files', '--others', '--exclude-standard', '-z'], cwd),
  ].join('\0');
  return [...new Set(list.split('\0').filter(Boolean))].filter((f) => !f.startsWith('.agent/'));
}

function setupRunning() {
  try {
    const { state, pid } = JSON.parse(readFileSync('.run/setup.json', 'utf8'));
    return state === 'running' && process.kill(pid, 0);
  } catch {
    return false;
  }
}

async function main(argv) {
  const root = git(['rev-parse', '--show-toplevel']);
  process.chdir(root);
  const baseAt = argv.indexOf('--base');
  const files = changedFiles(baseAt >= 0 ? argv[baseAt + 1] : undefined);
  const checks = plan(files);
  if (argv.includes('--list')) {
    for (const c of checks) console.log(`${c.name}: ${c.cmd} ${c.args.join(' ')}`);
    return 0;
  }
  mkdirSync('.run', { recursive: true });
  // A setup still building in the background would share target/ with this check: wait for it.
  for (let i = 0; i < 450 && setupRunning(); i++) await new Promise((r) => setTimeout(r, 2000));
  const logFile = join('.run', 'check.log');
  const log = [`changed: ${files.join(' ') || '(none)'}`];
  const started = Date.now();
  const stamp = { commit: git(['rev-parse', 'HEAD']), tree: workingTree() };
  if (!checks.length) {
    console.log(`check ok: nothing to check for ${files.length} changed file(s)`);
    writeFileSync(logFile, log.join('\n'));
    save(resultOf({ failed: [], unable: [], checks, seconds: 0, ...stamp }));
    return 0;
  }
  const failed = [];
  const unable = [];
  const spawnOne = (check) =>
    new Promise((resolve) => {
      const t = Date.now();
      let out = '';
      const child = spawn(check.cmd, check.args, { cwd: check.cwd ?? root, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      let ended = false;
      const done = (status, error) => {
        if (ended) return;
        ended = true;
        log.push(`\n=== ${check.name} (${Math.round((Date.now() - t) / 1000)} s, exit ${status})`, `$ ${check.cmd} ${check.args.join(' ')}`, out);
        resolve({ status, error, out: `${out}${error ? String(error) : ''}` });
      };
      child.on('error', (error) => done(null, error));
      child.on('close', (status) => done(status));
    });
  const runOne = async (check) => {
    const { state, skipped, reason, out } = await runCheck(check, spawnOne);
    if (skipped) log.push(`skipped: ${check.optional} is not available`);
    if (state === 'unable') unable.push({ check, reason });
    if (state === 'failed') failed.push({ check, lines: problems(out.replaceAll(`${root}/`, '')) });
    return state === 'passed';
  };
  // The client checks run in order (the type check needs the generated client); the rest in parallel.
  const chain = async (list) => {
    for (const check of list) if (!(await runOne(check))) return;
  };
  await Promise.all([
    chain(checks.filter((c) => c.cwd === 'frontend')),
    ...checks.filter((c) => c.cwd !== 'frontend').map(runOne),
  ]);
  writeFileSync(logFile, log.join('\n'));
  const seconds = Math.round((Date.now() - started) / 1000);
  save(resultOf({ failed, unable, checks, seconds, ...stamp }));
  if (!failed.length && unable.length) {
    for (const u of unable) console.log(`COULD NOT RUN ${u.check.name}: ${u.reason}`);
    console.log(`check could not run: ${unable.length} of ${checks.length} (${seconds} s); hand the work in and name the reason, full output: ${logFile}`);
    return 2;
  }
  if (!failed.length) {
    const summary = [...new Set(checks.map((c) => c.name.replace(/^syntax .*/, 'syntax')))];
    console.log(`check ok: ${summary.join('; ')} (${seconds} s)`);
    return 0;
  }
  for (const f of failed) {
    console.log(`FAILED ${f.check.name}`);
    if (f.lines.some((l) => /format violations/.test(l))) console.log(`  fix the format: ./mvnw -q -o -pl ${f.check.modules?.join(',') ?? 'timetable-app'} spotless:apply`);
    for (const line of f.lines) console.log(`  ${line}`);
  }
  console.log(`check failed: ${failed.length} of ${checks.length} (${seconds} s), full output: ${logFile}`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
