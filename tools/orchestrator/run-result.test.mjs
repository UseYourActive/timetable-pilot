import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analysisOf, buildPrompt, modeOf, needsBackup, proposals, slug, withoutAttribution } from './run-result.mjs';

test('the backup key is only for limits, logins and runs that never began', () => {
  const log = (result) => JSON.stringify([{ type: 'assistant', text: 'rate limit tests' }, { type: 'result', result }]);
  assert.equal(needsBackup({ outcome: 'success', executionLog: '' }), false);
  assert.equal(needsBackup({ outcome: 'failure', executionLog: '' }), true);
  assert.equal(needsBackup({ outcome: 'failure', executionLog: log("You've hit your session limit") }), true);
  assert.equal(needsBackup({ outcome: 'failure', executionLog: log('max turns') }), false);
});

test('modes and branch names', () => {
  assert.equal(modeOf('code-reviewer'), 'review');
  assert.equal(modeOf('ticket-writer'), 'tickets');
  assert.equal(modeOf('debugger'), 'build');
  assert.equal(slug('[F8] Plan regular & resit exams'), 'plan-regular-resit-exams');
  assert.equal(slug('Изпити'), 'ticket');
});

test('prompts name the role, the reason and the PR', () => {
  const text = buildPrompt({ role: 'code-reviewer', reason: 'review-needed', pr: 5 });
  assert.match(text, /roles\/code-reviewer\.md/);
  assert.match(text, /PR #5/);
  assert.match(buildPrompt({ role: 'debugger', reason: 'checks-failed' }), /log-failed/);
});

test('attribution lines never reach GitHub', () => {
  const text = 'Adds login\n\nCo-Authored-By: Someone <a@b.c>\n🤖 Generated with X\nLast line';
  assert.equal(withoutAttribution(text), 'Adds login\n\nLast line');
  const result = JSON.parse(withoutAttribution(JSON.stringify({ done: true, title: 'feat: x', summary: text })));
  assert.equal(result.summary, 'Adds login\n\nLast line');
  assert.equal(result.title, 'feat: x');
});

test('a repeated analysis finds its ticket, and only in comments of a bot', () => {
  const comment = (type, body) => ({ user: { type }, body });
  assert.equal(analysisOf([]), null);
  assert.equal(analysisOf([comment('Bot', 'Rebased'), comment('Bot', 'Analysis: #58 (safe)')]), 58);
  assert.equal(analysisOf([comment('User', 'Analysis: #1 (safe)')]), null);
});

test('proposed ideas become tickets for the judge, without repeating a title', () => {
  const idea = { title: 'A', problem: 'p', idea: 'i', benefit: 'b', effort: 'e' };
  const made = proposals([idea, { ...idea, title: 'B' }], new Set(['B']));
  assert.deepEqual(made.map((x) => x.title), ['A']);
  assert.deepEqual(made[0].labels, ['idea:proposed', 'improvement']);
  assert.match(made[0].body, /## Problem\np\n\n## Idea\ni/);
  assert.deepEqual([modeOf('innovator'), modeOf('idea-judge'), modeOf('debugger')], ['ideas', 'judge', 'build']);
});
