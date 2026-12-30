// The Node version of CI stands only in .nvmrc, and the client image has the same major version (#606).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { actionFiles, imageProblems, nvmrcMajor, OTHER_PATH, pathLists, setupNodeSteps, STARTED_BY_NVMRC, stepProblems } from './node-version.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, 'utf8');
const CI = '.github/workflows/ci.yml';
const DOCKERFILE = 'frontend/Dockerfile';
const USES = 'uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0';
const NEXT = '      - run: node --version\n        env: { node-version: 1 }\n';
/** A job with one setup-node step (line 4) between two others. */
const job = (step) => `jobs:\n  x:\n    steps:\n      - ${USES}\n${step}${NEXT}`;

test('every setup-node step of the repository reads the version from the right .nvmrc', () => {
  const files = actionFiles(root);
  assert.deepEqual(files.flatMap((f) => stepProblems(f, read(f))), []);
  const found = files.filter((f) => setupNodeSteps(read(f)).length);
  for (const path of [CI, ...Object.keys(OTHER_PATH), ...STARTED_BY_NVMRC]) assert.ok(found.includes(path), `the step of ${path} is found`);
  // No step escapes the reading above by its form.
  for (const f of files) assert.equal(setupNodeSteps(read(f)).length, read(f).match(/^[^#\n]*actions\/setup-node@/gm)?.length ?? 0, f);
});

test('.nvmrc and the client image have the same major version', () => {
  assert.deepEqual(imageProblems(read('.nvmrc'), DOCKERFILE, read(DOCKERFILE)), []);
});

test('the workflows with a list of paths start when .nvmrc changes', () => {
  for (const path of STARTED_BY_NVMRC) {
    const lists = pathLists(read(path));
    assert.ok(lists.length, `${path} has a list of paths`);
    for (const list of lists) assert.ok(list.includes('.nvmrc'), `${path}: add .nvmrc to paths`);
  }
});

test('a step with node-version-file passes, on one line and over several', () => {
  assert.deepEqual(stepProblems(CI, job('        with: { node-version-file: .nvmrc, cache: npm }\n')), []);
  assert.deepEqual(stepProblems(CI, job("        with:\n          cache: npm\n\n          node-version-file: '.nvmrc' # one place\n")), []);
});

test('a step with node-version fails with file and line, also beside node-version-file, which it would overrule', () => {
  const wrong = [`${CI}:4 sets node-version: 24; use node-version-file: .nvmrc`];
  assert.deepEqual(stepProblems(CI, job("        with: { node-version: '24', cache: npm }\n")), wrong);
  assert.deepEqual(stepProblems(CI, job('        with:\n          node-version: 24\n')), wrong);
  assert.deepEqual(stepProblems(CI, job("        with: { node-version-file: .nvmrc, node-version: '24' }\n")), wrong);
  assert.deepEqual(stepProblems(CI, job('        with:\n          node-version-file: .nvmrc\n          node-version: "24"\n')), wrong);
});

test('a step with neither input fails with file and line; a comment is no input', () => {
  const wrong = [`${CI}:4 has no node-version-file; use node-version-file: .nvmrc`];
  assert.deepEqual(stepProblems(CI, job('')), wrong);
  assert.deepEqual(stepProblems(CI, job('        with:\n          cache: npm\n          # node-version-file: .nvmrc\n')), wrong);
});

test('a step is read as a whole when uses is not its first key', () => {
  const named = `    steps:\n      - name: Node\n        with: { node-version: '24' }\n        ${USES}\n${NEXT}`;
  assert.deepEqual(stepProblems(CI, named), [`${CI}:4 sets node-version: 24; use node-version-file: .nvmrc`]);
});

test('agent.yml and agent-eval.yml read the copy of main, the others the root', () => {
  const rootFile = job('        with: { node-version-file: .nvmrc }\n');
  const agent = '.github/workflows/agent.yml';
  const evaluation = '.github/workflows/agent-eval.yml';
  assert.deepEqual(stepProblems(agent, rootFile), [`${agent}:4 reads .nvmrc instead of .control/.nvmrc`]);
  assert.deepEqual(stepProblems(evaluation, rootFile), [`${evaluation}:4 reads .nvmrc instead of main/.nvmrc`]);
  assert.deepEqual(stepProblems(agent, job('        with: { node-version-file: .control/.nvmrc }\n')), []);
  assert.deepEqual(stepProblems(CI, job('        with: { node-version-file: main/.nvmrc }\n')), [`${CI}:4 reads main/.nvmrc instead of .nvmrc`]);
});

test('another major version in the image fails and names both; a new digest or minor version passes', () => {
  const file = (tag) => `# client\nFROM node:${tag} AS build\nRUN npm ci\n\nFROM nginx:1.31-alpine\n`;
  const digest = (c) => `@sha256:${c.repeat(64)}`;
  assert.deepEqual(imageProblems('26\n', DOCKERFILE, file('28-alpine')),
    [`${DOCKERFILE}:2 uses Node 28 (node:28-alpine), .nvmrc says 26; change both together`]);
  for (const tag of [`26-alpine${digest('a')}`, `26-alpine${digest('b')}`, `26.3-alpine${digest('b')}`, '26']) {
    assert.deepEqual(imageProblems('26\n', DOCKERFILE, file(tag)), [], tag);
  }
  assert.equal(imageProblems('26\n', DOCKERFILE, file('alpine')).length, 1, 'a tag without a version cannot be compared');
  assert.equal(imageProblems('26\n', DOCKERFILE, 'FROM nginx:1.31-alpine\n').length, 1, 'no node image');
});

test('.nvmrc holds one line with only a major version', () => {
  assert.equal(nvmrcMajor('26\n'), '26');
  for (const text of ['', 'v26\n', '26.3\n', '26 # CI\n', '26\n24\n', 'lts/*\n']) assert.equal(nvmrcMajor(text), null, JSON.stringify(text));
  assert.equal(imageProblems('26.3\n', DOCKERFILE, 'FROM node:26-alpine\n').length, 1);
});

test('the lists of paths are read on one line and over several', () => {
  assert.deepEqual(pathLists("on:\n  push:\n    paths: ['docs/**', .nvmrc]\n"), [['docs/**', '.nvmrc']]);
  assert.deepEqual(pathLists('on:\n  pull_request:\n    paths:\n      - a/**\n      # why\n      - .nvmrc\n  push:\n'), [['a/**', '.nvmrc']]);
});
