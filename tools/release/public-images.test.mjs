import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { IMAGES, main } from './public-images.mjs';

const REGISTRY = 'ghcr.io/someone/timetable';
const settings = (image) => `https://github.com/users/someone/packages/container/timetable%2F${image}/settings`;

/** Runs the check on a stand-in registry; `answer(kind, image, nth)` gives a status (default 200) or throws. */
async function run(answer = () => 200, args = [REGISTRY, '1.2.3']) {
  const requests = [];
  const lines = [];
  let pauses = 0;
  const fetch = async (url, { headers }) => {
    const { host, pathname, searchParams } = new URL(url);
    assert.equal(host, 'ghcr.io');
    const kind = pathname === '/token' ? 'token' : 'manifest';
    const image = kind === 'token'
      ? /^repository:someone\/timetable\/(\w+):pull$/.exec(searchParams.get('scope'))[1]
      : /^\/v2\/someone\/timetable\/(\w+)\/manifests\/1\.2\.3$/.exec(pathname)[1];
    const nth = requests.filter((r) => r.kind === kind && r.image === image).length + 1;
    requests.push({ kind, image, url, headers });
    const status = answer(kind, image, nth) ?? 200;
    return new Response(kind === 'token' ? '{"token":"anonymous"}' : '{}', { status });
  };
  const code = await main(args, { fetch, pause: async () => { pauses++; }, log: (line) => lines.push(line) });
  return { code, requests, lines, pauses, text: lines.join('\n') };
}

test('four public images: exit 0 and one line for each', async () => {
  const { code, lines, requests } = await run();
  assert.equal(code, 0);
  assert.deepEqual(lines.toSorted(), IMAGES.map((image) => `${REGISTRY}/${image}:1.2.3: public`).toSorted());
  assert.equal(requests.length, 8);
  for (const { headers } of requests.filter((r) => r.kind === 'manifest')) {
    assert.match(headers.Accept, /application\/vnd\.oci\.image\.index\.v1\+json/);
    assert.match(headers.Accept, /application\/vnd\.docker\.distribution\.manifest\.list\.v2\+json/);
  }
});

const PRIVATE = [
  ['403 for the token', ['auth'], 'token', 403],
  ['401 for the token of two images', ['server', 'client'], 'token', 401],
  ['403 for the manifest', ['export'], 'manifest', 403],
  ['404 for the manifest', ['client'], 'manifest', 404],
];
for (const [name, closed, kind, status] of PRIVATE) {
  test(`not public, ${name}: exit 1, its settings page, and the others are still checked`, async () => {
    const { code, lines, text, pauses } = await run((k, image) => (k === kind && closed.includes(image) ? status : 200));
    assert.equal(code, 1);
    assert.equal(pauses, 0, 'a clear answer is not asked for again');
    for (const image of IMAGES) {
      const line = lines.find((l) => l.startsWith(`${REGISTRY}/${image}:1.2.3: `));
      if (closed.includes(image)) assert.ok(line.includes(`not public (HTTP ${status}`) && line.includes(settings(image)), line);
      else assert.match(line, /: public$/);
    }
    assert.equal(text.split('/settings').length - 1, closed.length);
  });
}

for (const kind of ['token', 'manifest']) {
  test(`503 twice and then 200 for the ${kind} is public`, async () => {
    const { code, pauses } = await run((k, image, nth) => (k === kind && image === 'server' && nth < 3 ? 503 : 200));
    assert.equal(code, 0);
    assert.equal(pauses, 2);
  });
}

const SILENT = { 503: () => 503, 429: () => 429, 'a network error': () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }); } };
for (const [name, fail] of Object.entries(SILENT)) {
  for (const kind of ['token', 'manifest']) {
    test(`${name} three times for the ${kind}: exit 1 with "no answer", nothing about the visibility`, async () => {
      const { code, text, requests, pauses } = await run((k, image) => (k === kind && image === 'export' ? fail() : 200));
      assert.equal(code, 1);
      assert.equal(requests.filter((r) => r.kind === kind && r.image === 'export').length, 3);
      assert.equal(pauses, 2);
      assert.match(text, /export:1\.2\.3: no answer/);
      assert.doesNotMatch(text, /not public|make it public|settings/);
    });
  }
}

test('no credentials: only the anonymous token of ghcr.io is sent', async (t) => {
  const before = { GH_TOKEN: process.env.GH_TOKEN, GITHUB_TOKEN: process.env.GITHUB_TOKEN };
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, { GH_TOKEN: 'secret-of-gh', GITHUB_TOKEN: 'secret-of-actions' });
  const { requests } = await run();
  assert.doesNotMatch(JSON.stringify(requests), /secret-of/);
  for (const { kind, headers } of requests) assert.equal(headers.Authorization, kind === 'token' ? undefined : 'Bearer anonymous');
  const script = readFileSync('tools/release/public-images.mjs', 'utf8');
  assert.doesNotMatch(script, /process\.env|GH_TOKEN|GITHUB_TOKEN|node:fs|node:child_process|\.docker\/|config\.json/, 'it reads neither variables nor files');
});

test('a missing argument or another registry: exit 1 with the usage line', async () => {
  for (const args of [[], [REGISTRY], ['docker.io/someone/timetable', '1.2.3']]) {
    const { code, lines, requests } = await run(undefined, args);
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /^Usage: node tools\/release\/public-images\.mjs ghcr\.io\/<owner>\/<repo> <version>$/);
    assert.equal(requests.length, 0);
  }
  const { status, stdout } = spawnSync(process.execPath, ['tools/release/public-images.mjs', REGISTRY], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stdout, /^Usage: /);
});

test('release.yml checks after the last list of contents and before latest moves, and cannot be ignored', () => {
  const release = readFileSync('.github/workflows/release.yml', 'utf8').replaceAll('\r\n', '\n');
  const at = release.indexOf('node tools/release/public-images.mjs');
  assert.ok(release.indexOf('output-file: sbom-client.spdx.json') < at && at < release.indexOf(':latest'));
  assert.equal(release.split('node tools/release/public-images.mjs').length, 2);
  const step = release.split(/^ {6}- /m).find((s) => s.includes('public-images.mjs'));
  assert.doesNotMatch(step, /continue-on-error|TOKEN|secrets\.|github\.token|\|\| true|^\s+if:/m);
});
