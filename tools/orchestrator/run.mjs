// Reads the repository's state, asks decide() for the next action and carries it out.
import { all, api, setLabels } from './gh.mjs';
import { decide, LABEL } from './decide.mjs';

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

async function readPr(number) {
  const pr = await api(`/{repo}/pulls/${number}`);
  const sha = pr.head.sha;
  const [runs, statuses, files] = await Promise.all([
    all(`/{repo}/commits/${sha}/check-runs`, 'check_runs'),
    all(`/{repo}/commits/${sha}/statuses`),
    all(`/{repo}/pulls/${number}/files`),
  ]);
  const reviews = {};
  for (const s of statuses.toReversed()) {
    if (s.context.startsWith('agent-review/')) reviews[s.context.slice('agent-review/'.length)] = s.state;
  }
  const checks = gateState(runs, statuses);
  return {
    number, checks, reviews,
    branch: pr.head.ref,
    files: files.map((f) => f.filename),
    conflicting: pr.mergeable_state === 'dirty',
    behind: pr.mergeable_state === 'behind',
    createdAt: Date.parse(pr.created_at),
    updatedAt: Date.parse(pr.updated_at),
    sameFailureCount: checks === 'failure' ? await sameFailureCount(number, sha) : 0,
  };
}

async function readState() {
  const [openIssues, closed, pulls, ...active] = await Promise.all([
    all('/{repo}/issues?state=open'),
    all('/{repo}/issues?state=closed'),
    all('/{repo}/pulls?state=open'),
    // "pending" is a run that waits for the one before it
    ...['queued', 'pending', 'in_progress'].map((status) => api(`/{repo}/actions/workflows/agent.yml/runs?status=${status}`)),
  ]);
  const own = pulls.filter((p) => p.head.repo?.full_name === process.env.GITHUB_REPOSITORY && !p.draft);
  return {
    enabled: process.env.AGENTS_ENABLED === 'true',
    agentRunning: active.some((runs) => runs.total_count > 0),
    now: Date.now(),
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
      const inputs = {
        role: action.role, issue: String(action.issue ?? ''), pr: String(action.pr ?? ''), reason: action.reason,
      };
      return api('/{repo}/actions/workflows/agent.yml/dispatches', { method: 'POST', body: { ref: 'main', inputs } });
    }
    case 'update-branch':
      return api(`/{repo}/pulls/${action.pr}/update-branch`, { method: 'PUT', body: {} });
    case 'merge': {
      await api(`/{repo}/pulls/${action.pr}/merge`, { method: 'PUT', body: { merge_method: 'squash', commit_message: action.issue ? `Closes #${action.issue}` : '' } });
      if (action.issue) {
        await setLabels(action.issue, { remove: [LABEL.working, LABEL.waiting] });
        await api(`/{repo}/issues/${action.issue}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
      }
      return undefined;
    }
    default:
      throw new Error(`Unknown action ${action.type}`);
  }
}

// A merge or branch update starts no agent, so look again right away; stop after an agent starts.
for (let step = 0; step < 5; step++) {
  const action = decide(await readState());
  console.log(action ? JSON.stringify(action) : 'Nothing to do');
  if (!action || dryRun) break;
  await carryOut(action);
  if (action.type !== 'merge') break;
}
