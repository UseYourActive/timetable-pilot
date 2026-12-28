// Base images are pinned by digest (#467, OpenSSF Scorecard Pinned-Dependencies), and Dependabot keeps every pin fresh.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dependabotDockerDirs, dockerfiles, unpinned } from './images.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, 'utf8');
const NODE = 'node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f';

test('the client Dockerfile as it was before #467 has two images without a digest', () => {
  const before = 'FROM node:24-alpine AS build\nRUN npm ci\n\nFROM nginx:1.29-alpine\nCOPY --from=build /a /b\n';
  assert.deepEqual(unpinned(before), [
    { line: 1, image: 'node:24-alpine' },
    { line: 4, image: 'nginx:1.29-alpine' },
  ]);
});

test('a digest pins an image, also with a platform; stages and scratch are no images', () => {
  const file = `FROM --platform=linux/amd64 ${NODE} AS build\nFROM build AS test\nfrom scratch\nFROM eclipse-temurin:21-jre`;
  assert.deepEqual(unpinned(file), [{ line: 4, image: 'eclipse-temurin:21-jre' }]);
});

test('a short or wrong digest does not count as a pin', () => {
  assert.equal(unpinned('FROM node:24-alpine@sha256:deb5d667').length, 1);
});

test('every Dockerfile of the repository pins its base images by digest', () => {
  const files = dockerfiles(root);
  assert.ok(files.includes('frontend/Dockerfile'), 'the client Dockerfile is found');
  const found = files.flatMap((f) => unpinned(read(f)).map((u) => `${f}:${u.line} ${u.image}`));
  assert.deepEqual(found, [], 'pin with <image>:<tag>@sha256:<digest>, as Scorecard suggests');
});

test('Dependabot watches the directory of every Dockerfile, so the digests are updated', () => {
  const dirs = dependabotDockerDirs(read('.github/dependabot.yml')).map((d) => d.replace(/^\/|\/$/g, ''));
  const missing = dockerfiles(root).map((f) => dirname(f)).filter((d) => !dirs.includes(d === '.' ? '' : d));
  assert.deepEqual(missing, []);
});

test('the docker block of dependabot.yml is read with one directory or a list', () => {
  const one = 'updates:\n  - package-ecosystem: npm\n    directory: /x\n  - package-ecosystem: docker\n    directory: /a\n';
  assert.deepEqual(dependabotDockerDirs(one), ['/a']);
  const list = 'updates:\n  - package-ecosystem: docker\n    directories: [/a, "/b"]\n';
  assert.deepEqual(dependabotDockerDirs(list), ['/a', '/b']);
});
