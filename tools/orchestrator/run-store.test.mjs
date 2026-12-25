import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRecords, parseBatch } from './run-store.mjs';

test('the batch output of git gives the records; broken or missing files are left out', () => {
  const entry = (text) => `abc blob ${Buffer.byteLength(text)}\n${text}\n`;
  const out = Buffer.from(entry('{"role":"a","note":"ж"}') + entry('{broken') + 'FETCH_HEAD:x missing\n' + entry('{"role":"b"}'));
  assert.deepEqual(parseBatch(out), [{ role: 'a', note: 'ж' }, { role: 'b' }]);
  assert.deepEqual(parseBatch(Buffer.alloc(0)), []);
});

test('records are read from the data branch, from a day on', () => {
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  const root = mkdtempSync(join(tmpdir(), 'runs-'));
  const data = join(root, 'data');
  mkdirSync(join(data, 'runs', '2026-12-01'), { recursive: true });
  mkdirSync(join(data, 'runs', '2026-12-20'), { recursive: true });
  writeFileSync(join(data, 'runs', '2026-12-01', '1-1.json'), '{"runId":1}');
  writeFileSync(join(data, 'runs', '2026-12-20', '2-1.json'), '{"runId":2}');
  writeFileSync(join(data, 'runs', '2026-12-20', '3-1.json'), '{"runId":3}');
  git(data, 'init', '-q', '-b', 'agent-runs');
  git(data, 'add', '.');
  git(data, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'runs');
  const work = join(root, 'work');
  mkdirSync(work);
  git(work, 'init', '-q');
  const cwd = process.cwd();
  process.chdir(work);
  try {
    const ids = (since) => loadRecords({ remote: data, token: '', since }).map((r) => r.runId).sort();
    assert.deepEqual(ids(), [1, 2, 3]);
    assert.deepEqual(ids('2026-12-18'), [2, 3]);
    assert.deepEqual(ids('2026-12-25'), []);
    git(data, 'branch', '-m', 'agent-runs', 'other');
    assert.deepEqual(ids(), [], 'no data branch yet: no records');
  } finally {
    process.chdir(cwd);
  }
});

test('the improver starts from the summary and names its numbers in the PR', () => {
  const role = readFileSync(new URL('../../agents/roles/improver.md', import.meta.url), 'utf8');
  assert.match(role, /node \.control\/tools\/orchestrator\/run-stats\.mjs/);
  assert.match(role, /table in the PR/);
});
