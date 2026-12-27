// Before an agent run: choose the branch, collect trusted context, and emit the prompt.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { all, api } from './gh.mjs';
import { branchOf, buildPrompt, modeOf, schemaOf } from './run-result.mjs';
import { lastDesignReview } from './design.mjs';
import { criteriaOf } from './criteria.mjs';

export const PROGRESS_MARK = '<!-- agent-progress -->';
const { ROLE: role, ISSUE: issue, PR: pr, REASON: reason, AGENT_BOT: bot } = process.env;
const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const trusted = (c) => TRUSTED.has(c.author_association) || c.user.login === bot;

const output = (name, value) => {
  const end = `END_${randomUUID()}`;
  appendFileSync(process.env.GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`);
};

const context = [];
let branch = 'main';
let criteria = [];
if (issue) {
  const ticket = await api(`/{repo}/issues/${issue}`);
  if (!trusted(ticket)) throw new Error(`Issue #${issue} was not written by a trusted author`);
  // An existing branch wins, so a ticket whose title the ticket writer corrected keeps its earlier work.
  const refs = await api(`/{repo}/git/matching-refs/heads/feature/${issue}-`);
  branch = branchOf(issue, ticket.title, (refs ?? []).map((r) => r.ref));
  criteria = criteriaOf(ticket.body);
  const comments = (await all(`/{repo}/issues/${issue}/comments`)).filter(trusted);
  context.push(`# Ticket #${issue}: ${ticket.title}`, ticket.body ?? '');
  for (const c of comments) context.push(`## Comment by ${c.user.login}`, c.body);
  const epic = await api(`/{repo}/issues/${issue}/parent`, { allow: [404] });
  if (epic && trusted(epic)) {
    const parts = await all(`/{repo}/issues/${epic.number}/sub_issues`);
    context.push(`# The bigger picture: #${epic.number} ${epic.title}`, epic.body ?? '',
      'Its tickets; build only your own, and fit it to the others:', parts.map((i) => `- #${i.number} (${i.state}) ${i.title}`).join('\n'));
  }
  const progress = comments.findLast((c) => c.body.startsWith(PROGRESS_MARK));
  mkdirSync('.agent', { recursive: true });
  writeFileSync('.agent/progress.md', progress ? progress.body.slice(PROGRESS_MARK.length).trim() : '');
} else if (modeOf(role, reason) === 'build') {
  branch = `maintenance/${role}-${new Date().toISOString().slice(0, 10)}`;
}
let since = null; // the commit of the last design review, for the next one (design.mjs)
if (pr) {
  const pull = await api(`/{repo}/pulls/${pr}`);
  if (pull.head.repo?.full_name !== process.env.GITHUB_REPOSITORY) throw new Error('PR comes from a fork');
  branch = pull.head.ref;
  context.push(`# PR #${pr}: ${pull.title}`, pull.body ?? '');
  const reviews = (await all(`/{repo}/pulls/${pr}/reviews`)).filter(trusted);
  for (const r of reviews) {
    if (r.body) context.push(`## Review by ${r.user.login} (${r.state}) of commit ${r.commit_id}`, r.body);
  }
  if (role === 'designer') since = lastDesignReview(reviews, bot)?.commit ?? null;
}
mkdirSync('.agent', { recursive: true });
writeFileSync('.agent/context.md', context.join('\n\n'));
const mode = modeOf(role, reason);
output('bot_id', String((await api(`/users/${encodeURIComponent(bot)}`)).id));
output('branch', branch);
output('mode', mode);
output('schema', JSON.stringify(schemaOf(role, reason)));
output('since', since ?? '');
// finish.mjs compares them with the ticket after the run: builders may not change them.
output('criteria', JSON.stringify(criteria));
output('prompt', buildPrompt({ role, reason, pr, since }));
