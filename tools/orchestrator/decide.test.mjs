import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beingChanged, decide, decideAll, decideWithReasons, dependencies, gateState, issueOfBranch, MAIN_REPAIR, notBefore, parseRun, requiredReviews, sameFailures } from './decide.mjs';

const NOW = 10_000_000;
const issue = (number, labels = ['agent:ready'], extra = {}) => ({
  number, labels, body: `## Where to look\n- \`src/${number}.ts\``, milestone: 1, updatedAt: 0, trusted: true, ...extra,
});
const pr = (extra = {}) => ({
  number: 50, branch: 'feature/7-login', checks: 'success', files: ['docs/a.md'], reviews: {},
  sameFailureCount: 0, conflicting: false, behind: false, ...extra,
});
const state = (extra = {}) => ({
  enabled: true, running: [], now: NOW, issues: [], prs: [], closedIssues: new Set(), ...extra,
});

test('does nothing when switched off, busy or idle', () => {
  const issues = [issue(1)];
  assert.equal(decide(state({ issues, enabled: false })), null);
  assert.equal(decide(state({ issues, running: [{ role: 'architect', issue: 9, pr: null }] })), null);
  assert.equal(decide(state()), null);
});

test('starts the most urgent ready ticket whose dependencies are closed', () => {
  const issues = [
    issue(1, ['agent:ready', 'P2']),
    issue(2, ['agent:ready', 'P0'], { body: 'Depends on: #9' }),
    issue(3, ['agent:ready', 'P1', 'role:frontend-developer']),
    issue(4, ['P0']),
  ];
  assert.deepEqual(decide(state({ issues })), {
    type: 'run', role: 'frontend-developer', issue: 3, pr: null, reason: 'start',
  });
  assert.equal(decide(state({ issues, closedIssues: new Set([9]) })).issue, 2);
});

test('a failing PR goes back to its builder, then to the debugger, and never gives up', () => {
  const issues = [issue(7, ['agent:working', 'role:solver-engineer'])];
  const at = (sameFailureCount) => decide(state({ issues, prs: [pr({ checks: 'failure', sameFailureCount })] }));
  assert.equal(at(0).role, 'solver-engineer');
  assert.equal(at(1).role, 'solver-engineer');
  assert.equal(at(2).role, 'debugger');
  assert.equal(at(500).role, 'debugger');
});

test('while a PR waits for its checks, a new ticket starts, but not without end', () => {
  const issues = [issue(7, ['agent:working']), issue(8)];
  const waiting = (n) => pr({ number: 50 + n, branch: `feature/${20 + n}-x`, checks: 'pending' });
  assert.equal(decide(state({ issues, prs: [pr({ checks: 'pending' })] })).issue, 8);
  assert.equal(decide(state({ issues: [issue(8)], prs: [waiting(1), waiting(2)] })).issue, 8);
  assert.equal(decide(state({ issues: [issue(8)], prs: [waiting(1), waiting(2), waiting(3)] })), null);
});

test('the thesis reviewer goes first, the other reviews start after its approval and stay required', () => {
  const issues = [issue(7, ['agent:working', 'role:frontend-developer'])];
  const files = ['frontend/src/App.tsx', 'thesis/chapters/4.4-user-interface.md'];
  const others = ['code-reviewer', 'ui-tester', 'designer'];
  const next = (reviews, running = []) => decideAll(state({ issues, running, slots: 10, prs: [pr({ files, reviews })] })).map((a) => a.role ?? a.type);
  assert.deepEqual(next({}), ['thesis-reviewer']);
  assert.deepEqual(next({}, [{ role: 'thesis-reviewer', issue: 7, pr: 50 }]), [], 'the others wait while it reads');
  assert.deepEqual(next({ 'thesis-reviewer': 'failure' }), ['frontend-developer'], 'a rejection goes to the builder at once');
  assert.deepEqual(next({ 'thesis-reviewer': 'success' }), others);
  assert.deepEqual(next({ 'thesis-reviewer': 'success', 'code-reviewer': 'success', designer: 'success' }), ['ui-tester'], 'none is left out');
  assert.deepEqual(next({ 'code-reviewer': 'success', 'ui-tester': 'success', designer: 'success' }), ['thesis-reviewer']);
});

test('the first failed job starts the repair, while others are still running', () => {
  const run = (name, conclusion) => ({ id: 1, name, status: conclusion ? 'completed' : 'in_progress', conclusion });
  const guard = [{ context: 'gate-guard', state: 'success' }];
  assert.equal(gateState([run('docs', 'failure'), run('mutation', null)], guard), 'failure');
  assert.equal(gateState([run('docs', 'success'), run('mutation', null)], guard), 'pending');
  assert.equal(gateState([run('docs', 'cancelled'), run('mutation', null)], guard), 'pending');
});

test('the same failure is recognised although the newest commit does not show all failures yet', () => {
  assert.equal(sameFailures(['docs'], [['docs', 'mutation'], [], ['docs']]), 2);
  assert.equal(sameFailures(['docs', 'backend'], [['docs']]), 0);
  assert.equal(sameFailures([], [['docs']]), 0);
});

test('reviews, returns requested changes, updates and merges', () => {
  const issues = [issue(7, ['agent:working'])];
  const next = (extra) => decide(state({ issues, prs: [pr(extra)] }));
  assert.equal(next({}).role, 'code-reviewer');
  assert.equal(next({ reviews: { 'code-reviewer': 'failure' } }).reason, 'changes-requested');
  const reviews = { 'code-reviewer': 'success' };
  assert.equal(next({ reviews, behind: true }).type, 'update-branch');
  assert.deepEqual(next({ reviews }), { type: 'merge', pr: 50, issue: 7 });
});

test('conflicts are fixed before anything else on the PR', () => {
  const action = decide(state({ issues: [issue(7)], prs: [pr({ conflicting: true, checks: 'pending' })] }));
  assert.equal(action.reason, 'merge-conflict');
});

test('a ticket out of tokens rests, then resumes', () => {
  const at = (updatedAt) => decide(state({ issues: [issue(7, ['agent:waiting'], { updatedAt })] }));
  assert.equal(at(NOW - 60_000), null);
  assert.equal(at(NOW - 31 * 60_000).reason, 'resume');
});

test('only trusted ideas become tickets', () => {
  assert.equal(decide(state({ issues: [issue(1, ['idea'], { trusted: false })] })), null);
  assert.equal(decide(state({ issues: [issue(1, ['idea'])] })).role, 'ticket-writer');
});

test('ignores PRs from branches that are not tickets', () => {
  assert.equal(decide(state({ prs: [pr({ branch: 'dependabot/npm/x' })] })), null);
});

test('PRs of scheduled agents are reviewed and merged too', () => {
  const own = { branch: 'maintenance/docs-keeper-2027-01-04' };
  assert.equal(decide(state({ prs: [pr(own)] })).role, 'code-reviewer');
  const reviews = { 'code-reviewer': 'success' };
  assert.deepEqual(decide(state({ prs: [pr({ ...own, reviews })] })), { type: 'merge', pr: 50, issue: null });
});

test('risky and visual changes need extra reviews', () => {
  assert.deepEqual(requiredReviews(['docs/a.md']), ['code-reviewer']);
  assert.deepEqual(requiredReviews(['.github/workflows/ci.yml']), ['code-reviewer', 'security-reviewer']);
  assert.deepEqual(requiredReviews(['frontend/src/App.tsx']), ['code-reviewer', 'ui-tester', 'designer']);
  assert.deepEqual(requiredReviews(['frontend/src/App.test.tsx']), ['code-reviewer']);
  assert.deepEqual(requiredReviews(['thesis/chapters/2-1-problem.md', 'thesis/diagrams/class.puml']), ['thesis-reviewer']);
  assert.deepEqual(requiredReviews(['thesis/rules.md', 'tools/thesis/build.mjs']), ['code-reviewer', 'thesis-reviewer', 'security-reviewer']);
  assert.deepEqual(requiredReviews([]), ['code-reviewer']);
});

test('a PR that changes a visible part of the client gets a design review, one with only logic or tests none', () => {
  for (const visible of ['frontend/src/pages/ImportPage.tsx', 'frontend/src/components/SheetView.tsx', 'frontend/src/theme.ts',
    'frontend/src/index.css', 'frontend/index.html', 'frontend/public/logo.svg']) {
    assert.ok(requiredReviews([visible]).includes('designer'), visible);
  }
  for (const hidden of ['frontend/src/lib/format.ts', 'frontend/src/api/schema.d.ts', 'frontend/src/pages/ImportPage.test.tsx',
    'frontend/src/theme.test.ts', 'frontend/vite.config.ts', 'frontend/package.json', 'timetable-app/src/main/java/A.java']) {
    assert.ok(!requiredReviews([hidden]).includes('designer'), hidden);
  }
  // The verdict of the designer counts like any other review
  const files = ['frontend/src/pages/ImportPage.tsx'];
  const all = { 'code-reviewer': 'success', 'ui-tester': 'success' };
  assert.deepEqual(decide(state({ issues: [issue(7, ['agent:working'])], prs: [pr({ files, reviews: all })] })).role, 'designer');
  const rejected = { ...all, designer: 'failure' };
  assert.deepEqual(decide(state({ issues: [issue(7, ['agent:working'])], prs: [pr({ files, reviews: rejected })] })).reason, 'changes-requested');
  assert.equal(decide(state({ issues: [issue(7, ['agent:working'])], prs: [pr({ files, reviews: { ...all, designer: 'success' } })] })).type, 'merge');
});

test('a ticket for a new page gets its mockup first, then it is built and reviewed; others do not wait', () => {
  const page = issue(7, ['agent:ready', 'role:frontend-developer', 'design:mockup']);
  assert.deepEqual(decide(state({ issues: [page] })), { type: 'run', role: 'designer', issue: 7, pr: null, reason: 'mockup' });
  // An interrupted mockup is drawn again, not built
  const resting = { ...page, labels: ['agent:waiting', 'role:frontend-developer', 'design:mockup'] };
  assert.deepEqual(decide(state({ issues: [resting], now: NOW + 3_600_000 })).reason, 'mockup');
  // With the mockup on the ticket (the label is gone) the frontend developer builds it
  const drawn = issue(7, ['agent:ready', 'role:frontend-developer']);
  assert.deepEqual(decide(state({ issues: [drawn] })), { type: 'run', role: 'frontend-developer', issue: 7, pr: null, reason: 'start' });
  // and its PR is reviewed by the designer among others
  const built = pr({ files: ['frontend/src/pages/NewPage.tsx'] });
  assert.ok(short({ issues: [issue(7, ['agent:working', 'role:frontend-developer'])], prs: [built], slots: 5 }).includes('designer 7'));
  // A ticket without a new page starts with its builder at once
  assert.equal(decide(state({ issues: [issue(8, ['agent:ready', 'role:frontend-developer'])] })).role, 'frontend-developer');
});

test('parses branches and dependencies', () => {
  assert.equal(issueOfBranch('feature/12-x'), 12);
  assert.equal(issueOfBranch('main'), null);
  assert.deepEqual(dependencies('Text #3\nDepends on: #1, #2'), [1, 2]);
});

test('a proposed idea is judged first, and only an accepted one gets tickets', () => {
  const action = (labels, extra) => decide(state({ issues: [issue(1, labels, extra)] }));
  assert.deepEqual([action(['idea:proposed']).role, action(['idea:proposed']).reason], ['idea-judge', 'judge']);
  assert.equal(action(['idea:proposed'], { trusted: false }), null);
  assert.equal(action(['idea', 'improvement']).role, 'ticket-writer');
});

test('an interrupted idea goes back to its own role, not to a developer', () => {
  const at = (label) => decide(state({ issues: [issue(1, [label, 'agent:waiting'])] }));
  assert.deepEqual([at('idea').role, at('idea').reason], ['ticket-writer', 'idea']);
  assert.deepEqual([at('idea:proposed').role, at('idea:proposed').reason], ['idea-judge', 'judge']);
});

test('a PR that fails for more than a day pauses between attempts and lets other tickets go on', () => {
  const HOUR = 3_600_000;
  const now = 1000 * HOUR;
  const at = (age, touched, extra) => decide(state({
    now,
    issues: [issue(7, ['agent:working'], { updatedAt: now - touched * HOUR }), issue(8)],
    prs: [pr({ checks: 'failure', createdAt: now - age * HOUR, updatedAt: now - touched * HOUR, ...extra })],
  }));
  assert.equal(at(2, 1).issue, 7);
  assert.equal(at(30, 1).issue, 8);
  assert.equal(at(30, 4).issue, 7);
  assert.equal(at(30, 1, { checks: 'success' }).role, 'code-reviewer');
});

const run = (role, issueNumber, prNumber = null) => ({ role, issue: issueNumber, pr: prNumber });
const short = (extra) => decideAll(state({ slots: 3, ...extra })).map((a) => `${a.type === 'run' ? a.role : a.type} ${a.issue ?? a.pr}`);

test('several tickets start at once, different kinds of work first, never more than the limit', () => {
  const issues = [
    issue(1), issue(2), issue(3, ['agent:ready', 'role:frontend-developer']), issue(4, ['agent:ready', 'role:solver-engineer']),
  ];
  assert.deepEqual(short({ issues }), ['backend-developer 1', 'frontend-developer 3', 'solver-engineer 4']);
  assert.deepEqual(short({ issues, running: [run('architect', 9), run('architect', 8)] }), ['backend-developer 1']);
  assert.deepEqual(short({ issues: [issue(1), issue(2, ['agent:ready', 'P1'])], slots: 1 }), ['backend-developer 2']);
});

test('the same work never starts twice', () => {
  const issues = [issue(7, ['agent:working'])];
  assert.deepEqual(short({ issues, running: [run('backend-developer', 7)] }), []);
  assert.deepEqual(short({ issues, prs: [pr({ checks: 'failure' })], running: [run('backend-developer', 7, 50)] }), []);
  assert.deepEqual(short({ issues, prs: [pr()], running: [run('code-reviewer', 7, 50)] }), []);
});

test('all reviews of a PR run together, and changes wait until they are finished', () => {
  const issues = [issue(7, ['agent:working'])];
  const files = ['tools/a.mjs'];
  assert.deepEqual(short({ issues, prs: [pr({ files })] }), ['code-reviewer 7', 'security-reviewer 7']);
  const reviews = { 'code-reviewer': 'failure' };
  assert.deepEqual(short({ issues, prs: [pr({ files, reviews })], running: [run('security-reviewer', 7, 50)] }), []);
  assert.deepEqual(short({ issues, prs: [pr({ files, reviews })] }), ['backend-developer 7']);
});

test('only one PR at a time is brought up to date and merged', () => {
  const issues = [issue(7, ['agent:working']), issue(8, ['agent:working'])];
  const reviews = { 'code-reviewer': 'success' };
  const second = pr({ number: 51, branch: 'feature/8-x', reviews, behind: true });
  assert.deepEqual(short({ issues, prs: [pr({ reviews }), second] }), ['merge 7']);
  // Two that are both behind are tested together (train.test.mjs)
  assert.deepEqual(short({ issues: [issues[0]], prs: [pr({ reviews, behind: true })] }), ['update-branch 50']);
  assert.deepEqual(decideAll(state({ issues, prs: [pr({ reviews, behind: true, sha: 'a' }), { ...second, sha: 'b' }] })),
    [{ type: 'start-train', members: [{ number: 50, sha: 'a' }, { number: 51, sha: 'b' }] }]);
  assert.deepEqual(short({ issues, prs: [pr({ reviews, checks: 'pending' }), second] }), []);
  assert.deepEqual(short({ issues, prs: [pr({ checks: 'pending' }), second] }), ['update-branch 51']);
});

test('tickets out of tokens keep their place, so a limit does not start more and more tickets', () => {
  const waiting = (n) => issue(n, ['agent:waiting'], { updatedAt: NOW - 60_000 });
  assert.deepEqual(short({ issues: [waiting(1), waiting(2), waiting(3), issue(4)] }), []);
  assert.deepEqual(short({ issues: [waiting(1), waiting(2), issue(4), issue(5)] }), ['backend-developer 4']);
});

test('ideas are handled one at a time, next to other work', () => {
  const issues = [issue(1, ['idea:proposed']), issue(2, ['idea']), issue(3)];
  assert.deepEqual(short({ issues }), ['idea-judge 1', 'backend-developer 3']);
  assert.deepEqual(short({ issues, running: [run('idea-judge', 1)] }), ['backend-developer 3']);
});

test('fixes and security updates without a milestone go first within their priority', () => {
  const issues = [issue(1, ['agent:ready', 'P0']), issue(2, ['agent:ready', 'P0'], { milestone: null })];
  assert.equal(decide(state({ issues })).issue, 2);
});

test('the name of a run tells what it works on', () => {
  assert.deepEqual(parseRun('code-reviewer · issue 7 · PR 50 · review-needed'), run('code-reviewer', 7, 50));
  assert.deepEqual(parseRun('improver · issue - · PR - · scheduled'), run('improver', null, null));
  assert.equal(parseRun('Agent').role, null);
});

test('SonarQube tickets start after the annotation work, whatever their priority', () => {
  const sonar = issue(5, ['agent:ready', 'P1', 'sonarqube'], { milestone: null });
  const thesis = issue(24, ['agent:ready', 'P2'], { milestone: 3 });
  assert.equal(decide(state({ issues: [sonar, thesis] })).issue, 24);
  // also when the thesis ticket's role is busy and the SonarQube ticket's role is free
  const frontend = issue(6, ['agent:ready', 'P1', 'sonarqube', 'role:frontend-developer'], { milestone: null });
  const next = decideAll(state({ issues: [frontend, thesis], running: [{ role: 'backend-developer', issue: 9, pr: null }], slots: 2 }));
  assert.equal(next[0].issue, 24);
  // alone, it starts; among themselves the more serious goes first
  const medium = issue(4, ['agent:ready', 'P2', 'sonarqube'], { milestone: null });
  assert.equal(decide(state({ issues: [medium, sonar] })).issue, 5);
});

test('a PR with a CodeQL alert is not merged, and the analysis is waited for', () => {
  const run = (name, conclusion, id = 1) => ({ id, name, status: conclusion ? 'completed' : 'in_progress', conclusion });
  const guard = [{ context: 'gate-guard', state: 'success' }];
  const ci = run('ci-ok', 'success');
  assert.equal(gateState([ci], guard), 'success');
  assert.equal(gateState([ci, run('CodeQL', 'success')], guard), 'success');
  assert.equal(gateState([ci, run('CodeQL', 'neutral')], guard), 'success');
  assert.equal(gateState([ci, run('CodeQL', 'failure')], guard), 'failure');
  assert.equal(gateState([ci, run('CodeQL', 'failure', 1), run('CodeQL', 'success', 2)], guard), 'success');
  assert.equal(gateState([ci, run('codeql (actions)', null)], guard), 'pending');
  assert.equal(gateState([run('ci-ok', 'failure')], guard), 'failure');
  assert.equal(gateState([ci], []), 'pending');
});

test('the job that chooses the languages of CodeQL is waited for, and its failure stops the PR (#622)', () => {
  const run = (name, conclusion, id = 1, status = 'in_progress') => ({ id, name, status: conclusion ? 'completed' : status, conclusion });
  const guard = [{ context: 'gate-guard', state: 'success' }];
  const ci = run('ci-ok', 'success');
  const languages = (conclusion, id, status) => run('codeql (languages)', conclusion, id, status);
  assert.equal(gateState([ci, languages(null, 1, 'queued')], guard), 'pending');
  assert.equal(gateState([ci, languages(null)], guard), 'pending');
  for (const conclusion of ['failure', 'timed_out', 'cancelled']) assert.equal(gateState([ci, languages(conclusion)], guard), 'failure', conclusion);
  assert.equal(gateState([run('ci-ok', null), languages('failure')], guard), 'failure', 'also while CI runs');
  assert.equal(gateState([ci, languages('success')], guard), 'success', 'only documents changed');
  assert.equal(gateState([ci, languages('success'), run('codeql (java-kotlin)', null)], guard), 'pending');
  assert.equal(gateState([ci, languages('success'), run('CodeQL', 'failure')], guard), 'failure', 'an alert');
  assert.equal(gateState([ci, languages('failure', 1), languages('success', 2)], guard), 'success', 'repeated');
  assert.equal(gateState([ci, languages('failure', 1), languages(null, 2)], guard), 'pending', 'being repeated');
});

test('one security ticket goes first within its priority, also when its kind of agent is busy', () => {
  const security = (n) => issue(n, ['agent:ready', 'P1', 'security', 'role:backend-developer'], { milestone: null });
  const other = (n) => issue(n, ['agent:ready', 'P1', 'role:frontend-developer']);
  const started = (issues, extra = {}) => decideAll(state({ issues, slots: 3, running: [run('backend-developer', 99)], ...extra })).map((a) => a.issue);
  assert.deepEqual(started([other(40), security(154), security(155)]), [154, 40]);
  const inPr = { prs: [pr({ branch: 'feature/154-x', checks: 'pending' })] };
  assert.deepEqual(started([issue(154, ['agent:working', 'P1', 'security']), security(155), other(40)], inPr)[0], 40, 'one at a time');
  assert.equal(started([issue(26, ['agent:ready', 'P0', 'role:backend-developer']), security(154)])[0], 26, 'P0 stays first');
});

test('tickets that touch the same files do not run at the same time', () => {
  const at = (n, priority, ...files) => issue(n, ['agent:ready', priority], { body: `## Where to look\n${files.map((f) => `- \`${f}\``).join('\n')}` });
  const started = (extra) => decideAll(state({ slots: 5, ...extra })).filter((a) => a.reason === 'start').map((a) => a.issue);
  assert.deepEqual(started({ issues: [at(1, 'P1', 'src/a.ts'), at(2, 'P1', 'src/a.ts'), at(3, 'P1', 'src/b.ts')] }), [1, 3], 'two new ones');
  const open = pr({ branch: 'feature/90-x', files: ['src/pages/A.tsx'], checks: 'pending' });
  assert.deepEqual(started({ issues: [at(1, 'P1', 'src/pages'), at(2, 'P1', 'src/b.ts')], prs: [open] }), [2], 'a pull request');
  assert.deepEqual(started({ issues: [at(1, 'P1', 'src/pages')], prs: [{ ...open, createdAt: NOW - 25 * 3_600_000, updatedAt: NOW }] }), [1], 'a stuck one holds nothing');
  const working = { ...at(9, 'P1', 'src/a.ts'), labels: ['agent:working', 'P1'] };
  assert.deepEqual(started({ issues: [working, at(1, 'P1', 'src/a.ts'), at(2, 'P1', 'src/b.ts')], running: [run('backend-developer', 9)] }), [2], 'work without a pull request');
});

test('a less urgent ticket does not take the files a postponed one waits for', () => {
  const at = (n, priority, ...files) => issue(n, ['agent:ready', priority], { body: `## Where to look\n${files.map((f) => `- \`${f}\``).join('\n')}` });
  const open = pr({ branch: 'feature/90-x', files: ['src/a.ts'], checks: 'pending' });
  const actions = decideAll(state({ slots: 5, issues: [at(1, 'P0', 'src/a.ts', 'src/b.ts'), at(2, 'P1', 'src/b.ts'), at(3, 'P1', 'src/c.ts')], prs: [open] }));
  assert.deepEqual(actions.filter((a) => a.reason === 'start').map((a) => a.issue), [3]);
});

test('a pull request is being changed by a builder, not by its reviewers', () => {
  const p = pr({ files: ['tools/a.mjs'] });
  assert.equal(beingChanged(p, [run('backend-developer', 7, 50)]), true);
  assert.equal(beingChanged(p, [run('debugger', 7)]), true, 'started for the ticket');
  assert.equal(beingChanged(p, [run('code-reviewer', 7, 50), run('backend-developer', 8, 51)]), false);
  assert.deepEqual(short({ issues: [issue(7, ['agent:working'])], prs: [pr({ checks: 'working' })], running: [run('backend-developer', 7, 50)] }), []);
});

test('a ticket that names no files does not run next to work of its own kind', () => {
  const named = issue(1, ['agent:ready', 'P1'], { body: '## Where to look\n- `src/a.ts`' });
  const unnamed = (n, role) => issue(n, ['agent:ready', 'P1', `role:${role}`], { body: '' });
  const started = decideAll(state({ slots: 10, issues: [named, unnamed(2, 'backend-developer'), unnamed(3, 'frontend-developer')] })).map((a) => a.issue);
  assert.deepEqual(started.sort(), [1, 3]);
});

test('a ticket without an epic does not start', () => {
  assert.deepEqual(short({ issues: [issue(1, ['agent:ready'], { epic: false }), issue(2, ['agent:ready'], { epic: true })] }), ['backend-developer 2']);
});

test('a blocked ticket of an untrusted author does not hold up the ticket writer', () => {
  const stranger = issue(900, ['agent:blocked'], { trusted: false, milestone: null });
  assert.deepEqual(decideAll(state({ issues: [stranger], slots: 3 })), []);
  assert.deepEqual(decideAll(state({ issues: [stranger, issue(7, ['agent:blocked'])], slots: 3 })).map((a) => a.issue), [7]);
});

test('a blocked ticket goes to the ticket writer once, and no builder or reviewer starts before the decision', () => {
  const blocked = issue(7, ['agent:blocked'], { updatedAt: NOW - 3_600_000 });
  const failing = pr({ checks: 'failure', files: ['src/a.java'] });
  const unreviewed = pr({ files: ['src/a.java'] });
  for (const prs of [[], [failing], [unreviewed], [pr({ conflicting: true })]]) {
    assert.deepEqual(decideAll(state({ issues: [blocked], prs, slots: 3 })), [
      { type: 'run', role: 'ticket-writer', issue: 7, pr: null, reason: 'blocked' },
    ]);
  }
  // while the ticket writer is at work, or the label also says it works, nothing else starts on it
  const deciding = [{ role: 'ticket-writer', issue: 7, pr: null }];
  assert.deepEqual(decideAll(state({ issues: [issue(7, ['agent:blocked', 'agent:working'])], prs: [failing], running: deciding, slots: 3 })), []);
  // a blocked ticket is no new work either: only the ticket writer starts
  assert.deepEqual(decideAll(state({ issues: [issue(7, ['agent:blocked', 'agent:ready'])], slots: 3 })).map((a) => a.role), ['ticket-writer']);
  // a ticket writer that found no answer lets the ticket rest, then tries again
  assert.deepEqual(decideAll(state({ issues: [issue(7, ['agent:blocked', 'agent:waiting'], { updatedAt: NOW })], slots: 3 })), []);
});

test('after the decision the ticket continues on its branch and PR', () => {
  const decided = issue(7, ['agent:working'], { updatedAt: NOW });
  assert.deepEqual(decide(state({ issues: [decided], prs: [pr({ checks: 'failure' })] })),
    { type: 'run', role: 'backend-developer', issue: 7, pr: 50, reason: 'checks-failed' });
  assert.deepEqual(decide(state({ issues: [decided] })), { type: 'run', role: 'backend-developer', issue: 7, pr: null, reason: 'resume' });
  // a dependency added by the decision holds the ticket until it is closed
  const depends = issue(7, ['agent:working'], { body: 'Depends on: #12' });
  assert.equal(decide(state({ issues: [depends], prs: [pr({ checks: 'failure' })] })), null);
  assert.equal(decide(state({ issues: [depends] })), null);
  assert.equal(decide(state({ issues: [depends], closedIssues: new Set([12]) })).reason, 'resume');
});

test('a ticket with many unfinished runs still starts: no attempt is counted or limited', () => {
  const old = NOW - 4 * 3_600_000;
  const crashes = new Map([['7/-', { role: 'backend-developer', issue: 7, pr: null, count: 500, last: old }]]);
  assert.deepEqual(decide(state({ issues: [issue(7, ['agent:waiting'], { updatedAt: old })], crashes })),
    { type: 'run', role: 'backend-developer', issue: 7, pr: null, reason: 'resume' });
  const hard = pr({ checks: 'failure', createdAt: NOW - 30 * 24 * 3_600_000, updatedAt: old, sameFailureCount: 1000 });
  assert.equal(decide(state({ issues: [issue(7, ['agent:working'], { updatedAt: old })], prs: [hard] })).reason, 'checks-failed');
});

// 2026-12-28: seven approved PRs waited to be merged and kept every new ticket from starting
test('an approved PR that waits to be merged takes no place, but not more of them than agents may pile up', () => {
  const needed = requiredReviews(['src/a.ts']);
  const approved = (n, extra = {}) => pr({
    number: 100 + n, branch: `feature/${20 + n}-x`, files: [`src/p${n}.ts`], reviews: Object.fromEntries(needed.map((r) => [r, 'success'])), ...extra,
  });
  const started = (prs) => decideAll(state({ slots: 3, issues: [issue(1)], prs })).filter((a) => a.reason === 'start').map((a) => a.issue);
  assert.deepEqual(started([approved(1), approved(2)]), [1]);
  assert.deepEqual(started([approved(1), approved(2), approved(3)]), []);
  // Those that still need an agent keep their place
  assert.deepEqual(started([1, 2, 3].map((n) => approved(n, { reviews: {} }))), []);
  assert.deepEqual(started([1, 2, 3].map((n) => approved(n, { conflicting: true }))), []);
});

test('reads the date of a "Not before:" line', () => {
  assert.equal(notBefore('Goal\n\nNot before: 2027-01-01T00:00Z\n'), Date.UTC(2027, 0, 1));
  assert.equal(notBefore('not before: 2027-01-01'), Date.UTC(2027, 0, 1));
  assert.equal(notBefore('Goal\n\nDepends on: #3\n'), null);
  assert.equal(notBefore(undefined), null);
  assert.equal(notBefore('Not before: soon'), null);
  // a time without a zone is UTC, an offset counts, and markup around the date is ignored
  assert.equal(notBefore('Not before: 2027-01-01T06:30'), Date.UTC(2027, 0, 1, 6, 30));
  assert.equal(notBefore('Not before: 2027-01-01T06:30+02:00'), Date.UTC(2027, 0, 1, 4, 30));
  assert.equal(notBefore('Not before: `2027-01-01`'), Date.UTC(2027, 0, 1));
  // of two lines the later date counts; an unreadable one next to a readable one is ignored
  assert.equal(notBefore('Not before: 2027-01-03\nNot before: 2027-01-01T12:00Z'), Date.UTC(2027, 0, 3));
  assert.equal(notBefore('Not before: 2027-01-02\nNot before: soon'), Date.UTC(2027, 0, 2));
  // only a line that starts with it counts, not a mention in the text
  assert.equal(notBefore('A ticket can say `Not before: 2027-01-01`'), null);
});

test('a ticket with a "Not before:" line starts no builder, reviewer or debugger before the date, and as before from it', () => {
  const date = Date.UTC(2027, 0, 1);
  const body = '## Where to look\n- `src/7.ts`\n\nNot before: 2027-01-01T00:00Z\n';
  const at = (now, issues, prs = []) => decideAll(state({ now, issues, prs, slots: 3 }));
  const ready = [issue(7, ['agent:ready'], { body })];
  const working = [issue(7, ['agent:working'], { body })];
  const failing = (sameFailureCount) => [pr({ checks: 'failure', files: ['src/a.java'], sameFailureCount, createdAt: date - 3_600_000 })];
  // one minute before: nothing starts on it
  assert.deepEqual(at(date - 60_000, ready), []);
  assert.deepEqual(at(date - 60_000, working), []);
  assert.deepEqual(at(date - 60_000, working, failing(0)), []);
  assert.deepEqual(at(date - 60_000, working, failing(2)), []);
  assert.deepEqual(at(date - 60_000, working, [pr({ files: ['src/a.java'], createdAt: date - 3_600_000 })]), []);
  // at the date and after it, as without the line
  assert.deepEqual(at(date, ready).map((a) => [a.role, a.reason]), [['backend-developer', 'start']]);
  assert.deepEqual(at(date + 60_000, working).map((a) => [a.role, a.reason]), [['backend-developer', 'resume']]);
  assert.deepEqual(at(date, working, failing(0)).map((a) => [a.role, a.pr]), [['backend-developer', 50]]);
  assert.deepEqual(at(date, working, failing(2)).map((a) => [a.role, a.pr]), [['debugger', 50]]);
  // a held ticket does not keep others from starting
  assert.deepEqual(at(date - 60_000, [...ready, issue(8)]).map((a) => a.issue), [8]);
});

test('a blocked ticket with a "Not before:" line in the future still goes to the ticket writer', () => {
  const date = Date.UTC(2027, 0, 1);
  const blocked = issue(7, ['agent:blocked'], { body: 'Not before: 2027-01-01', updatedAt: date - 7_200_000 });
  assert.deepEqual(decideAll(state({ now: date - 60_000, issues: [blocked], prs: [pr({ checks: 'failure', files: ['src/a.java'] })], slots: 3 })), [
    { type: 'run', role: 'ticket-writer', issue: 7, pr: null, reason: 'blocked' },
  ]);
});

test('an unreadable "Not before:" line holds nothing and is named in the summary of the run', () => {
  const unreadable = issue(7, ['agent:ready'], { body: '## Where to look\n- `src/7.ts`\n\nNot before: soon\n' });
  const { actions, warnings } = decideWithReasons(state({ issues: [unreadable, issue(8, ['agent:ready'], { body: '## Where to look\n- `src/8.ts`\n\nNot before: 1970-01-01T02:00Z' })], slots: 3 }));
  assert.deepEqual(actions.map((a) => a.issue), [7, 8]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^#7: "Not before: soon" /);
});

test('a "Not before:" line of any length is read at once and quoted short, as anybody can open an issue', () => {
  const body = `Not before: x${'*'.repeat(65_000)}x`;
  const start = performance.now();
  const { warnings } = decideWithReasons(state({ issues: [1, 2, 3].map((n) => issue(n, [], { body, trusted: false })), slots: 3 }));
  assert.ok(performance.now() - start < 1_000, 'three issues with a long line take less than a second');
  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /^#1: "Not before: x\*+…" /);
  assert.ok(warnings[0].length < 250);
  // many lines of one issue do not fill the summary
  const many = decideWithReasons(state({ issues: [issue(1, [], { body: 'Not before: x\n'.repeat(5_000) })] }));
  assert.equal(many.warnings.length, 3);
});

test('a day that does not exist is no date', () => {
  assert.equal(notBefore('Not before: 2027-02-31'), null);
  assert.equal(notBefore('Not before: 2027-02-31T10:00Z'), null);
  assert.equal(notBefore('Not before: 2028-02-29'), Date.UTC(2028, 1, 29));
});

test('the repair of a red main starts although so many PRs wait to be merged that nothing else does', () => {
  const reviews = { 'code-reviewer': 'success' };
  const numbers = [20, 21, 22, 23];
  const prs = numbers.map((n) => pr({ number: n + 100, branch: `feature/${n}-x`, reviews, behind: true, files: ['src/1.ts'] }));
  const issues = [...numbers.map((n) => issue(n, ['agent:working'])), issue(1, ['agent:ready', 'P0'], { title: MAIN_REPAIR }), issue(2, ['agent:ready', 'P0'])];
  const started = (mainRed) => decideAll(state({ issues, prs, mainRed })).filter((a) => a.type === 'run').map((a) => a.issue);
  assert.deepEqual(started(true), [1]);
  assert.deepEqual(started(false), []);
});

test('the repair is recognised by the title that unstick gives it', async () => {
  const { readFileSync } = await import('node:fs');
  const title = readFileSync(new URL('./unstick.mjs', import.meta.url), 'utf8').match(/failureTitle = \(name\) => `([^`]+)`/)[1];
  assert.equal(title.replace('${name}', 'CI'), MAIN_REPAIR);
});

// The order of the PRs (#618): how many waiting tickets each one holds
const DAY = 24 * 3_600_000;
const LATER = 10 * DAY;
const REVIEWED = { 'code-reviewer': 'success' };
/** PR #n of ticket #n+1000, which changes src/pr<n>.ts. */
const holder = (n, extra = {}) => pr({
  number: n, sha: String(n).padStart(40, '0'), branch: `feature/${n + 1000}-x`, files: [`src/pr${n}.ts`], reviews: REVIEWED,
  behind: true, createdAt: LATER - 3_600_000, updatedAt: LATER - 3_600_000, ...extra,
});
const ticketOf = (n, extra = {}) => issue(n + 1000, ['agent:working'], extra);
let nextTicket = 2000;
/** `count` tickets that could start if PR #n did not change their file. */
const waitFor = (n, count, labels = ['agent:ready'], extra = {}) => Array.from({ length: count }, () =>
  issue(nextTicket++, labels, { body: `## Where to look\n- \`src/pr${n}.ts\``, ...extra }));
const landing = (prs, tickets, extra = {}) =>
  decideAll(state({ now: LATER, prs, issues: [...prs.map((p) => ticketOf(p.number)), ...tickets], ...extra }))[0];
const trainOf = (...args) => landing(...args).members.map((m) => m.number);

test('of two approved PRs the one that holds more tickets is first in the train, also when it is younger', () => {
  assert.deepEqual(trainOf([holder(50), holder(60)], [...waitFor(50, 1), ...waitFor(60, 2)]), [60, 50]);
  assert.deepEqual(trainOf([holder(50), holder(60)], [...waitFor(50, 2), ...waitFor(60, 1)]), [50, 60]);
});

test('with equal numbers the older PR goes first', () => {
  assert.deepEqual(trainOf([holder(60), holder(50)], []), [50, 60]);
  assert.deepEqual(trainOf([holder(60), holder(50)], [...waitFor(50, 2), ...waitFor(60, 2)]), [50, 60]);
});

test('of nine approved PRs the train leaves out the one that holds the fewest tickets, the youngest of those', () => {
  const nine = [51, 52, 53, 54, 55, 56, 57, 58, 59];
  // 53 and 56 hold one ticket each, all others two
  const tickets = nine.flatMap((n) => waitFor(n, n === 53 || n === 56 ? 1 : 2));
  assert.deepEqual(trainOf(nine.map((n) => holder(n)), tickets), [51, 52, 54, 55, 57, 58, 59, 53]);
});

test('the numbers of 2026-12-28: PR #491 held 20 of 50 waiting tickets and goes before all older ones', () => {
  const held = { 455: 0, 462: 9, 470: 3, 478: 12, 491: 20, 495: 6 };
  const numbers = Object.keys(held).map(Number);
  const tickets = numbers.flatMap((n) => waitFor(n, held[n]));
  assert.equal(tickets.length, 50);
  assert.deepEqual(trainOf(numbers.map((n) => holder(n)), tickets), [491, 478, 462, 495, 470, 455]);
});

test('with one free place the PR that holds more tickets gets its repair or review first', () => {
  const started = (extra) => {
    const prs = [holder(50, extra), holder(60, extra)];
    return decideAll(state({ now: LATER, slots: 1, prs, issues: [...prs.map((p) => ticketOf(p.number)), ...waitFor(50, 1), ...waitFor(60, 2)] }))
      .filter((a) => a.type === 'run').map((a) => [a.role, a.pr, a.reason]);
  };
  assert.deepEqual(started({ conflicting: true }), [['backend-developer', 60, 'merge-conflict']]);
  assert.deepEqual(started({ checks: 'failure' }), [['backend-developer', 60, 'checks-failed']]);
  assert.deepEqual(started({ reviews: {} }), [['code-reviewer', 60, 'review-needed']]);
});

test('a ticket that could not start anyway does not count for the PR that has its file', () => {
  const order = (labels, extra, more = {}) => trainOf([holder(50), holder(60)], [...waitFor(60, 1, labels, extra)], more);
  const file = '## Where to look\n- `src/pr60.ts`\n\n';
  assert.deepEqual(order(['agent:ready'], {}), [60, 50], 'one that could start counts');
  assert.deepEqual(order(['agent:ready', 'agent:blocked'], {}), [50, 60], 'blocked');
  assert.deepEqual(order(['agent:ready'], { body: `${file}Depends on: #9` }), [50, 60], 'open dependency');
  assert.deepEqual(order(['agent:ready'], { body: `${file}Depends on: #9` }, { closedIssues: new Set([9]) }), [60, 50], 'closed dependency');
  assert.deepEqual(order(['agent:ready'], { epic: false }), [50, 60], 'no epic');
  assert.deepEqual(order(['agent:ready'], { body: `${file}Not before: 2027-01-01` }), [50, 60], 'waits for a date');
  assert.deepEqual(order([], {}), [50, 60], 'not ready');
  const [own] = waitFor(60, 1);
  const third = holder(70, { branch: `feature/${own.number}-x`, checks: 'pending', reviews: {} });
  const prs = [holder(50), holder(60), third];
  assert.deepEqual(landing(prs, [own]).members.map((m) => m.number), [50, 60], 'has its own PR');
});

test('a PR older than 24 hours goes before younger ones, whatever they hold, the oldest first', () => {
  const old = { createdAt: LATER - DAY - 1 };
  const tickets = [...waitFor(50, 5), ...waitFor(61, 3)];
  assert.deepEqual(trainOf([holder(50), holder(60, old), holder(61, old)], tickets), [60, 61, 50]);
  assert.deepEqual(trainOf([holder(50), holder(60, { createdAt: LATER - DAY + 1 })], tickets), [50, 60], 'not yet a day old');
});

test('the repair of a red main goes before old PRs and before those that hold many tickets', () => {
  const prs = [holder(50, { createdAt: LATER - 2 * DAY }), holder(60), holder(70)];
  const issues = [ticketOf(50), ticketOf(60), ticketOf(70, { title: MAIN_REPAIR }), ...waitFor(60, 5)];
  const first = (extra, change = {}) => decideAll(state({ now: LATER, slots: 1, issues, prs: prs.map((p) => ({ ...p, ...change })), ...extra }))[0];
  assert.deepEqual(first({ mainRed: true }), { type: 'update-branch', pr: 70 });
  assert.deepEqual(first({ mainRed: true }, { behind: false }), { type: 'merge', pr: 70, issue: 1070 });
  assert.equal(first({ mainRed: true }, { conflicting: true }).pr, 70, 'its repair gets the only free place');
  assert.deepEqual(first({}).members.map((m) => m.number), [50, 60, 70], 'main is green: like any other');
});

test('a PR that only the gate guard rejects starts no run after a look, and is no work in progress', () => {
  const guard = (extra = {}) => ({ alone: true, rest: 'success', held: true, ...extra });
  const owner = issue(7, ['needs-owner']);
  const red = (extra = {}) => pr({ checks: 'failure', sameFailureCount: 5, createdAt: NOW, updatedAt: NOW, guard: guard(), ...extra });
  const on = (p, extra = {}) => decideAll(state({ issues: [owner], prs: [p], ...extra })).map((a) => [a.issue, a.role, a.reason]);
  assert.deepEqual(on(red({ sameFailureCount: 0, guard: guard({ held: false }) })), [[7, 'backend-developer', 'checks-failed']], 'the first look');
  assert.deepEqual(on(red()), [], 'held, also from the debugger');
  assert.deepEqual(on(red({ guard: guard({ rest: 'pending' }) })), [], 'others still run');
  assert.deepEqual(on(red({ sameFailureCount: 0, guard: guard({ alone: false, rest: 'failure', held: false }) })), [[7, 'backend-developer', 'checks-failed']], 'another red check');
  assert.deepEqual(on(red({ conflicting: true })), [[7, 'backend-developer', 'merge-conflict']]);
  assert.deepEqual(on(red(), { slots: 1, issues: [owner, issue(8)] }), [[8, 'backend-developer', 'start']], 'the free place');
  assert.deepEqual(on(red({ files: ['src/8.ts'] }), { slots: 1, issues: [owner, issue(8)] }), [], 'it still holds its files');
});
