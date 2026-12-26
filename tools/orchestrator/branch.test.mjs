import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const SCRIPT = resolve('tools/orchestrator/branch.sh');

test('committed notes do not stop the switch to the branch, and the notes of this run win', () => {
  const dir = mkdtempSync(join(tmpdir(), 'branch-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  const notes = join(dir, '.agent', 'progress.md');
  const commit = (text) => {
    writeFileSync(notes, text);
    git('add', '-f', '.agent/progress.md');
    git('commit', '-qm', text);
  };
  const run = (branch) => execFileSync('bash', [SCRIPT.replaceAll('\\', '/')], { cwd: dir, env: { ...process.env, BRANCH: branch, REMOTE_URL: '.' } });
  try {
    git('init', '-q', '-b', 'main');
    mkdirSync(join(dir, '.agent'));
    commit('of main');
    git('checkout', '-q', '-b', 'feature/1-a');
    commit('of the branch');
    git('checkout', '-q', 'main');
    writeFileSync(notes, 'of this run');

    run('feature/1-a');
    assert.equal(git('branch', '--show-current'), 'feature/1-a');
    assert.equal(git('log', '-1', '--format=%s'), 'of the branch');
    assert.equal(readFileSync(notes, 'utf8'), 'of this run');

    run('feature/2-new');
    assert.equal(git('branch', '--show-current'), 'feature/2-new');
    assert.equal(readFileSync(notes, 'utf8'), 'of this run');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('notes and the trusted copy of main are never in the repository', () => {
  assert.equal(execFileSync('git', ['ls-files', '.agent', '.control'], { encoding: 'utf8' }), '');
});
