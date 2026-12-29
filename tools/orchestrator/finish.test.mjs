// Runs finish.mjs as agent.yml does, with an answer of GitHub made up here: no request leaves the machine.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const FINISH = fileURLToPath(new URL('./finish.mjs', import.meta.url));
const FAKE = `import { appendFileSync } from 'node:fs';
globalThis.fetch = async (url, { method, body }) => {
  appendFileSync('requests.txt', JSON.stringify({ method, path: new URL(url).pathname, body: body && JSON.parse(body) }) + '\\n');
  const list = method === 'GET' && /\\/(pulls|issues|comments)$/.test(new URL(url).pathname);
  return new Response(JSON.stringify(list ? [] : { ahead_by: 1, body: '## Acceptance criteria\\n- [ ] One' }), { status: 200 });
};`;

/** One finished build of `role`; returns its exit code, its output and the pull requests it opened. */
function finish({ role, issue = '', checked = true, changed = true, criteria }) {
  const dir = mkdtempSync(join(tmpdir(), 'finish-'));
  try {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd: dir, encoding: 'utf8' }).trim();
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'x');
    mkdirSync(join(dir, '.run'));
    writeFileSync(join(dir, '.run/check.json'), JSON.stringify({ state: 'passed', tree: checked ? git('rev-parse', 'HEAD^{tree}') : 'older' }));
    writeFileSync(join(dir, 'fake.mjs'), FAKE);
    const run = spawnSync(process.execPath, ['--import', './fake.mjs', FINISH], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH, GH_TOKEN: 'none', GITHUB_REPOSITORY: 'o/r', GITHUB_REPOSITORY_OWNER: 'o', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1',
        ROLE: role, MODE: 'build', ISSUE: issue, PR: '', REASON: issue ? 'start' : 'scheduled', BRANCH: 'work', CHANGED: String(changed),
        PLAN_OUTCOME: 'success', CRITERIA: issue ? '["One"]' : '[]', STARTED: '2026-12-29T09:00:00Z', MODEL_STARTED: '2026-12-29T09:00:10Z',
        RESULT: JSON.stringify({ done: true, title: 'fix: x', summary: 's', criteria }),
      },
    });
    const requests = readFileSync(join(dir, 'requests.txt'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    return { code: run.status, output: run.stdout + run.stderr, opened: requests.filter((r) => r.method === 'POST' && r.path === '/repos/o/r/pulls') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const OWN = [{ criterion: 'One focused change with the table', proof: 'node --test' }];

test('the finished work of a daily role gets its pull request, also when it lists criteria of its role', () => {
  const run = finish({ role: 'improver', criteria: OWN });
  assert.equal(run.code, 0, run.output);
  assert.equal(run.opened.length, 1, run.output);
});

test('a builder with a ticket still needs a proof for each criterion of the ticket', () => {
  const run = finish({ role: 'backend-developer', issue: '5', criteria: OWN });
  assert.equal(run.opened.length, 0);
  assert.match(run.output, /proofs are incomplete/);
  assert.equal(run.code, 0, 'the comment on the ticket tells the next run');
  assert.equal(finish({ role: 'backend-developer', issue: '5', criteria: [{ criterion: 'One', proof: 'node --test' }] }).opened.length, 1);
});

test('refused work of a daily role ends red, because no ticket shows the reason; a run without a change does not', () => {
  const run = finish({ role: 'improver', checked: false });
  assert.equal(run.opened.length, 0);
  assert.equal(run.code, 1, run.output);
  assert.match(run.output, /::error::The work of improver got no pull request/);
  assert.equal(finish({ role: 'improver', checked: false, changed: false }).code, 0);
});
