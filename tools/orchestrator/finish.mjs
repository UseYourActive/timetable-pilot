// After an agent run: open the PR, record the review or save the progress. Always runs.
import { existsSync, readFileSync } from 'node:fs';
import { all, api, setLabels } from './gh.mjs';
import { LABEL } from './decide.mjs';
import { proposals, withoutAttribution } from './run-result.mjs';

const MARK = '<!-- agent-progress -->';
const env = process.env;
const { ROLE: role, MODE: mode, ISSUE: issue, PR: pr, BRANCH: branch, AGENT_BOT: bot } = env;
const finished = env.PLAN_OUTCOME === 'success' || env.BACKUP_OUTCOME === 'success';
const result = finished && env.RESULT ? JSON.parse(withoutAttribution(env.RESULT)) : null;
const runUrl = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;

async function saveProgress() {
  if (!issue || !existsSync('.agent/progress.md')) return;
  const notes = withoutAttribution(readFileSync('.agent/progress.md', 'utf8')).trim();
  if (!notes) return;
  const body = `${MARK}\n${notes}`;
  const old = (await all(`/{repo}/issues/${issue}/comments`)).findLast(
    (c) => c.user.login === bot && c.body.startsWith(MARK),
  );
  if (old) await api(`/{repo}/issues/comments/${old.id}`, { method: 'PATCH', body: { body } });
  else await api(`/{repo}/issues/${issue}/comments`, { method: 'POST', body: { body } });
}

/** Out of tokens, crashed, or no change made: rest for a while, then the orchestrator retries. */
const rest = () => issue && setLabels(issue, { add: [LABEL.waiting], remove: [LABEL.working] });

async function openPr() {
  const open = await api(`/{repo}/pulls?state=open&head=${env.GITHUB_REPOSITORY_OWNER}:${encodeURIComponent(branch)}`);
  if (open.length) return;
  const compare = await api(`/{repo}/compare/main...${encodeURIComponent(branch)}`, { allow: [404] });
  if (!compare?.ahead_by) return rest();
  await api('/{repo}/pulls', {
    method: 'POST',
    body: {
      title: result.title, head: branch, base: 'main',
      body: `${result.summary}\n\n${issue ? `Closes #${issue}\n\n` : ''}Built by \`${role}\` ([run](${runUrl})).`,
    },
  });
}

await saveProgress();
if (mode === 'review') {
  if (result) {
    await api(`/{repo}/statuses/${env.HEAD_SHA}`, {
      method: 'POST',
      body: {
        context: `agent-review/${role}`, state: result.approve ? 'success' : 'failure',
        description: result.approve ? 'Approved' : 'Changes requested', target_url: runUrl,
      },
    });
    await api(`/{repo}/pulls/${pr}/reviews`, {
      method: 'POST',
      body: { event: 'COMMENT', commit_id: env.HEAD_SHA, body: `**${role}: ${result.approve ? 'approved' : 'changes requested'}**\n\n${result.summary}` },
    });
  } else await rest();
} else if (mode === 'ideas') {
  const titles = new Set((await all('/{repo}/issues?state=all')).map((i) => i.title));
  for (const body of proposals(result?.ideas ?? [], titles)) await api('/{repo}/issues', { method: 'POST', body });
} else if (mode === 'judge') {
  if (result) {
    await api(`/{repo}/issues/${issue}/comments`, { method: 'POST', body: { body: `**${result.accept ? 'Accepted' : 'Rejected'}**\n\n${result.reason}` } });
    await setLabels(issue, { add: result.accept ? [LABEL.idea] : [], remove: [LABEL.proposed, LABEL.working, LABEL.waiting] });
    if (!result.accept) await api(`/{repo}/issues/${issue}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'not_planned' } });
  } else await rest();
} else if (mode === 'tickets') {
  if (result && issue) {
    await setLabels(issue, { remove: [LABEL.working, LABEL.waiting, LABEL.idea] });
    await api(`/{repo}/issues/${issue}`, { method: 'PATCH', body: { state: 'closed' } });
  } else await rest();
} else if (result?.done) {
  await openPr();
  if (pr && env.CHANGED !== 'true') await rest();
} else if (!result || env.CHANGED !== 'true') {
  await rest();
}
await api('/{repo}/actions/workflows/orchestrator.yml/dispatches', { method: 'POST', body: { ref: 'main' } });
