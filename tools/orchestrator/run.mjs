// Reads the repository's state, asks decide() for the next action and carries it out.
import { all, api, setLabels } from './gh.mjs';
import { keepPulse } from './pulse.mjs';
import { crashesOf, decideAll, LABEL, parseRun } from './decide.mjs';
import { dispatchInputs } from './run-result.mjs';
import { tickCriteria } from './criteria.mjs';

const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const bot = process.env.AGENT_BOT;
const dryRun = process.argv.includes('--dry-run');

/** CI reports a check run, the gate guard a commit status; both must be green. */
function gateState(runs, statuses) {
  const ci = runs.filter((r) => r.name === 'ci-ok').sort((a, b) => b.id - a.id)[0];
  const guard = statuses.find((s) => s.context === 'gate-guard')?.state; // newest first
  if (guard === 'failure' || (ci?.status === 'completed' && ci.conclusion !== 'success')) return 'failure';
  return guard === 'success' && ci?.conclusion === 'success' ? 'success' : 'pending';
}

async function failedNames(sha) {
  const runs = await all(`/{repo}/commits/${sha}/check-runs`, 'check_runs');
  const statuses = await all(`/{repo}/commits/${sha}/statuses`);
  const guard = statuses.find((s) => s.context === 'gate-guard')?.state === 'failure' ? ['gate-guard'] : [];
  return [...guard, ...runs.filter((r) => r.conclusion === 'failure').map((r) => r.name)].sort().join();
}

/** How many commits in a row, before the newest, failed the same checks. */
async function sameFailureCount(number, sha) {
  const current = await failedNames(sha);
  const commits = (await all(`/{repo}/pulls/${number}/commits`)).map((c) => c.sha).reverse().slice(1, 8);
  let count = 0;
  for (const commit of commits) {
    const names = await failedNames(commit);
    if (names === '') continue; // checkpoint commits have no finished checks
    if (names !== current) break;
    count++;
  }
  return count;
}

/**
 * Bringing a branch up to date makes a new commit without reviews. When GitHub itself merged main into the
 * reviewed commit, nothing in the PR changed, so the reviews of that commit still count.
 */
async function reviewsOf(sha, depth = 0) {
  const [statuses, commit] = await Promise.all([all(`/{repo}/commits/${sha}/statuses`), api(`/{repo}/commits/${sha}`)]);
  const reviews = {};
  for (const s of statuses.toReversed()) {
    if (s.context.startsWith('agent-review/')) reviews[s.context.slice('agent-review/'.length)] = s.state;
  }
  const byGitHub = commit.parents.length === 2 && commit.committer?.login === 'web-flow' && commit.commit.verification?.verified;
  if (!byGitHub || depth === 10) return reviews;
  const other = await api(`/{repo}/compare/main...${commit.parents[1].sha}`);
  if (other.ahead_by > 0) return reviews; // the second parent is not from main
  return { ...(await reviewsOf(commit.parents[0].sha, depth + 1)), ...reviews };
}

const activeRuns = async () => (await Promise.all(
  // "pending" is a run that waits for the one before it
  ['queued', 'pending', 'in_progress'].map((status) => all(`/{repo}/actions/workflows/agent.yml/runs?status=${status}`, 'workflow_runs')),
)).flat();

async function readPr(number) {
  const pr = await api(`/{repo}/pulls/${number}`);
  const sha = pr.head.sha;
  const [runs, statuses, files, reviews, compare] = await Promise.all([
    all(`/{repo}/commits/${sha}/check-runs`, 'check_runs'),
    all(`/{repo}/commits/${sha}/statuses`),
    all(`/{repo}/pulls/${number}/files`),
    reviewsOf(sha),
    api(`/{repo}/compare/main...${sha}`),
  ]);
  const checks = gateState(runs, statuses);
  return {
    number, checks, reviews,
    branch: pr.head.ref,
    files: files.map((f) => f.filename),
    conflicting: pr.mergeable_state === 'dirty',
    behind: compare.behind_by > 0,
    createdAt: Date.parse(pr.created_at),
    updatedAt: Date.parse(pr.updated_at),
    sameFailureCount: checks === 'failure' ? await sameFailureCount(number, sha) : 0,
  };
}

async function readState() {
  const [openIssues, closed, pulls, active, finished] = await Promise.all([
    all('/{repo}/issues?state=open'),
    all('/{repo}/issues?state=closed'),
    all('/{repo}/pulls?state=open'),
    activeRuns(),
    api('/{repo}/actions/workflows/agent.yml/runs?status=completed&per_page=100'),
  ]);
  const own = pulls.filter((p) => p.head.repo?.full_name === process.env.GITHUB_REPOSITORY && !p.draft);
  return {
    enabled: process.env.AGENTS_ENABLED === 'true',
    running: active.map((r) => parseRun(r.display_title)),
    slots: Number(process.env.AGENTS_PARALLEL) || 3,
    now: Date.now(),
    crashes: crashesOf(finished.workflow_runs),
    issues: openIssues.filter((i) => !i.pull_request).map((i) => ({
      number: i.number,
      labels: i.labels.map((l) => l.name),
      body: i.body,
      milestone: i.milestone?.number ?? null,
      updatedAt: Date.parse(i.updated_at),
      trusted: TRUSTED.has(i.author_association) || i.user.login === bot,
    })),
    closedIssues: new Set(closed.filter((i) => !i.pull_request).map((i) => i.number)),
    prs: await Promise.all(own.map((p) => readPr(p.number))),
  };
}

async function carryOut(action) {
  switch (action.type) {
    case 'run': {
      if (action.issue) await setLabels(action.issue, { add: [LABEL.working], remove: [LABEL.ready, LABEL.waiting] });
      const inputs = dispatchInputs(action);
      await api('/{repo}/actions/workflows/agent.yml/dispatches', { method: 'POST', body: { ref: 'main', inputs } });
      // Wait until GitHub lists the run; otherwise the next decision would start the same work again.
      for (let i = 0; i < 15; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const seen = (await activeRuns()).map((r) => parseRun(r.display_title));
        if (seen.some((r) => r.role === action.role && r.issue === action.issue && r.pr === action.pr)) return undefined;
      }
      return console.log('::warning::The new run is not listed yet');
    }
    case 'update-branch':
      return api(`/{repo}/pulls/${action.pr}/update-branch`, { method: 'PUT', body: {} });
    case 'merge': {
      await api(`/{repo}/pulls/${action.pr}/merge`, { method: 'PUT', body: { merge_method: 'squash', commit_message: action.issue ? `Closes #${action.issue}` : '' } });
      if (action.issue) {
        await setLabels(action.issue, { remove: [LABEL.working, LABEL.waiting] });
        // The reviewers confirmed every criterion, so they are ticked; the rest of the text stays as it is.
        const { body } = await api(`/{repo}/issues/${action.issue}`);
        const ticked = tickCriteria(body);
        const patch = { state: 'closed', state_reason: 'completed', ...(ticked === body ? {} : { body: ticked }) };
        await api(`/{repo}/issues/${action.issue}`, { method: 'PATCH', body: patch });
      }
      return undefined;
    }
    default:
      throw new Error(`Unknown action ${action.type}`);
  }
}

// After a merge main has changed, so look again right away.
for (let step = 0; step < 5; step++) {
  const actions = decideAll(await readState());
  if (!actions.length) console.log('Nothing to do');
  let merged = false;
  for (const action of actions) {
    console.log(JSON.stringify(action));
    if (dryRun) continue;
    try {
      await carryOut(action);
      merged ||= action.type === 'merge';
    } catch (error) { // one ticket must not stop the others
      console.log(`::error::${error.message}`);
      process.exitCode = 1;
    }
  }
  if (!merged) break;
}
if (!dryRun) await keepPulse();
