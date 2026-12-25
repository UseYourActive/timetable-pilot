import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contextOf, prepare } from './eval.mjs';
import { judgeTickets, readTickets } from './judge.mjs';
import { loadTasks } from './tasks.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..', '..');
const tasks = loadTasks(join(here, 'tasks'));
const task = (id) => tasks.find((t) => t.id === id);
const good = readTickets(join(here, 'fixtures', 'tickets-good'));
const exists = (p) => existsSync(join(root, p));
const failed = (verdict, re) => verdict.checks.filter((c) => !c.ok && re.test(c.name));

test('a builder sees the ticket, the scope and the interface, but never the hidden tests', () => {
  const t = task('build-sonar-plan');
  const text = contextOf(t);
  assert.ok(text.startsWith(readFileSync(join(t.dir, t.ticket), 'utf8').trim()));
  assert.ok(text.includes(`Scope of this run: ${t.scope}`));
  for (const line of t.interface) assert.ok(text.includes(`- ${line}`), line);
  const hidden = readFileSync(join(t.dir, 'hidden', t.hidden[0]), 'utf8');
  assert.ok(!text.includes(hidden.split('\n').find((l) => l.includes('test('))), 'no hidden test leaks into the context');
});

test('a reviewer sees the ticket and the PR it closes', () => {
  const t = task('review-sonar-empty-test');
  const text = contextOf(t);
  assert.match(text, /^# Ticket #77:/);
  assert.match(text, /# PR #121\n\nCloses #77$/);
  assert.ok(!text.includes(t.planted) && !text.includes('proves nothing'), 'the planted defect is not described to the reviewer');
});

test('the ticket writer sees the idea, and the improvement label only for ideas from the loop', () => {
  const t = task('tickets-feasibility');
  const text = contextOf(t);
  assert.ok(text.startsWith(`# Idea\n\n${readFileSync(join(t.dir, t.idea), 'utf8').trim()}`));
  assert.match(text, /Labels of the idea: idea, improvement$/);
  assert.doesNotMatch(contextOf({ ...t, improvement: false }), /Labels of the idea/);
});

test('the ticket judge checks priority, the improvement label and every key fact of the idea', () => {
  const t = task('tickets-feasibility');
  const relabel = (labels) => good.map((g) => ({ ...g, labels }));
  const base = ['agent:ready', 'type:feature', 'role:backend-developer', 'improvement'];
  assert.equal(judgeTickets({ tickets: relabel([...base, 'P3']), task: t, exists }).score, 1);
  assert.equal(failed(judgeTickets({ tickets: relabel([...base, 'P1']), task: t, exists }), /labels/).length, 1, 'an improvement is never P0 or P1');
  assert.equal(failed(judgeTickets({ tickets: relabel(base.filter((l) => l !== 'improvement').concat('P2')), task: t, exists }), /labels/).length, 1);
  assert.equal(failed(judgeTickets({ tickets: relabel([...base, 'P2', 'P3']), task: t, exists }), /labels/).length, 1, 'one priority');
  assert.equal(failed(judgeTickets({ tickets: relabel([...base, 'P2']), task: { ...t, improvement: false }, exists }), /labels/).length, 0);
  const forgot = good.map((g) => ({ ...g, body: g.body.replaceAll('WeeklyLoadCheck', 'the old check') }));
  assert.deepEqual(failed(judgeTickets({ tickets: forgot, task: t, exists }), /^mentions/).map((c) => c.name), ['mentions WeeklyLoadCheck']);
  const many = Array.from({ length: 4 }, (_, i) => ({ ...good[0], file: `${i}.md` }));
  assert.equal(failed(judgeTickets({ tickets: many, task: t, exists }), /tickets \(got 4\)/).length, 1, 'too many tickets');
});

test('the stored results of the ticket writer are in the repository, not ignored with .agent/', () => {
  const files = execFileSync('git', ['-C', root, 'ls-files', 'tools/agent-eval/fixtures'], { encoding: 'utf8' });
  assert.match(files, /fixtures\/tickets-good\/\.agent\/tickets\/1\.md/);
  assert.match(files, /fixtures\/tickets-bad\/\.agent\/tickets\/1\.md/);
});

// A small history: start -> solution (merged later) on main, plus a tag and a second branch. CI clones shallow, so the
// real task commits are not there; this repository stands in for them.
function history() {
  const src = mkdtempSync(join(tmpdir(), 'eval-src-'));
  const sh = (...a) => execFileSync('git', ['-C', src, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { encoding: 'utf8' }).trim();
  sh('init', '-q', '-b', 'main');
  writeFileSync(join(src, 'a.txt'), 'start\n');
  sh('add', '.'); sh('commit', '-qm', 'start');
  const start = sh('rev-parse', 'HEAD');
  writeFileSync(join(src, 'solution.mjs'), 'export const answer = 42;\n');
  sh('add', '.'); sh('commit', '-qm', 'feat: the solution (#77)');
  const solution = sh('rev-parse', 'HEAD');
  sh('tag', 'v1'); sh('branch', 'other');
  const taskDir = mkdtempSync(join(tmpdir(), 'eval-task-'));
  writeFileSync(join(taskDir, 'ticket.md'), '# Ticket #77: x\n');
  const roles = mkdtempSync(join(tmpdir(), 'eval-roles-'));
  writeFileSync(join(roles, 'backend-developer.md'), 'role\n');
  return { src, start, solution, taskDir, roles, cleanup: () => [src, taskDir, roles].forEach((d) => rmSync(d, { recursive: true, force: true })) };
}

function refsOf(dir) {
  return execFileSync('git', ['-C', dir, 'for-each-ref', '--format=%(refname) %(objectname)'], { encoding: 'utf8' }).trim().split('\n');
}
const hasObject = (dir, sha) => { try { execFileSync('git', ['-C', dir, 'cat-file', '-e', sha], { stdio: 'ignore' }); return true; } catch { return false; } };

test('a prepared build task holds nothing newer than its start commit, and origin/main is that commit', () => {
  const h = history();
  const t = { id: 'b', kind: 'build', commit: h.start, dir: h.taskDir, ticket: 'ticket.md', scope: 's', interface: ['i'] };
  const dir = prepare(t, h.roles, h.src);
  try {
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
    assert.equal(git('rev-parse', 'origin/main'), h.start);
    assert.equal(git('rev-parse', 'HEAD'), h.start);
    assert.deepEqual(refsOf(dir).sort(), [`refs/heads/feature/eval-b ${h.start}`, `refs/remotes/origin/main ${h.start}`].sort());
    assert.equal(git('remote'), '', 'no remote to fetch the solution from');
    assert.ok(!hasObject(dir, h.solution), 'the merged solution is not in the object store');
    assert.equal(git('log', '--all', '--grep', '#77', '--oneline'), '');
    assert.ok(existsSync(join(dir, '.control', 'agents', 'roles', 'backend-developer.md')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    h.cleanup();
  }
});

test('a prepared review task has the PR on top and origin/main at its base, nothing newer', () => {
  const h = history();
  const later = execFileSync('git', ['-C', h.src, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'later on main'], { encoding: 'utf8' })
    && execFileSync('git', ['-C', h.src, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const t = { id: 'r', kind: 'review', base: h.start, head: h.solution, pr: 121, source: 'Ticket #77', dir: h.taskDir, ticket: 'ticket.md' };
  const dir = prepare(t, h.roles, h.src);
  try {
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
    assert.equal(git('rev-parse', 'origin/main'), h.start);
    assert.equal(git('rev-parse', 'HEAD'), h.solution);
    assert.deepEqual(refsOf(dir).sort(), [`refs/heads/pr ${h.solution}`, `refs/remotes/origin/main ${h.start}`].sort());
    assert.ok(!hasObject(dir, later), 'later commits of main are not in the object store');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    h.cleanup();
  }
});
