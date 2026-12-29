// The safety net against stuck work: finds things that no other workflow will move again, and moves them.
// remedies() is a pure function (tested); the rest reads GitHub and carries the remedies out.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/unstick.mjs [--dry-run]
import { crashesOf } from './decide.mjs';
import { all, api, setLabels } from './gh.mjs';
import { createIssue } from './fields.mjs';

const HOUR = 3_600_000;
const ANALYSES_PER_DAY = 3;
const CRASHES_IN_A_ROW = 5;
export const OWNER_TITLE = 'The agents need the owner';
/** Workflows whose failure on main nobody else looks at. */
export const WATCHED = ['ci.yml', 'nightly.yml', 'pages.yml', 'codeql.yml', 'held-updates.yml', 'scheduled-agents.yml', 'orchestrator.yml', 'pulse.yml', 'sonar-tickets.yml', 'release.yml', 'ticket-upkeep.yml', 'agent-eval.yml'];
export const failureTitle = (name) => `Fix the workflow "${name}" on main`;

function updateRemedy(pr, now) {
  if (now - pr.createdAt < HOUR || pr.analysisRunning || pr.conflicting) return null; // Dependabot resolves its conflicts
  const { analysis } = pr;
  const mergeLost = analysis?.verdict === 'safe' && !pr.autoMerge && pr.checks === 'success';
  if (!analysis || mergeLost) {
    if (pr.analysesToday < ANALYSES_PER_DAY) return { type: 'analyse', pr: pr.number };
    return {
      type: 'ticket', title: `Fix the analysis of dependency update #${pr.number}`, role: 'debugger',
      text: `The dependency analysis of #${pr.number} ran ${pr.analysesToday} times in a day without finishing its work. Find the cause in the logs of the workflow "Dependency analysis" and fix it.`,
    };
  }
  if (analysis.verdict === 'safe' && pr.checks === 'failure' && pr.attempt === 1) return { type: 'rerun', run: pr.run, name: `CI of #${pr.number}` };
  if (analysis.verdict === 'safe' && pr.checks === 'failure') return { type: 'needs-changes', pr: pr.number, issue: analysis.issue };
  if (analysis.verdict === 'needs-changes' && analysis.closed) {
    return { type: 'close-pr', pr: pr.number, text: `Done in #${analysis.issue}.` };
  }
  return null;
}

/**
 * @param {object} state now, updates (Dependabot PRs), maintenance (PRs of scheduled agents), leftovers (branch names), workflows (latest
 *   finished run on main), openTitles (Set), closedAt (Map of ticket title to closing time), readyTickets, lastMerge,
 *   agentRuns (finished agent runs, newest first)
 * @returns {object[]} what to do; empty when everything moves
 */
export function remedies(state) {
  const { now } = state;
  const result = state.updates.map((pr) => updateRemedy(pr, now));

  // Nobody waits for these: the next scheduled run starts again from the newest main.
  for (const pr of state.maintenance) {
    if (pr.checks === 'failure' && now - pr.createdAt > 24 * HOUR) {
      result.push({ type: 'close-pr', pr: pr.number, text: 'Still failing after a day. The next scheduled run starts again from the newest `main`.' });
    }
  }

  // Branches whose PR was closed without merging; GitHub deletes only merged ones. The PR can restore its branch.
  for (const branch of state.leftovers) result.push({ type: 'delete-branch', branch });

  for (const run of state.workflows) {
    if (!['failure', 'timed_out', 'startup_failure'].includes(run.conclusion)) continue;
    const title = failureTitle(run.name);
    if ((state.closedAt.get(title) ?? 0) > run.createdAt) continue; // fixed since; waits for its next run
    if (run.attempt === 1 && run.conclusion !== 'startup_failure') result.push({ type: 'rerun', run: run.id, name: run.name });
    else {
      result.push({
        type: 'ticket', title, role: 'debugger',
        text: `The newest run of "${run.name}" on \`main\` failed twice: ${run.url}. Find the cause in its logs and fix it. Do not weaken or remove the check.`,
      });
    }
  }

  // Agents that crash as soon as they start. When all do, no agent can repair it, so the owner hears of it at once.
  const agentRuns = (state.agentRuns ?? []).filter((r) => r.conclusion !== 'cancelled' && r.conclusion !== 'skipped');
  const crashed = agentRuns.slice(0, CRASHES_IN_A_ROW);
  if (crashed.length === CRASHES_IN_A_ROW && crashed.every((r) => r.conclusion !== 'success')) {
    result.push({
      type: 'owner', title: OWNER_TITLE,
      text: `The last ${CRASHES_IN_A_ROW} agent runs crashed, so no agent can repair this. Newest: ${crashed[0].html_url}. The agents keep trying, at most once an hour per ticket. This ticket can be closed once work continues.`,
    });
    return result.filter((x) => x && !(x.title && state.openTitles.has(x.title)));
  }
  for (const { role, issue, pr, count, started } of crashesOf(agentRuns).values()) {
    // Regular work runs once a day or a week, so its first crash counts.
    if ((issue || pr) && count < CRASHES_IN_A_ROW) continue;
    const work = issue ? `#${issue}` : pr ? `PR #${pr}` : `the regular work of ${role}`;
    const title = `Fix the agent runs for ${work}`;
    if ((state.closedAt.get(title) ?? 0) > started) continue; // fixed since; waits for its next run (#827)
    result.push({
      type: 'ticket', title, role: 'debugger',
      text: `The newest agent runs for ${work} crashed (${count} in a row) while others work. Find the cause in the logs of the workflow "Agent" and fix it.`,
    });
  }

  // Everything above is work for agents. This is for when the agents themselves do not get anywhere.
  if (state.readyTickets > 0 && now - state.lastMerge > 48 * HOUR) {
    result.push({
      type: 'owner', title: OWNER_TITLE,
      text: 'Nothing was merged for two days although tickets are ready. Usual causes: the plan token has expired (secret `AGENT_PLAN_TOKEN`), the weekly limit of the plan is reached, or the GitHub App lost access. The newest runs of the workflow "Agent" show which one. This ticket can be closed once work continues.',
    });
  }
  return result.filter((x) => x && !(x.title && state.openTitles.has(x.title)));
}

function checksOf(runs, statuses) {
  const ci = runs.filter((r) => r.name === 'ci-ok').sort((a, b) => b.id - a.id)[0];
  const guard = statuses.find((s) => s.context === 'gate-guard')?.state;
  if (guard === 'failure' || (ci?.status === 'completed' && ci.conclusion !== 'success')) return 'failure';
  return guard === 'success' && ci?.conclusion === 'success' ? 'success' : 'pending';
}

async function readPr(listed, issues, analyses, now) {
  const [pr, runs, statuses, comments] = await Promise.all([
    api(`/{repo}/pulls/${listed.number}`),
    all(`/{repo}/commits/${listed.head.sha}/check-runs`, 'check_runs'),
    all(`/{repo}/commits/${listed.head.sha}/statuses`),
    all(`/{repo}/issues/${listed.number}/comments`),
  ]);
  const match = comments.filter((c) => c.user.type === 'Bot').map((c) => c.body.match(/^Analysis: #(\d+) \(([\w-]+)\)/)).findLast(Boolean);
  const ci = runs.filter((r) => r.name === 'ci-ok').sort((a, b) => b.id - a.id)[0];
  const run = checksOf(runs, statuses) === 'failure' && ci ? await api(`/{repo}/actions/runs/${ci.details_url.match(/runs\/(\d+)/)[1]}`) : null;
  const own = analyses.filter((r) => r.display_title.endsWith(`PR ${pr.number}`));
  return {
    number: pr.number, createdAt: Date.parse(pr.created_at), conflicting: pr.mergeable_state === 'dirty',
    autoMerge: pr.auto_merge !== null, checks: checksOf(runs, statuses),
    analysis: match ? { issue: Number(match[1]), verdict: match[2], closed: issues.get(Number(match[1]))?.state === 'closed' } : null,
    run: run?.id, attempt: run?.conclusion === 'failure' ? run.run_attempt : null,
    analysisRunning: own.some((r) => r.status !== 'completed'),
    analysesToday: own.filter((r) => now - Date.parse(r.created_at) < 24 * HOUR).length,
  };
}

async function readState() {
  const now = Date.now();
  const runsOf = async (file, query) => (await api(`/{repo}/actions/workflows/${file}/runs?${query}`)).workflow_runs;
  const [items, pulls, closedPulls, branches, analyses, latest, merged, agentRuns] = await Promise.all([
    all('/{repo}/issues?state=all'),
    all('/{repo}/pulls?state=open'),
    all('/{repo}/pulls?state=closed'),
    all('/{repo}/branches'),
    runsOf('dependency-analysis.yml', 'per_page=100'),
    Promise.all(WATCHED.map((file) => runsOf(file, 'branch=main&status=completed&per_page=20'))),
    api('/{repo}/commits?sha=main&per_page=1'),
    runsOf('agent.yml', 'status=completed&per_page=100'),
  ]);
  const issues = new Map(items.filter((i) => !i.pull_request).map((i) => [i.number, i]));
  const read = (list) => Promise.all(list.map((p) => readPr(p, issues, analyses, now)));
  return {
    now,
    agentRuns,
    updates: await read(pulls.filter((p) => p.user.login === 'dependabot[bot]')),
    maintenance: await read(pulls.filter((p) => p.head.ref.startsWith('maintenance/'))),
    leftovers: branches.map((b) => b.name).filter((name) => /^(dependabot|maintenance)\//.test(name)
      && closedPulls.some((p) => p.head.ref === name) && !pulls.some((p) => p.head.ref === name)),
    workflows: latest.map((runs) => runs.find((r) => r.event !== 'pull_request' && r.conclusion !== 'cancelled' && r.conclusion !== 'skipped'))
      .filter(Boolean)
      .map((r) => ({ id: r.id, name: r.name, conclusion: r.conclusion, attempt: r.run_attempt, createdAt: Date.parse(r.created_at), url: r.html_url })),
    openTitles: new Set([...issues.values()].filter((i) => i.state === 'open').map((i) => i.title)),
    closedAt: new Map([...issues.values()].filter((i) => i.closed_at).reverse().map((i) => [i.title, Date.parse(i.closed_at)])),
    readyTickets: [...issues.values()].filter((i) => i.state === 'open' && i.labels.some((l) => l.name.startsWith('agent:'))).length,
    lastMerge: Date.parse(merged[0].commit.committer.date),
  };
}

async function carryOut(x) {
  const comment = (number, body) => api(`/{repo}/issues/${number}/comments`, { method: 'POST', body: { body } });
  switch (x.type) {
    case 'analyse':
      return api('/{repo}/actions/workflows/dependency-analysis.yml/dispatches', { method: 'POST', body: { ref: 'main', inputs: { pr: String(x.pr) } } });
    case 'rerun':
      return api(`/{repo}/actions/runs/${x.run}/rerun-failed-jobs`, { method: 'POST' });
    case 'delete-branch':
      return api(`/{repo}/git/refs/heads/${x.branch}`, { method: 'DELETE', allow: [404, 422] });
    case 'close-pr':
      await comment(x.pr, x.text);
      return api(`/{repo}/pulls/${x.pr}`, { method: 'PATCH', body: { state: 'closed' } });
    case 'needs-changes': {
      // Judged safe, but its checks fail: a builder takes over.
      await comment(x.issue, `The checks of #${x.pr} fail, so this update needs changes after all. Read the failed checks there, apply the update with the needed changes in this ticket's PR.`);
      await api(`/{repo}/issues/${x.issue}`, { method: 'PATCH', body: { state: 'open' } });
      const files = await all(`/{repo}/pulls/${x.pr}/files`);
      const role = files.every((f) => f.filename.startsWith('frontend/')) ? 'frontend-developer' : 'backend-developer';
      await setLabels(x.issue, { add: ['agent:ready', `role:${role}`] });
      return comment(x.pr, `Analysis: #${x.issue} (needs-changes)`);
    }
    case 'ticket':
      return createIssue({
        title: x.title, labels: ['type:bug', 'P0', `role:${x.role}`, 'agent:ready'],
        body: `## Goal\n${x.text}\n\n## Acceptance criteria\n- [ ] The cause is written on this ticket\n- [ ] The workflow succeeds again\n- [ ] A test or check would catch the same cause earlier, where that is possible`,
      });
    case 'owner':
      return createIssue({ title: x.title, labels: ['needs-owner', 'P0'], assignees: [process.env.GITHUB_REPOSITORY.split('/')[0]], body: x.text });
    default:
      throw new Error(`Unknown remedy ${x.type}`);
  }
}

if (process.argv[1]?.endsWith('unstick.mjs')) {
  const found = remedies(await readState());
  if (!found.length) console.log('Nothing is stuck');
  let failed = false;
  for (const remedy of found) {
    console.log(JSON.stringify(remedy));
    if (process.argv.includes('--dry-run')) continue;
    try {
      await carryOut(remedy);
    } catch (error) { // one failure must not stop the others
      console.log(`::error::${error.message}`);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
}
