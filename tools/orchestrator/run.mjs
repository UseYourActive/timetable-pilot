// Reads the repository's state, asks decide() for the next action and carries it out.
import { all, api, setLabels } from './gh.mjs';
import { keepPulse } from './pulse.mjs';
import { beingChanged, CI_JOBS, crashesOf, decideAll, gateState, sameFailures, LABEL, parseRun } from './decide.mjs';
import { dispatchInputs } from './run-result.mjs';
import { tickCriteria } from './criteria.mjs';
import { filesOf, joinedText, mergeOnlyBringsMain } from './merge-reviews.mjs';
import { TRAIN_BRANCH, trainMembers, trainText } from './train.mjs';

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

/** The text of a file at a commit, null when it does not exist there. */
async function textAt(path, ref) {
  const file = await api(`/{repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`, { allow: [404] });
  return file && typeof file.content === 'string' ? Buffer.from(file.content, 'base64').toString('utf8') : null;
}

/**
 * A merge of main made by a builder (git merge) changed nothing of the PR when it took main's version of every file
 * the PR left alone, and joined the files both changed as git does, or kept both sides of a Markdown file such as
 * docs/lessons.md, without a word of its own.
 */
async function onlyBringsMain(merge, [reviewed, fromMain]) {
  const [brought, ahead, own] = await Promise.all([
    api(`/{repo}/compare/${reviewed}...${merge}`),
    api(`/{repo}/compare/${reviewed}...${fromMain}`),
    api(`/{repo}/compare/${fromMain}...${reviewed}`),
  ]);
  const both = mergeOnlyBringsMain({ brought: filesOf(brought), fromMain: filesOf(ahead), own: filesOf(own) });
  if (!both) return false;
  const base = ahead.merge_base_commit.sha;
  for (const path of both) {
    const [b, r, m, j] = await Promise.all([base, reviewed, fromMain, merge].map((ref) => textAt(path, ref)));
    if (!joinedText({ path, base: b, reviewed: r, main: m, merged: j })) return false;
  }
  return true;
}

/**
 * Bringing a branch up to date makes a new commit without reviews. When GitHub merged main into the reviewed commit,
 * or a builder did and only brought main's changes, nothing in the PR changed, so the reviews of that commit count.
 */
async function reviewsOf(sha, depth = 0, known = all(`/{repo}/commits/${sha}/statuses`)) {
  const [statuses, commit] = await Promise.all([known, api(`/{repo}/commits/${sha}`)]);
  const reviews = {};
  for (const s of statuses.toReversed()) {
    if (s.context.startsWith('agent-review/')) reviews[s.context.slice('agent-review/'.length)] = s.state;
  }
  if (commit.parents.length !== 2 || depth === 10) return reviews;
  const other = await api(`/{repo}/compare/main...${commit.parents[1].sha}`);
  if (other.ahead_by > 0) return reviews; // the second parent is not from main
  const byGitHub = commit.committer?.login === 'web-flow' && commit.commit.verification?.verified;
  if (!byGitHub && !(await onlyBringsMain(sha, commit.parents.map((p) => p.sha)))) return reviews;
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
    number, files, sha,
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

/** The open merge train (train.mjs). Only a draft PR of the app itself counts, because its text decides what is merged. */
async function readTrain(pulls) {
  const pr = pulls.find((p) => p.draft && p.head.ref.startsWith(TRAIN_BRANCH) && p.user.login === bot
    && p.head.repo?.full_name === process.env.GITHUB_REPOSITORY);
  if (!pr) return null;
  const { sha, ref } = pr.head;
  const [runs, statuses, compare] = await Promise.all([
    all(`/{repo}/commits/${sha}/check-runs`, 'check_runs'),
    all(`/{repo}/commits/${sha}/statuses`),
    api(`/{repo}/compare/main...${sha}`),
  ]);
  return { number: pr.number, branch: ref, members: trainMembers(pr.body), checks: gateState(runs, statuses), onMain: compare.behind_by === 0 };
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
    train: await readTrain(pulls),
  };
}

/** Merges a PR and closes its ticket. With `sha`, GitHub refuses when the branch has another commit by now. */
async function merge({ pr, issue, sha }) {
  const body = { merge_method: 'squash', commit_message: issue ? `Closes #${issue}` : '', ...(sha ? { sha } : {}) };
  // Right after another merge GitHub still works out whether this one fits, and answers 405 until then
  for (let attempt = 1; ; attempt++) {
    try {
      await api(`/{repo}/pulls/${pr}/merge`, { method: 'PUT', body });
      break;
    } catch (error) {
      if (!sha || attempt === 6 || !/: 405 /.test(error.message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
  if (!issue) return;
  await setLabels(issue, { remove: [LABEL.working, LABEL.waiting] });
  // The reviewers confirmed every criterion, so they are ticked; the rest of the text stays as it is.
  const ticket = await api(`/{repo}/issues/${issue}`);
  const ticked = tickCriteria(ticket.body);
  const patch = { state: 'closed', state_reason: 'completed', ...(ticked === ticket.body ? {} : { body: ticked }) };
  await api(`/{repo}/issues/${issue}`, { method: 'PATCH', body: patch });
}

/** Merges the approved PRs into a new branch and opens its draft PR, whose checks test them together. */
async function startTrain(members) {
  // A run that was stopped halfway leaves a branch without a PR
  for (const ref of await api(`/{repo}/git/matching-refs/heads/${TRAIN_BRANCH}`)) await api(`/{repo}/git/${ref.ref}`, { method: 'DELETE', allow: [404, 422] });
  const { sha } = (await api('/{repo}/git/ref/heads/main')).object;
  const branch = `${TRAIN_BRANCH}${Date.now()}`;
  await api('/{repo}/git/refs', { method: 'POST', body: { ref: `refs/heads/${branch}`, sha } });
  const joined = [];
  for (const m of members) {
    try {
      await api('/{repo}/merges', { method: 'POST', body: { base: branch, head: m.sha, commit_message: `Test #${m.number} together with others` } });
      joined.push(m);
    } catch (error) {
      // It conflicts with one before it. It stays out; when those have landed, its builder solves the conflict.
      if (!/: 409 /.test(error.message)) throw error;
      console.log(`#${m.number} conflicts with another PR of the train`);
    }
  }
  const title = `Test together: ${joined.map((m) => `#${m.number}`).join(', ')}`;
  return api('/{repo}/pulls', { method: 'POST', body: { title, head: branch, base: 'main', draft: true, body: trainText(joined) } });
}

async function dropTrain({ pr, branch }) {
  await api(`/{repo}/pulls/${pr}`, { method: 'PATCH', body: { state: 'closed' } });
  await api(`/{repo}/git/refs/heads/${branch}`, { method: 'DELETE', allow: [404, 422] });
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
    case 'merge':
      return merge(action);
    case 'start-train':
      return startTrain(action.members);
    case 'merge-train':
      // In the order in which they were put together, so that each fits like it did there. When one fails, main has
      // moved on, the train counts as outdated and the rest gets a new one.
      for (const m of action.members) await merge({ pr: m.number, issue: m.issue, sha: m.sha });
      return dropTrain(action);
    case 'drop-train':
      return dropTrain(action);
    default:
      throw new Error(`Unknown action ${action.type}`);
  }
}

// Agents use the same limit of requests; the rest is left to them. The next pulse looks again.
const { remaining, reset } = (await api('/rate_limit')).resources.core;
const enough = remaining > 700;
if (!enough) console.log(`::warning::Only ${remaining} requests to GitHub are left until ${new Date(reset * 1000).toISOString()}; waiting`);

// After a merge main has changed, and after a train was given up the next one can start, so look again right away.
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
  let again = false;
  for (const action of actions) {
    console.log(JSON.stringify(action));
    if (dryRun) continue;
    try {
      await carryOut(action);
      again ||= ['merge', 'merge-train', 'drop-train'].includes(action.type);
    } catch (error) { // one ticket must not stop the others
      console.log(`::error::${error.message}`);
      process.exitCode = 1;
    }
  }
  if (!again) break;
}
if (!dryRun) await keepPulse();
