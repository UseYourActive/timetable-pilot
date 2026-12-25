// Turns the dependency analyst's verdict into a ticket, and merges safe updates once CI is green.
import { all, api } from './gh.mjs';
import { ideas, reportBody } from './dependency-report.mjs';
import { analysisOf, withoutAttribution } from './run-result.mjs';

const { PR: pr } = process.env;
const analysis = JSON.parse(withoutAttribution(process.env.RESULT));
const { verdict, title } = analysis;
const safe = verdict === 'safe';
const pull = await api(`/{repo}/pulls/${pr}`);
const sha = process.env.HEAD_SHA || pull.head.sha; // the commit that was analysed
const builder = pull.head.ref.includes('/frontend/') ? 'frontend-developer' : 'backend-developer';
const labels = ['type:dependency', analysis.security ? 'P0' : 'P2', ...(verdict === 'needs-changes' ? ['agent:ready', `role:${builder}`] : [])];
const next = {
  safe: `Merges by itself once CI is green: #${pr}.`,
  'needs-changes': `Apply the update together with the changes above in this ticket's PR, then close #${pr}.`,
  reject: `Not recommended. #${pr} was closed; Dependabot offers the next version.`,
}[verdict];
const text = { title: `[deps] ${title}`.slice(0, 200), labels, body: reportBody(analysis, next).slice(0, 65_000) };

// A repeated analysis updates its ticket instead of adding another one.
const known = analysisOf(await all(`/{repo}/issues/${pr}/comments`));
const issue = known
  ? await api(`/{repo}/issues/${known}`, { method: 'PATCH', body: { ...text, state: 'open' } })
  : await api('/{repo}/issues', { method: 'POST', body: text });
if (!known) await api(`/{repo}/issues/${pr}/comments`, { method: 'POST', body: { body: `Analysis: #${issue.number} (${verdict})` } });

const titles = new Set((await all('/{repo}/issues?state=all')).map((i) => i.title));
for (const idea of ideas(analysis, issue.number)) {
  if (!titles.has(idea.title)) await api('/{repo}/issues', { method: 'POST', body: idea });
}

/** Auto-merge waits for the required checks; GitHub refuses it when they are green already, so merge then. */
async function mergeWhenGreen() {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.GH_TOKEN}` },
    body: JSON.stringify({
      query: `mutation($id: ID!, $sha: GitObjectID!) {
        enablePullRequestAutoMerge(input: {pullRequestId: $id, mergeMethod: SQUASH, expectedHeadOid: $sha}) { clientMutationId } }`,
      variables: { id: pull.node_id, sha },
    }),
  });
  const { errors } = await response.json();
  if (!errors) return;
  if (!errors.some((e) => /clean status/i.test(e.message))) throw new Error(JSON.stringify(errors));
  await api(`/{repo}/pulls/${pr}/merge`, { method: 'PUT', body: { merge_method: 'squash', sha } });
}

if (safe) {
  await mergeWhenGreen();
  await api(`/{repo}/issues/${issue.number}`, { method: 'PATCH', body: { state: 'closed' } });
} else if (verdict === 'reject') {
  await api(`/{repo}/pulls/${pr}`, { method: 'PATCH', body: { state: 'closed' } });
  await api(`/{repo}/issues/${issue.number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'not_planned' } });
}
