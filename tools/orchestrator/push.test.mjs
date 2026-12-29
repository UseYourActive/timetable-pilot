// The two pushes of an agent run (#821): every two minutes in the background, and once at the end.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SCRIPT = resolve('tools/orchestrator/push.sh');
const skip = process.platform === 'win32' && 'flock is not part of Git for Windows; the script runs on Linux only';

/** A repository with one commit and a remote whose pre-receive hook runs `hook`; `pushes` counts what reached the remote. */
async function withRemote(hook, body) {
  const dir = mkdtempSync(join(tmpdir(), 'push-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  const run = (command, args) => new Promise((done) => {
    const child = spawn(command, args, { cwd: dir, env: { ...process.env, BRANCH: 'work', REMOTE_URL: './remote.git', PUSH_PAUSE: '0' } });
    let output = '';
    child.stderr.on('data', (data) => { output += data; });
    child.on('close', (code) => done({ code, output }));
  });
  const log = join(dir, 'pushes.txt');
  try {
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'work');
    git('init', '-q', '--bare', 'remote.git');
    writeFileSync(join(dir, 'remote.git/hooks/pre-receive'), `#!/bin/sh\necho push >> '${log}'\n${hook}\n`, { mode: 0o755 });
    await body({ git, run, pushes: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0) });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('two pushes at the same moment: without the script one is refused, with it both succeed', { skip }, async () => {
  // The hook holds each push until the other one has reached the remote too, as on GitHub.
  const together = 'i=0; while [ "$(wc -l < ../pushes.txt)" -lt 2 ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done';
  await withRemote(together, async ({ run, pushes }) => {
    const plain = ['push', '-q', './remote.git', 'HEAD:refs/heads/work'];
    const results = await Promise.all([run('git', plain), run('git', plain)]);
    assert.equal(pushes(), 2);
    assert.deepEqual(results.map((r) => r.code).sort(), [0, 1]);
    assert.match(results.map((r) => r.output).join(''), /cannot lock ref|reference already exists/);
  });
  await withRemote('sleep 1', async ({ git, run, pushes }) => {
    const results = await Promise.all([run('bash', [SCRIPT]), run('bash', [SCRIPT])]);
    assert.deepEqual(results, [{ code: 0, output: '' }, { code: 0, output: '' }]);
    assert.equal(pushes(), 1, 'the second one waited and had nothing left to push');
    assert.equal(git('--git-dir=remote.git', 'rev-parse', 'work'), git('rev-parse', 'HEAD'));
  });
});

test('a refused push is tried again, and one that is always refused fails', { skip }, async () => {
  await withRemote('[ "$(wc -l < ../pushes.txt)" -ge 2 ]', async ({ run, pushes }) => {
    assert.equal((await run('bash', [SCRIPT])).code, 0);
    assert.equal(pushes(), 2);
  });
  await withRemote('exit 1', async ({ run, pushes }) => {
    assert.equal((await run('bash', [SCRIPT])).code, 1);
    assert.equal(pushes(), 3);
  });
});

test('an agent run pushes only through push.sh', () => {
  const workflow = readFileSync('.github/workflows/agent.yml', 'utf8');
  const checkpoint = readFileSync('tools/orchestrator/checkpoint.sh', 'utf8');
  for (const text of [workflow, checkpoint]) {
    assert.doesNotMatch(text.replace(/^\s*#.*$/gm, ''), /git push/);
    assert.match(text, /push\.sh/);
  }
});
