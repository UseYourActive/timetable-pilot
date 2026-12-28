import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { decide, LABEL } from './decide.mjs';
import {
  afterBuild, analysisOf, buildPrompt, dispatchInputs, followUpIssues, forgotten, modeOf, needsBackup, proposals, resultOf, slug, withoutAttribution,
} from './run-result.mjs';

const here = (file) => new URL(file, import.meta.url);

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
  assert.match(buildPrompt({ role: 'debugger', reason: 'checks-failed' }), /search_sonar_issues_in_projects/);
});

test('builders, the debugger and the UI tester are pointed to the setup and the quick check', () => {
  for (const role of ['backend-developer', 'frontend-developer', 'debugger']) {
    const text = buildPrompt({ role, reason: 'start' });
    assert.match(text, /tools\/workspace\/setup\.mjs --wait/);
    assert.match(text, /tools\/workspace\/check\.mjs/);
  }
  const ui = buildPrompt({ role: 'ui-tester', reason: 'review-needed', pr: 3 });
  assert.match(ui, /setup\.mjs --wait/);
  assert.doesNotMatch(ui, /check\.mjs/);
  assert.doesNotMatch(buildPrompt({ role: 'code-reviewer', reason: 'review-needed', pr: 3 }), /setup\.mjs/);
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

test('the orchestrator never sets the rehearsal switch', () => {
  const inputs = dispatchInputs({ type: 'run', role: 'debugger', issue: 7, pr: null, reason: 'resume', rehearse: true });
  assert.deepEqual(inputs, { role: 'debugger', issue: '7', pr: '', reason: 'resume' });
  assert.match(readFileSync(here('run.mjs'), 'utf8'), /const inputs = dispatchInputs\(action\);/);
  const scripts = readdirSync(here('.')).filter((f) => /\.(mjs|sh)$/.test(f) && !f.endsWith('.test.mjs') && f !== 'rehearse-limit.sh');
  for (const file of scripts) assert.doesNotMatch(readFileSync(here(file), 'utf8'), /rehearse[-_]limit/i, file);
  const workflow = readFileSync(here('../../.github/workflows/agent.yml'), 'utf8');
  assert.match(workflow, /^ {6}rehearse-limit: \{ type: boolean, default: false \}$/m);
  for (const file of readdirSync(here('../../.github/workflows')).filter((f) => f !== 'agent.yml')) {
    assert.doesNotMatch(readFileSync(here(`../../.github/workflows/${file}`), 'utf8'), /rehearse-limit/, file);
  }
});

test('a run that ends at the limit rests with agent:waiting and is later resumed', () => {
  const stopped = { planOutcome: 'failure', backupOutcome: 'skipped', raw: '' };
  assert.equal(resultOf(stopped), null);
  assert.equal(resultOf({ ...stopped, raw: '{"done":true}' }), null); // an unfinished step has no answer
  assert.deepEqual(afterBuild({ result: resultOf(stopped), changed: true, pr: '' }), { openPr: false, rest: true });

  const now = 10_000_000;
  const issue = (updatedAt) => ({ number: 80, labels: [LABEL.waiting], body: '', milestone: 1, updatedAt, trusted: true });
  const state = (updatedAt) => ({ enabled: true, running: [], now, issues: [issue(updatedAt)], prs: [], closedIssues: new Set() });
  assert.equal(decide(state(now - 10 * 60_000)), null);
  assert.deepEqual(decide(state(now - 31 * 60_000)), { type: 'run', role: 'backend-developer', issue: 80, pr: null, reason: 'resume' });
  assert.match(buildPrompt({ role: 'backend-developer', reason: 'resume' }), /do not start over/);
});

test('a finished build opens its PR; unfinished or unchanged work rests', () => {
  const done = resultOf({ planOutcome: 'success', raw: JSON.stringify({ done: true, title: 't', summary: 's' }) });
  assert.equal(done.done, true);
  assert.deepEqual(resultOf({ planOutcome: 'failure', backupOutcome: 'success', raw: '{"done":false}' }), { done: false });
  assert.deepEqual(afterBuild({ result: done, changed: true, pr: '' }), { openPr: true, rest: false });
  assert.deepEqual(afterBuild({ result: done, changed: false, pr: '' }), { openPr: true, rest: false });
  assert.deepEqual(afterBuild({ result: done, changed: false, pr: '12' }), { openPr: true, rest: true });
  assert.deepEqual(afterBuild({ result: done, changed: true, pr: '12' }), { openPr: true, rest: false });
  assert.deepEqual(afterBuild({ result: { done: false }, changed: true, pr: '' }), { openPr: false, rest: false });
  assert.deepEqual(afterBuild({ result: { done: false }, changed: false, pr: '12' }), { openPr: false, rest: true });
  assert.deepEqual(afterBuild({ result: { done: false }, changed: false, pr: '' }), { openPr: true, rest: false }, 'it may wait for its own PR');
  assert.deepEqual(afterBuild({ result: null, changed: false, pr: '' }), { openPr: false, rest: true }, 'a crash or reached limit opens nothing');
});

test('builders and the code reviewer are asked for a proof or a verdict per criterion', async () => {
  const { SCHEMAS } = await import('./run-result.mjs');
  assert.deepEqual(SCHEMAS.build.properties.criteria.items.required, ['criterion', 'proof']);
  assert.deepEqual(SCHEMAS.review.properties.criteria.items.properties.verdict.enum, ['confirmed', 'rejected']);
  assert.match(buildPrompt({ role: 'backend-developer', reason: 'start' }), /word for word, with its proof/);
  assert.match(buildPrompt({ role: 'backend-developer', reason: 'start' }), /Never change the criteria/);
  assert.match(buildPrompt({ role: 'code-reviewer', reason: 'review-needed', pr: 2 }), /confirm or reject every acceptance criterion/);
  assert.doesNotMatch(buildPrompt({ role: 'security-reviewer', reason: 'review-needed', pr: 2 }), /confirm or reject/);
});

test('work for another ticket becomes an idea with a label, never a ticket nobody starts', () => {
  const made = followUpIssues([{ title: 'A', body: 'x' }, { title: 'B', body: 'y' }], new Set(['B']), 99);
  assert.deepEqual(made, [{ title: 'A', labels: ['idea'], body: 'x\n\nFound while working on #99.' }]);
  assert.match(buildPrompt({ role: 'backend-developer', reason: 'start' }), /Never create tickets yourself/);
  const open = (number, extra) => ({ number, user: { login: 'bot' }, labels: [], ...extra });
  assert.deepEqual(forgotten([open(1), open(2, { labels: [{}] }), open(3, { user: { login: 'owner' } }), open(4, { pull_request: {} })], 'bot'), [1]);
});

const report = { criterion: 'The page loads in 1 s', reason: 'The annotation asks for a printed sheet only', proof: 'docs/annotation.md:12', proposal: 'Drop the criterion' };

test('a builder and a reviewer may return blocked with criterion, reason, proof and proposal', async () => {
  const { SCHEMAS, blockedOf, BLOCKED_MARK } = await import('./run-result.mjs');
  for (const mode of ['build', 'review']) {
    assert.deepEqual(SCHEMAS[mode].properties.blocked.required, ['criterion', 'reason', 'proof', 'proposal']);
  }
  for (const role of ['backend-developer', 'code-reviewer']) {
    const { blocked, comment } = blockedOf({ done: false, blocked: report }, role);
    assert.equal(blocked, true);
    assert.ok(comment.startsWith(BLOCKED_MARK));
    assert.match(comment, new RegExp(role));
    for (const part of Object.values(report)) assert.ok(comment.includes(part));
  }
});

test('blocked without a proof counts as unfinished work, from a builder and from a reviewer', async () => {
  const { blockedOf } = await import('./run-result.mjs');
  for (const role of ['backend-developer', 'security-reviewer']) {
    for (const proof of [undefined, '', '   ']) {
      const { blocked, comment } = blockedOf({ approve: true, blocked: { ...report, proof } }, role);
      assert.equal(blocked, false);
      assert.match(comment, /without proof.*unfinished work/s);
    }
  }
  assert.deepEqual(blockedOf({ done: true }, 'backend-developer'), { blocked: false, comment: null });
});

test('prompts say when to report blocked and when to go on trying', () => {
  for (const role of ['backend-developer', 'code-reviewer', 'ui-tester']) {
    const text = buildPrompt({ role, reason: 'start', pr: 5 });
    assert.match(text, /Return `blocked` only when you know/);
    assert.match(text, /go on trying/);
    assert.match(text, /Never decide from the number of earlier runs/);
  }
  assert.match(buildPrompt({ role: 'ticket-writer', reason: 'blocked' }), /Blocked tickets/);
});

test('the decision of the ticket writer is one of four answers, and the ticket keeps its branch', async () => {
  const { SCHEMAS, DECISIONS, decisionComment, branchOf } = await import('./run-result.mjs');
  assert.deepEqual(SCHEMAS.tickets.properties.decision.enum, ['correct', 'split', 'depend', 'possible']);
  assert.match(decisionComment({ decision: 'depend', summary: 'Depends on #12 now' }), new RegExp(`${DECISIONS.depend}.*branch and PR.*#12`, 's'));
  assert.equal(branchOf(209, 'A corrected title', ['refs/heads/feature/209-agents-say-when', 'refs/heads/feature/2090-other']), 'feature/209-agents-say-when');
  assert.equal(branchOf(209, 'Agents say', []), 'feature/209-agents-say');
  assert.equal(branchOf(20, 'New', ['refs/heads/feature/209-x']), 'feature/20-new');
});

test('the ticket writer is told never to weaken the annotation, a test or a threshold, and has an example of each answer', () => {
  const role = readFileSync(here('../../agents/roles/ticket-writer.md'), 'utf8');
  const section = role.slice(role.indexOf('## Blocked tickets'), role.indexOf('## Finished when'));
  assert.match(section, /Never weaken a requirement of `docs\/annotation\.md`, a test or a threshold/);
  for (const answer of ['correct', 'split', 'depend', 'possible']) assert.match(section, new RegExp(`\\*\\*\`${answer}\`:\\*\\*.*\\*Example:`));
  assert.match(role, /## Never[\s\S]*Weaken a requirement of `docs\/annotation\.md`, a test or a threshold/);
  const readme = readFileSync(here('../../docs/agents/README.md'), 'utf8');
  assert.match(readme, /## Blocked tickets[\s\S]*agent:blocked[\s\S]*ticket writer[\s\S]*own branch and PR/);
});

test('builders and reviewers know that waiting for another open ticket is blocked', () => {
  for (const run of [{ role: 'backend-developer', reason: 'start' }, { role: 'code-reviewer', reason: 'review-needed', pr: 1 }]) {
    assert.match(buildPrompt(run), /only after another open ticket is done is `blocked`/);
  }
});
