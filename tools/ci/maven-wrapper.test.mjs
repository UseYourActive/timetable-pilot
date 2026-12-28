// The Maven wrapper pins the Maven distribution it downloads (#88). Dependabot is not known to refresh
// the checksum when it bumps distributionUrl, and may drop keys it does not know; this test fails such a PR
// without downloading anything. The download itself is checked by every `./mvnw` run in CI.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lines = readFileSync(`${root}.mvn/wrapper/maven-wrapper.properties`, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));
const values = (key) => lines.filter((line) => line.split('=')[0].trim() === key).map((line) => line.slice(line.indexOf('=') + 1).trim());

test('the Maven distribution is pinned with exactly one SHA-512 of 128 lowercase hex characters', () => {
  const sums = values('distributionSha512Sum');
  assert.equal(sums.length, 1, 'one distributionSha512Sum line');
  assert.match(sums[0], /^[0-9a-f]{128}$/);
});

test('a SHA-256 of the distribution, kept from #72, is at most one line of 64 lowercase hex characters', () => {
  const sums = values('distributionSha256Sum');
  assert.ok(sums.length <= 1, 'at most one distributionSha256Sum line');
  for (const sum of sums) assert.match(sum, /^[0-9a-f]{64}$/);
});

test('the wrapper has no jar, so it carries no wrapper checksum', () => {
  assert.deepEqual(values('distributionType'), ['only-script']);
  assert.deepEqual(values('wrapperSha256Sum'), []);
  assert.deepEqual(values('wrapperSha512Sum'), []);
});

test('the distribution is a Maven bin zip from Maven Central', () => {
  const urls = values('distributionUrl');
  assert.equal(urls.length, 1);
  assert.match(urls[0], /^https:\/\/repo\.maven\.apache\.org\/maven2\/org\/apache\/maven\/apache-maven\/[^/]+\/apache-maven-[^/]+-bin\.zip$/);
});

test('both wrapper scripts validate the SHA-512 of the distribution', () => {
  for (const script of ['mvnw', 'mvnw.cmd']) {
    const text = readFileSync(`${root}${script}`, 'utf8');
    assert.match(text, /distributionSha512Sum/, script);
    assert.match(text, /Failed to validate Maven distribution/, script);
  }
});
