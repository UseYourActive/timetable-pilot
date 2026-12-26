// Reads the repository's state, asks decide() for the next action and carries it out.
import { all, api, setLabels } from './gh.mjs';
import { keepPulse } from './pulse.mjs';
import { beingChanged, CI_JOBS, crashesOf, decideAll, gateState, sameFailures, LABEL, parseRun } from './decide.mjs';
import { dispatchInputs } from './run-result.mjs';
import { tickCriteria } from './criteria.mjs';

const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const bot = process.env.AGENT_BOT;
const dryRun = process.argv.includes('--dry-run');

async function failedNames(sha) {
  const [runs, statuses] = await Promise.all([all(`/{repo}/commits/${sha}/check-runs`, 'check_runs'), all(`/{repo}/commits/${sha}/statuses`)]);
  const guard = statuses.find((s) => s.context === 'gate-guard')?.state === 'failure' ? ['gate-guard'] : [];
  return [...guard, ...runs.filter((r) => r.conclusion === 'failure' && [...CI_JOBS, 'CodeQL'].includes(r.name)).map((r) => r.name)];
}

async function sameFailureCount(number, sha) {
  const commits = (await all(`/{repo}/pulls/${number}/commits`)).map((c) => c.sha).reverse().slice(1, 8);
  const [current, ...earlier] = await Promise.all([sha, ...commits].map(failedNames));
  return sameFailures(current, earlier);
}

/**
 * Bringing a branch up to date makes a new commit without reviews. When GitHub itself merged main into the
 * reviewed commit, nothing in the PR changed, so the reviews of that commit still count.
 */
async function reviewsOf(sha, depth = 0, known = all(`/{repo}/commits/${sha}/statuses`)) {
  const [statuses, commit] = await Promise.all([known, api(`/{repo}/commits/${sha}`)]);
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

// One question for all states: asked state by state, a run that starts in between is in none of the answers, and its
// work would be started twice.
const agentRuns = async () => (await api('/{repo}/actions/workflows/agent.yml/runs?per_page=100')).workflow_runs;
const activeRuns = async () => (await agentRuns()).filter((r) => r.status !== 'completed');

async function readPr(number, running) {
  const [pr, changed] = await Promise.all([api(`/{repo}/pulls/${number}`), all(`/{repo}/pulls/${number}/files`)]);
  const sha = pr.head.sha;
  const files = changed.map((f) => f.filename);
  const common = {
    number, files,
    branch: pr.head.ref,
    conflicting: pr.mergeable_state === 'dirty',
    createdAt: Date.parse(pr.created_at),
    updatedAt: Date.parse(pr.updated_at),
  };
  // Nothing is decided while an agent changes it, so the rest is not read: GitHub allows 5,000 requests an hour.
  if (beingChanged(common, running)) return { ...common, checks: 'working', reviews: {}, behind: false, sameFailureCount: 0 };
  const known = all(`/{repo}/commits/${sha}/statuses`);
  const [runs, statuses, reviews, compare] = await Promise.all([
    all(`/{repo}/commits/${sha}/check-runs`, 'check_runs'),
    known,
    reviewsOf(sha, 0, known),
    api(`/{repo}/compare/main...${sha}`),
  ]);
  const checks = gateState(runs, statuses);
  return {
    ...common, checks, reviews,
    behind: compare.behind_by > 0,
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
  const running = active.map((r) => parseRun(r.display_title));
  return {
    enabled: process.env.AGENTS_ENABLED === 'true',
    running,
    slots: Number(process.env.AGENTS_PARALLEL) || 3,
    now: Date.now(),
    crashes: crashesOf(finished.workflow_runs),
    issues: openIssues.filter((i) => !i.pull_request).map((i) => ({
      number: i.number,
      labels: i.labels.map((l) => l.name),
      body: i.body,
      epic: Boolean(i.parent_issue_url),
      milestone: i.milestone?.number ?? null,
      updatedAt: Date.parse(i.updated_at),
      trusted: TRUSTED.has(i.author_association) || i.user.login === bot,
    })),
    closedIssues: new Set(closed.filter((i) => !i.pull_request).map((i) => i.number)),
    prs: await Promise.all(own.map((p) => readPr(p.number, running))),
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

// Agents use the same limit of requests; the rest is left to them. The next pulse looks again.
const { remaining, reset } = (await api('/rate_limit')).resources.core;
const enough = remaining > 700;
if (!enough) console.log(`::warning::Only ${remaining} requests to GitHub are left until ${new Date(reset * 1000).toISOString()}; waiting`);

// After a merge main has changed, so look again right away.
for (let step = 0; enough && step < 5; step++) {
  const state = await readState();
  const actions = decideAll(state);
  // ticket-upkeep gives every ticket its epic; until then it does not start
  const alone = state.issues.filter((i) => !i.epic && i.labels.includes(LABEL.ready));
  if (alone.length) {
    console.log(`Without an epic: ${alone.map((i) => `#${i.number}`).join(', ')}`);
    if (!dryRun && step === 0) await api('/{repo}/actions/workflows/ticket-upkeep.yml/dispatches', { method: 'POST', body: { ref: 'main' } });
  }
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
