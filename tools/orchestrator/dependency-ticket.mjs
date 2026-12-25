// Turns the dependency analyst's verdict into a ticket, and auto-merge for safe updates.
import { api } from './gh.mjs';

const { PR: pr } = process.env;
const { verdict, title, report } = JSON.parse(process.env.RESULT);
const safe = verdict === 'safe';
const labels = ['type:dependency', 'P2', ...(verdict === 'needs-changes' ? ['agent:ready', 'role:backend-developer'] : [])];
const next = {
  safe: `Merges by itself once CI is green: #${pr}.`,
  'needs-changes': `Apply the update together with the changes above in this ticket's PR, then close #${pr}.`,
  reject: `Not recommended. #${pr} was closed; Dependabot offers the next version.`,
}[verdict];
const issue = await api('/{repo}/issues', {
  method: 'POST',
  body: { title: `[deps] ${title}`.slice(0, 200), labels, body: `**Verdict: ${verdict}**\n\n${report}\n\n---\n${next}` },
});
await api(`/{repo}/issues/${pr}/comments`, { method: 'POST', body: { body: `Analysis: #${issue.number} (${verdict})` } });
if (safe) {
  const { node_id: id } = await api(`/{repo}/pulls/${pr}`);
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.GH_TOKEN}` },
    body: JSON.stringify({
      query: 'mutation($id: ID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, mergeMethod: SQUASH}) { clientMutationId } }',
      variables: { id },
    }),
  });
  const data = await response.json();
  if (data.errors) throw new Error(JSON.stringify(data.errors));
  await api(`/{repo}/issues/${issue.number}`, { method: 'PATCH', body: { state: 'closed' } });
} else if (verdict === 'reject') {
  await api(`/{repo}/pulls/${pr}`, { method: 'PATCH', body: { state: 'closed' } });
}
