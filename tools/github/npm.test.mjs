// npm installs only what a lock file pins by hash (#466, OpenSSF Scorecard Pinned-Dependencies).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { commandFiles, unpinnedNpm } from './npm.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, 'utf8');
const CLI = 'tools/agent-eval/cli';

test('the step of agent-eval.yml as it was before #466 installs without a hash', () => {
  const before = '        run: |\n          npm install -g --ignore-scripts @org/tool-linux-x64@2.1.345\n          bin="$(npm root -g)/@org/tool-linux-x64/tool"\n';
  assert.deepEqual(unpinnedNpm(before), [{ line: 2, command: 'npm install -g --ignore-scripts @org/tool-linux-x64@2.1.345' }]);
});

test('every way to install is found: aliases, options first, chains, continued lines, Dockerfiles and PowerShell', () => {
  for (const text of ['npm i x', 'npm --prefix a install', 'npm update', '- run: npm add x', 'cd a && npm install', 'RUN npm install',
    'v=$(npm i x)', 'npm \\\n  install x', '& npm.cmd install', 'npm ci && npm install -g x', 'npm root -g; npm i x',
    'Invoke-Npm install', '  if ($x) { Invoke-Npm install }', '& $npm install', "Start-Logged 'x' $npm @('install', 'y')"]) {
    assert.equal(unpinnedNpm(text).length, 1, text);
  }
});

test('npm ci, scripts and comments are no finding', () => {
  for (const text of ['npm ci --ignore-scripts && npm run build', 'npm --prefix a ci', 'npm run install', '# npm install x', 'echo a # npm install x',
    '- package-ecosystem: npm\n  update-types: [minor]', 'npm-small: { update-types: [minor] }',
    'Invoke-Npm ci', 'Invoke-Npm run install', '& $npm @args', "Start-Logged 'frontend' $npm @('run', 'dev')", "$npm = if ($win) { 'npm.cmd' } else { 'npm' }"]) {
    assert.deepEqual(unpinnedNpm(text), [], text);
  }
});

test('no workflow, action, script or Dockerfile installs npm packages without a lock file', () => {
  const files = commandFiles(root);
  for (const f of ['.github/workflows/agent-eval.yml', '.github/actions/agent/action.yml', 'frontend/Dockerfile', 'deploy/install.sh', 'scripts/test.ps1']) {
    assert.ok(files.includes(f), `${f} is looked at`);
  }
  const found = files.flatMap((f) => unpinnedNpm(read(f)).map((u) => `${f}:${u.line} ${u.command}`));
  assert.deepEqual(found, [], 'use npm ci with a package.json and package-lock.json');
});

test('the agent evaluation installs its command line from a lock file of main with a hash, and Dependabot updates it', () => {
  const yaml = read('.github/workflows/agent-eval.yml');
  assert.ok(yaml.includes(`npm ci --prefix main/${CLI} --ignore-scripts`));
  assert.ok(existsSync(`${root}${CLI}/package.json`));
  const [tool, version] = Object.entries(JSON.parse(read(`${CLI}/package.json`)).dependencies)[0];
  assert.match(version, /^\d+\.\d+\.\d+$/, 'an exact version');
  assert.ok(yaml.includes(`main/${CLI}/node_modules/${tool}/`), 'the workflow starts the locked program');
  const { '': _, ...packages } = JSON.parse(read(`${CLI}/package-lock.json`)).packages;
  assert.equal(packages[`node_modules/${tool}`].version, version);
  for (const [name, p] of Object.entries(packages)) assert.match(p.integrity ?? '', /^sha512-/, name);
  assert.match(read('.github/dependabot.yml'), new RegExp(`package-ecosystem: npm\\n    directories: \\[[^\\]]*/${CLI}[,\\]]`));
});
