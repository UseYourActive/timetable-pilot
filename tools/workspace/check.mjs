#!/usr/bin/env node
// Quick check: runs only the checks that belong to the files changed against main (commits, staged,
// unstaged and new files). Prints one line on success; on failure the problems with file and line.
// The full output goes to .run/check.log. Usage: node tools/workspace/check.mjs [--base <ref>] [--list]
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP = 'timetable-app/';
const APP_MAIN = `${APP}src/main/java/`;
const APP_TEST = `${APP}src/test/java/`;
const PLAYBOOK_TEST = 'tools/docs/playbooks.test.mjs';
const ROLES_TEST = 'tools/docs/roles.test.mjs';
const WORKFLOWS_TEST = 'tools/github/workflows.test.mjs';

/** The test classes that belong to a changed Java file: the file itself if it is a test, else <Name>Test. */
export function testsFor(file, exists = existsSync) {
  if (file.startsWith(APP_TEST)) {
    const name = basename(file, '.java');
    return /Test$/.test(name) ? [name] : [];
  }
  if (file.startsWith(APP_MAIN)) {
    const rel = file.slice(APP_MAIN.length, -'.java'.length);
    const candidate = `${rel}Test`;
    return exists(`${APP_TEST}${candidate}.java`) ? [basename(candidate)] : [];
  }
  return [];
}

/** The node test files that belong to a changed file under tools/. */
export function toolTestsFor(file, exists = existsSync) {
  if (file.endsWith('.test.mjs')) return [file];
  const own = file.replace(/\.mjs$/, '.test.mjs');
  if (file.endsWith('.mjs') && exists(own)) return [own];
  return [];
}

/**
 * Maps changed files to the checks that cover them. Pure apart from `exists`, so it is unit tested.
 * Each check is { name, cmd, args, cwd? }; the order is cheap first.
 */
export function plan(files, exists = existsSync) {
  const checks = [];
  const javaFiles = files.filter((f) => f.startsWith(APP) && f.endsWith('.java'));
  const contract = files.some((f) => f.startsWith('timetable-api/'));
  const appOther = files.some((f) => f.startsWith(APP) && !f.endsWith('.java'));
  const poms = files.some((f) => f === 'pom.xml' || f.endsWith('/pom.xml'));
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
  const toolTests = [...new Set([...tools.flatMap((f) => toolTestsFor(f, exists)), ...(playbooks ? [PLAYBOOK_TEST] : []), ...(roles ? [ROLES_TEST] : []),
    ...(workflows.length ? [WORKFLOWS_TEST] : [])])]
    .filter((f) => exists(f));
  if (toolTests.length) checks.push({ name: 'tool tests', cmd: 'node', args: ['--test', ...toolTests] });
  for (const file of shell) {
    if (exists(file)) checks.push({ name: `syntax ${file}`, cmd: 'bash', args: ['-n', file] });
  }
  if (workflows.length) {
    checks.push({
      name: 'workflow syntax',
      cmd: 'docker',
      args: ['run', '--rm', '-v', `${process.cwd()}:/repo`, '-w', '/repo', 'rhysd/actionlint:1.7.7', '-color=false', ...workflows],
      optional: 'docker',
    });
  }

  if (contract || javaFiles.length || appOther || poms) {
    const tests = [...new Set(javaFiles.flatMap((f) => testsFor(f, exists)))];
    if (javaFiles.some((f) => f.startsWith(APP_MAIN))) tests.push('ArchitectureTest');
    const modules = contract || poms ? 'timetable-api,timetable-app' : 'timetable-app';
    // Offline unless a pom changed: setup has fetched everything, and offline saves the update checks.
    const args = ['-B', '-ntp', '-q', ...(poms ? [] : ['-o']), '-Pfast', '-pl', modules];
    if (contract || poms) args.push('-am');
    // Format first: it fails within seconds, before the compiler starts.
    args.push('spotless:check', contract || poms ? 'install' : 'test');
    if (tests.length) args.push(`-Dtest=${[...new Set(tests)].join(',')}`, '-Dsurefire.failIfNoSpecifiedTests=false');
    else args.push('-DskipTests');
    const what = tests.length ? `format, compile, ${[...new Set(tests)].join(' ')}` : 'format, compile';
    checks.push({ name: `backend (${what})`, cmd: './mvnw', args });
  }

  const frontendCode = frontend.filter((f) => /\.(tsx?|jsx?|css)$/.test(f) || f.endsWith('package.json'));
  if (contract || frontendCode.length) {
    if (contract) checks.push({ name: 'client from the contract', cmd: 'npm', args: ['run', '-s', 'gen'], cwd: 'frontend' });
    checks.push({ name: 'frontend types', cmd: 'npx', args: ['tsc', '--noEmit', '-p', 'tsconfig.json'], cwd: 'frontend' });
    const related = frontendCode.filter((f) => /\.(tsx?|jsx?)$/.test(f)).map((f) => f.slice('frontend/'.length));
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
  /\.(java|tsx?|jsx?|mjs|js|ya?ml|sh|sql|xml)(:\[?\d+|\(\d+,\d+\)|:\d+)/, // file with line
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

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

/** Files changed against the merge base with main, plus uncommitted and untracked ones. */
export function changedFiles(base) {
  const ref = base ?? ['origin/main', 'main'].find((r) => spawnSync('git', ['rev-parse', '-q', '--verify', r]).status === 0);
  const since = ref ? git('merge-base', ref, 'HEAD') : 'HEAD';
  const list = [
    git('diff', '--name-only', since),
    git('ls-files', '--others', '--exclude-standard'),
  ].join('\n');
  return [...new Set(list.split('\n').filter(Boolean))].filter((f) => !f.startsWith('.agent/'));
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
  const root = git('rev-parse', '--show-toplevel');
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
  if (!checks.length) {
    console.log(`check ok: nothing to check for ${files.length} changed file(s)`);
    writeFileSync(logFile, log.join('\n'));
    return 0;
  }
  const failed = [];
  const runOne = (check) =>
    new Promise((resolve) => {
      const t = Date.now();
      let out = '';
      const child = spawn(check.cmd, check.args, { cwd: check.cwd ?? root, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      const done = (status, error) => {
        log.push(`\n=== ${check.name} (${Math.round((Date.now() - t) / 1000)} s, exit ${status})`, `$ ${check.cmd} ${check.args.join(' ')}`, out);
        if (status === 0) return resolve(true);
        if (check.optional && error) {
          log.push(`skipped: ${check.optional} is not available`);
          return resolve(true);
        }
        failed.push({ check, lines: problems(`${out}${error ? String(error) : ''}`.replaceAll(`${root}/`, '')) });
        return resolve(false);
      };
      child.on('error', (error) => done(null, error));
      child.on('close', (status) => done(status));
    });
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
  if (!failed.length) {
    const summary = [...new Set(checks.map((c) => c.name.replace(/^syntax .*/, 'syntax')))];
    console.log(`check ok: ${summary.join('; ')} (${seconds} s)`);
    return 0;
  }
  for (const f of failed) {
    console.log(`FAILED ${f.check.name}`);
    if (f.lines.some((l) => /format violations/.test(l))) console.log('  fix the format: ./mvnw -q -o -pl timetable-app spotless:apply');
    for (const line of f.lines) console.log(`  ${line}`);
  }
  console.log(`check failed: ${failed.length} of ${checks.length} (${seconds} s), full output: ${logFile}`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
