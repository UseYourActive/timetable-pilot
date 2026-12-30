// What ci.test.mjs and ci-workflow.test.mjs share: a repository with real commits, and maven-plugins.sh with a fake Maven.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./maven-plugins.sh', import.meta.url));

/** The environment without the git settings of the developer, which could hide how git writes names (#737). */
export const PLAIN_GIT = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };

/** A repository with these files in its first commit; `commit` makes one change and returns the commit before it. */
export function repository(t, files) {
  const cwd = mkdtempSync(join(tmpdir(), 'changed-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => {
    const { status, stdout, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd, env: PLAIN_GIT, encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    return stdout.trim();
  };
  const write = (path, text) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  };
  const save = () => {
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
  };
  git('init', '-q');
  for (const path of files) write(path, `first text of ${path}\n`);
  save();
  const commit = (change) => {
    const before = git('rev-parse', 'HEAD');
    change();
    save();
    return before;
  };
  return {
    cwd,
    edit: (...paths) => commit(() => paths.forEach((path) => write(path, 'new text\n'))),
    remove: (path) => commit(() => rmSync(join(cwd, path))),
    move: (from, to) => commit(() => {
      mkdirSync(dirname(join(cwd, to)), { recursive: true });
      git('mv', from, to);
    }),
  };
}

/** Runs a command as a step of a pull request and returns what it writes to GITHUB_OUTPUT. */
export function stepOutput(cwd, base, command, ...args) {
  const out = join(cwd, '.git', 'step-output');
  writeFileSync(out, '');
  const { status, stderr } = spawnSync(command, args, { cwd, env: { ...PLAIN_GIT, EVENT: 'pull_request', BASE: base, GITHUB_OUTPUT: out }, encoding: 'utf8' });
  assert.equal(status, 0, stderr);
  return readFileSync(out, 'utf8');
}

// One try makes two Maven calls (#602): the provider of Surefire, then the plugins. `at` names the call that fails in the
// first `fails` tries and sleeps `sleep` seconds in the first `slow` tries; the other call succeeds at once.
// It prints `error` as an error of Maven, or `lines` as they are (#635: the wrapper does not write `[ERROR]`).
// `env` adds MAVEN_BUDGET and the like (#292). `calls` holds the arguments of every call, `args` those of the last one.
export const PROVIDER = 'org.apache.maven.surefire:surefire-junit-platform';
export const plugins = (fails, error = 'HTTP Status: 429', { sleep = 0, slow = 99, at = 'plugins', lines = [`[ERROR] ${error}`], env = {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'mvnw-'));
  const fake = join(dir, 'mvnw');
  writeFileSync(join(dir, 'calls'), '');
  writeFileSync(join(dir, 'failure'), `${lines.join('\n')}\n`);
  writeFileSync(fake, `#!/usr/bin/env bash
echo "$*" >> ${dir}/calls
case "$*" in *${PROVIDER}*) call=provider ;; *) call=plugins ;; esac
echo x >> ${dir}/$call
[ $call = ${at} ] || exit 0
n=$(wc -l < ${dir}/$call)
[ $n -gt ${slow} ] || sleep ${sleep}
[ $n -gt ${fails} ] || { cat ${dir}/failure >&2; exit 1; }
`);
  chmodSync(fake, 0o755);
  const started = Date.now();
  const run = spawnSync('bash', [script], { env: { ...process.env, MVNW: fake, MAVEN_WAITS: '0.1 0.1 0.1', ...env }, encoding: 'utf8', timeout: 30000 });
  const seconds = (Date.now() - started) / 1000;
  const calls = readFileSync(join(dir, 'calls'), 'utf8').split('\n').filter(Boolean);
  const provider = calls.filter((args) => args.includes(PROVIDER)).length;
  return { status: run.status, tries: Math.max(provider, calls.length - provider), calls, args: calls.at(-1) ?? '', out: run.stdout, err: run.stderr, seconds };
};

// #973: the SonarQube scanner is named only on the command line of two steps of ci.yml, so `resolve-plugins` cannot see
// it; in run 52765676350 every test of the backend job had passed when Central answered 429 for its pom.
export const SCANNER = 'org.sonarsource.scanner.maven:sonar-maven-plugin';
export const rootPom = () => readFileSync(new URL('../../pom.xml', import.meta.url), 'utf8');
/** The text with every `${name}` replaced by that property of the root pom. */
const resolved = (text, pom) => text.replace(/\$\{([^}]+)\}/g, (all, name) => pom.split(`<${name}>`)[1]?.split('<')[0] ?? all);
/** What the script fetches by name, as group:artifact:version: its `get` goals and the plugins that it calls itself. */
export function fetchedByName() {
  const pom = rootPom();
  const args = plugins(0).calls.flatMap((call) => call.split(' '));
  return new Set(args.flatMap((arg) => {
    const id = arg.match(/:get@(.+)$/)?.[1];
    if (id) return [resolved(pom.match(new RegExp(`<id>${id}</id>\\s*<configuration>\\s*<artifact>(.+?)</artifact>`))?.[1] ?? `no execution ${id}`, pom)];
    if (arg.startsWith('-Dartifact=')) return [arg.replace('-Dartifact=', '')];
    return arg.match(/^([\w.-]+:[\w.-]+:\d[\w.-]*):[\w-]+$/)?.slice(1) ?? [];
  }));
}
