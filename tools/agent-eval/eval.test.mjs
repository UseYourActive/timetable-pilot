import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contextOf } from './eval.mjs';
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
