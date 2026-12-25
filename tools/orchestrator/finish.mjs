// After an agent run: open the PR, record the review or save the progress. Always runs.
import { existsSync, readFileSync } from 'node:fs';
import { all, api, setLabels } from './gh.mjs';
import { LABEL } from './decide.mjs';
import { afterBuild, proposals, resultOf, withoutAttribution } from './run-result.mjs';
import { recordOf } from './run-record.mjs';
import { saveRecord } from './run-store.mjs';

const MARK = '<!-- agent-progress -->';
const env = process.env;
const { ROLE: role, MODE: mode, ISSUE: issue, PR: pr, BRANCH: branch, AGENT_BOT: bot } = env;
const result = resultOf({ planOutcome: env.PLAN_OUTCOME, backupOutcome: env.BACKUP_OUTCOME, raw: env.RESULT });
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

const readLog = (file) => {
  try { return file && existsSync(file) ? readFileSync(file, 'utf8') : ''; } catch { return ''; }
};

/** One record per run on the data branch (docs/agents/README.md, "Measuring the runs"); never stops the rest. */
async function saveRun() {
  try {
    const record = recordOf({
      role, issue, pr, reason: env.REASON, mode, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
      startedAt: env.STARTED, finishedAt: new Date().toISOString(), result, changed: env.CHANGED === 'true',
      planOutcome: env.PLAN_OUTCOME, backupOutcome: env.BACKUP_OUTCOME, rehearsal: env.REHEARSAL === 'true',
      logs: [readLog(env.PLAN_LOG), readLog(env.BACKUP_LOG)],
    });
    console.log(`Run record: ${await saveRecord(record)} (${record.result})`);
  } catch (error) {
    console.log(`::warning::Run record not saved: ${error.message}`);
  }
}

await saveRun();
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
} else {
  const next = afterBuild({ result, changed: env.CHANGED === 'true', pr });
  if (next.openPr) await openPr();
  if (next.rest) await rest();
}
await api('/{repo}/actions/workflows/orchestrator.yml/dispatches', { method: 'POST', body: { ref: 'main' } });
