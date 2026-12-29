// After an agent run: open the PR, record the review or save the progress. Always runs.
import { existsSync, readFileSync } from 'node:fs';
import { all, api, setLabels } from './gh.mjs';
import { createIssue } from './fields.mjs';
import { LABEL } from './decide.mjs';
import { afterBuild, blockedOf, decisionComment, followUpIssues, forgotten, proposals, resultOf, withoutAttribution } from './run-result.mjs';
import { recordOf } from './run-record.mjs';
import { writeTimeline } from './timeline.mjs';
import { afterLimit, afterSuccess, LIMIT_PATH, limitOf } from './limit.mjs';
import { saveRecord, updateFile } from './run-store.mjs';
import { headTree, quickCheckDecision, readRecord } from './quick-check.mjs';
import { judgeDesign, mockupComment, rulesOf } from './design.mjs';
import { criteriaOf, judgeBuild, judgeReview, proofTable, verdictTable, withTable } from './criteria.mjs';

const MARK = '<!-- agent-progress -->';
const env = process.env;
const { ROLE: role, MODE: mode, ISSUE: issue, PR: pr, BRANCH: branch, AGENT_BOT: bot } = env;
const result = resultOf({ planOutcome: env.PLAN_OUTCOME, backupOutcome: env.BACKUP_OUTCOME, raw: env.RESULT });
const before = env.CRITERIA ? JSON.parse(env.CRITERIA) : null;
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

/** The acceptance criteria of the ticket as it is now; none without a ticket. */
const ticketCriteria = async () => (issue ? criteriaOf((await api(`/{repo}/issues/${issue}`)).body) : []);

/** The PR shows the criteria with their proofs; a later run of the builder replaces the table. */
async function openPr(criteria, note) {
  const table = (text) => (criteria.length ? withTable(text, proofTable(criteria, result.criteria)) : text);
  const open = await api(`/{repo}/pulls?state=open&head=${env.GITHUB_REPOSITORY_OWNER}:${encodeURIComponent(branch)}`);
  if (open.length) {
    if (criteria.length) await api(`/{repo}/pulls/${open[0].number}`, { method: 'PATCH', body: { body: table(open[0].body) } });
    return undefined;
  }
  const compare = await api(`/{repo}/compare/main...${encodeURIComponent(branch)}`, { allow: [404] });
  if (!compare?.ahead_by) return rest();
  return api('/{repo}/pulls', {
    method: 'POST',
    body: {
      title: result.title, head: branch, base: 'main',
      body: table(`${result.summary}\n\n${note ? `${note}\n\n` : ''}${issue ? `Closes #${issue}\n\n` : ''}Built by \`${role}\` ([run](${runUrl})).`),
    },
  });
}

/** Tells the builder, in a comment the next run reads, which proofs are missing. */
const comment = (body) => issue && api(`/{repo}/issues/${issue}/comments`, { method: 'POST', body: { body } });

const readLog = (file) => {
  try { return file && existsSync(file) ? readFileSync(file, 'utf8') : ''; } catch { return ''; }
};

/**
 * Tells all agents that the plan has no capacity, or that it serves again (limit.mjs). A crash changes nothing.
 * A rehearsal without an answer counts as the limit, so that it shows what a real one does. Never stops the rest.
 */
async function saveLimit() {
  const now = Date.now();
  const found = result ? null : env.REHEARSAL === 'true' ? { reset: null } : limitOf([readLog(env.PLAN_LOG), readLog(env.BACKUP_LOG)], now);
  if (!result && !found) return;
  try {
    if (found) await updateFile(LIMIT_PATH, (l) => afterLimit(l, { now, reset: found.reset }), 'chore(runs): the plan has no capacity');
    else await updateFile(LIMIT_PATH, (l) => afterSuccess(l, { now, modelStartedAt: Date.parse(env.MODEL_STARTED) }), 'chore(runs): the plan serves again');
  } catch (error) {
    console.log(`::warning::State of the plan's limit not saved: ${error.message}`);
  }
}

/** One record per run on the data branch (docs/agents/README.md, "Measuring the runs"); never stops the rest. */
async function saveRun() {
  const logs = [readLog(env.PLAN_LOG), readLog(env.BACKUP_LOG)];
  const finishedAt = new Date().toISOString();
  let record;
  try {
    record = recordOf({
      role, issue, pr, reason: env.REASON, mode, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
      startedAt: env.STARTED, modelStartedAt: env.MODEL_STARTED, finishedAt, result, changed: env.CHANGED === 'true',
      planOutcome: env.PLAN_OUTCOME, backupOutcome: env.BACKUP_OUTCOME, rehearsal: env.REHEARSAL === 'true', logs,
    });
  } catch (error) {
    console.log(`::warning::Run record not made: ${error.message}`);
  }
  // The timeline of the run in the summary of the job, also when the record could not be made.
  writeTimeline({ logs, startedAt: env.STARTED, modelStartedAt: env.MODEL_STARTED, finishedAt, result: record?.result, file: env.GITHUB_STEP_SUMMARY });
  if (!record) return;
  try {
    // Shown as failed, so that crashesOf() and the alarms see it; a reached limit is no crash.
    if (record.result === 'crashed') process.exitCode = 1;
    console.log(`Run record: ${await saveRecord(record)} (${record.result})`);
  } catch (error) {
    console.log(`::warning::Run record not saved: ${error.message}`);
  }
}

/**
 * A `blocked` with its proof hands the ticket to the ticket writer; branch, PR and progress notes stay. Without a proof
 * the comment says so and the run counts as unfinished. Returns whether the ticket is now blocked.
 */
async function reportBlocked() {
  const { blocked, comment: text } = blockedOf(result, role);
  if (!text) return false;
  if (!issue) {
    console.log(`::warning::${role} reported blocked work without a ticket; it counts as unfinished`);
    return false;
  }
  await comment(text);
  if (blocked) await setLabels(issue, { add: [LABEL.blocked], remove: [LABEL.working, LABEL.waiting] });
  return blocked;
}

/**
 * Only a broken rule of the trusted guide rejects; in a later review a new finding must be about a changed file.
 * Screenshots are in the artifact `screenshots` of the run.
 */
async function judgeDesignReview() {
  const guide = ['.control/docs/design.md', 'docs/design.md'].find((f) => existsSync(f));
  const rules = rulesOf(guide ? readFileSync(guide, 'utf8') : '');
  // An unknown earlier commit (the branch was rewritten) counts as a first review.
  const compare = env.SINCE ? await api(`/{repo}/compare/${env.SINCE}...${env.HEAD_SHA}`, { allow: [404] }) : null;
  const changedSince = compare ? (compare.files ?? []).map((f) => f.filename) : null;
  const judged = judgeDesign(result, { rules, changedSince });
  const shots = `Screenshots: artifact \`screenshots\` of the [run](${runUrl}).`;
  return { approve: judged.approve, report: [judged.report, judged.findings.length ? shots : ''].filter(Boolean).join('\n\n') };
}

await saveRun();
await saveLimit();
await saveProgress();
const blockedReport = mode === 'review' || mode === 'build' ? result?.blocked : undefined;
const isBlocked = blockedReport ? await reportBlocked() : false;
if (isBlocked) {
  // Nothing else happens to the ticket before the decision: no verdict, no new PR, no rest.
} else if (blockedReport && mode === 'review') {
  await rest(); // a blocked without proof is no verdict; the review runs again
} else if (mode === 'review') {
  if (result) {
    // The code reviewer confirms every criterion itself; its approval counts only then.
    const criteria = await ticketCriteria();
    const required = role === 'code-reviewer' && criteria.length > 0;
    const { approve, report } = role === 'designer' ? await judgeDesignReview() : judgeReview({ result, criteria, required });
    await api(`/{repo}/statuses/${env.HEAD_SHA}`, {
      method: 'POST',
      body: {
        context: `agent-review/${role}`, state: approve ? 'success' : 'failure',
        description: approve ? 'Approved' : 'Changes requested', target_url: runUrl,
      },
    });
    const parts = [`**${role}: ${approve ? 'approved' : 'changes requested'}**`, result.summary];
    if (required || result.criteria?.length) parts.push(`## Acceptance criteria\n\n${verdictTable(criteria, result.criteria)}`);
    if (report) parts.push(report);
    await api(`/{repo}/pulls/${pr}/reviews`, {
      method: 'POST',
      body: { event: 'COMMENT', commit_id: env.HEAD_SHA, body: parts.join('\n\n') },
    });
  } else await rest();
} else if (mode === 'mockup') {
  // The mockup goes onto the ticket; then the ticket is ready for its builder.
  if (result && issue) {
    await comment(withoutAttribution(mockupComment(result)));
    await setLabels(issue, { add: [LABEL.ready], remove: [LABEL.mockup, LABEL.working, LABEL.waiting] });
  } else await rest();
} else if (mode === 'ideas') {
  const titles = new Set((await all('/{repo}/issues?state=all')).map((i) => i.title));
  for (const body of proposals(result?.ideas ?? [], titles)) await createIssue(body);
} else if (mode === 'judge') {
  if (result) {
    await api(`/{repo}/issues/${issue}/comments`, { method: 'POST', body: { body: `**${result.accept ? 'Accepted' : 'Rejected'}**\n\n${result.reason}` } });
    await setLabels(issue, { add: result.accept ? [LABEL.idea] : [], remove: [LABEL.proposed, LABEL.working, LABEL.waiting] });
    if (!result.accept) await api(`/{repo}/issues/${issue}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'not_planned' } });
  } else await rest();
} else if (mode === 'tickets' && env.REASON === 'blocked') {
  // The decision on a blocked ticket: the ticket stays open and continues on its branch and PR.
  if (result && issue) {
    await comment(decisionComment(result));
    await setLabels(issue, { add: [LABEL.working], remove: [LABEL.blocked, LABEL.waiting] });
  } else await rest();
} else if (mode === 'tickets') {
  if (result && issue) {
    await setLabels(issue, { remove: [LABEL.working, LABEL.waiting, LABEL.idea] });
    await api(`/{repo}/issues/${issue}`, { method: 'PATCH', body: { state: 'closed' } });
  } else await rest();
} else {
  // `done: true` counts only with a proof for every criterion of the unchanged ticket (criteria.mjs).
  const criteria = result?.done ? await ticketCriteria() : [];
  const judged = judgeBuild({ result, before, after: criteria, ticket: Boolean(issue) });
  // `done: true` counts only with a passed quick check on the files of the last commit (quick-check.mjs).
  const quick = judged.finished ? quickCheckDecision(readRecord(), headTree()) : { finished: false, note: null };
  const finished = judged.finished && quick.finished;
  for (const report of [judged.report, quick.note].filter(Boolean)) {
    console.log(`::warning::${report.split('\n')[0]}`);
    await comment(report);
    // Without a ticket and a PR nobody reads the comment: the run ends red, so the pulse repeats it and unstick.mjs reports it.
    if (!issue && !pr && env.CHANGED === 'true') {
      console.log(`::error::The work of ${role} got no pull request; it is on the branch ${branch}`);
      process.exitCode = 1;
    }
  }
  // A blocked without proof is unfinished work, also when the result says done (blockedOf()).
  const next = afterBuild({ result: result && { ...result, done: finished && !blockedReport }, changed: env.CHANGED === 'true', pr });
  if (next.openPr) await openPr(criteria, finished ? quick.note : null);
  if (next.rest) await rest();
  if (result?.followUps?.length) {
    const titles = new Set((await all('/{repo}/issues?state=all')).map((i) => i.title));
    for (const body of followUpIssues(result.followUps, titles, issue)) await createIssue(body);
  }
}
// Should an agent have created a ticket itself, it has no labels; as an idea it reaches the ticket writer.
for (const number of forgotten(await all('/{repo}/issues?state=open'), bot)) await setLabels(number, { add: [LABEL.idea] });
await api('/{repo}/actions/workflows/orchestrator.yml/dispatches', { method: 'POST', body: { ref: 'main' } });
