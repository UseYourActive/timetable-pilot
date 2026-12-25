// The orchestrator's brain: a pure function from GitHub state to the next actions.
// No network and no LLM here, so every rule is unit-tested (decide.test.mjs).

export const LABEL = {
  idea: 'idea',
  ready: 'agent:ready',
  working: 'agent:working',
  waiting: 'agent:waiting',
};

const RETRY_WAITING_MINUTES = 30;
const SAME_FAILURE_BEFORE_DEBUGGER = 2;

/** The reviews a PR needs, from the files it changes. */
export function requiredReviews(files) {
  const reviews = ['code-reviewer'];
  const touches = (re) => files.some((f) => re.test(f));
  if (touches(/^(\.github|agents|tools)\/|auth|security|pom\.xml$|package(-lock)?\.json$|Dockerfile|compose/i)) {
    reviews.push('security-reviewer');
  }
  if (touches(/^frontend\/src\/.*(?<!\.test)\.tsx?$/)) reviews.push('ui-tester');
  return reviews;
}

/** The builder role of a ticket: its `role:*` label, or the backend developer. */
export function roleOf(issue) {
  const label = issue.labels.find((l) => l.startsWith('role:'));
  return label ? label.slice('role:'.length) : 'backend-developer';
}

export function issueOfBranch(branch) {
  const match = /^feature\/(\d+)-/.exec(branch);
  return match ? Number(match[1]) : null;
}

/** Issue numbers from "Depends on: #1, #2" lines. */
export function dependencies(body) {
  return [...(body ?? '').matchAll(/^depends on:(.*)$/gim)].flatMap((line) =>
    [...line[1].matchAll(/#(\d+)/g)].map((m) => Number(m[1])),
  );
}

function priority(issue) {
  const label = issue.labels.find((l) => /^P\d$/.test(l));
  return label ? Number(label[1]) : 2;
}

function byUrgency(a, b) {
  return (
    priority(a) - priority(b) ||
    (a.milestone ?? 9999) - (b.milestone ?? 9999) ||
    a.number - b.number
  );
}

function decidePr(pr, issue) {
  const run = (role, reason) => ({ type: 'run', role, issue: issue?.number ?? null, pr: pr.number, reason });
  const builder = issue ? roleOf(issue) : 'backend-developer';
  if (pr.conflicting) return run(builder, 'merge-conflict');
  if (pr.checks === 'pending') return null;
  if (pr.checks === 'failure') {
    const stuck = pr.sameFailureCount >= SAME_FAILURE_BEFORE_DEBUGGER;
    return run(stuck ? 'debugger' : builder, 'checks-failed');
  }
  const needed = requiredReviews(pr.files);
  if (needed.some((role) => pr.reviews[role] === 'failure')) return run(builder, 'changes-requested');
  const missing = needed.find((role) => pr.reviews[role] !== 'success');
  if (missing) return run(missing, 'review-needed');
  if (pr.behind) return { type: 'update-branch', pr: pr.number };
  return { type: 'merge', pr: pr.number, issue: issue?.number ?? null };
}

/**
 * @param {object} state enabled, agentRunning, now (ms), issues, prs, closedIssues (Set)
 * @returns {object|null} the one next action, or null when there is nothing to do
 */
export function decide(state) {
  if (!state.enabled || state.agentRunning) return null;

  const resting = (issue) =>
    issue.labels.includes(LABEL.waiting) &&
    state.now - issue.updatedAt < RETRY_WAITING_MINUTES * 60_000;
  const issues = new Map(state.issues.map((i) => [i.number, i]));

  // 1. Finish what is started: PRs first, oldest first.
  const withPr = new Set();
  for (const pr of [...state.prs].sort((a, b) => a.number - b.number)) {
    const number = issueOfBranch(pr.branch);
    if (number === null && !pr.branch.startsWith('maintenance/')) continue;
    withPr.add(number ?? pr.branch);
    const issue = issues.get(number);
    if (issue && resting(issue)) continue;
    const action = decidePr(pr, issue);
    if (action) return action;
  }

  // 2. Resume tickets that were interrupted before they had a PR.
  const open = [...state.issues].sort(byUrgency);
  const interrupted = open.find(
    (i) => !withPr.has(i.number) && !resting(i) &&
      (i.labels.includes(LABEL.working) || i.labels.includes(LABEL.waiting)),
  );
  if (interrupted) {
    return { type: 'run', role: roleOf(interrupted), issue: interrupted.number, pr: null, reason: 'resume' };
  }

  // 3. Turn trusted ideas into tickets.
  const idea = open.find((i) => i.labels.includes(LABEL.idea) && i.trusted);
  if (idea) return { type: 'run', role: 'ticket-writer', issue: idea.number, pr: null, reason: 'idea' };

  // 4. Start the next ticket, one at a time, so branches do not collide.
  if (withPr.size > 0) return null;
  const next = open.find(
    (i) => i.labels.includes(LABEL.ready) && dependencies(i.body).every((d) => state.closedIssues.has(d)),
  );
  return next ? { type: 'run', role: roleOf(next), issue: next.number, pr: null, reason: 'start' } : null;
}
