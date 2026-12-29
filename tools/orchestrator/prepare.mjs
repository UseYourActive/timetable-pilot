// Before an agent run: choose the branch, collect trusted context, and emit the prompt.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { all, api } from './gh.mjs';
import { contextText, isTrusted, progressOf } from './context.mjs';
import { branchOf, buildPrompt, lastReview, modeOf, REVIEWERS, schemaOf } from './run-result.mjs';
import { criteriaOf } from './criteria.mjs';

const { ROLE: role, ISSUE: issue, PR: pr, REASON: reason, AGENT_BOT: bot } = process.env;

const output = (name, value) => {
  const end = `END_${randomUUID()}`;
  appendFileSync(process.env.GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`);
};

const context = { bot }; // what contextText() makes the text of
let branch = 'main';
let criteria = [];
if (issue) {
  const ticket = await api(`/{repo}/issues/${issue}`);
  if (!isTrusted(ticket, bot)) throw new Error(`Issue #${issue} was not written by a trusted author`);
  // An existing branch wins, so a ticket whose title the ticket writer corrected keeps its earlier work.
  const refs = await api(`/{repo}/git/matching-refs/heads/feature/${issue}-`);
  branch = branchOf(issue, ticket.title, (refs ?? []).map((r) => r.ref));
  criteria = criteriaOf(ticket.body);
  const comments = await all(`/{repo}/issues/${issue}/comments`);
  const epic = await api(`/{repo}/issues/${issue}/parent`, { allow: [404] });
  const parts = epic ? await all(`/{repo}/issues/${epic.number}/sub_issues`) : [];
  Object.assign(context, { ticket, comments, epic, parts });
  mkdirSync('.agent', { recursive: true });
  writeFileSync('.agent/progress.md', progressOf(comments, bot));
} else if (modeOf(role, reason) === 'build') {
  branch = `maintenance/${role}-${new Date().toISOString().slice(0, 10)}`;
}
let since = null; // the commit of the last review by this role, for its next one
if (pr) {
  const pull = await api(`/{repo}/pulls/${pr}`);
  if (pull.head.repo?.full_name !== process.env.GITHUB_REPOSITORY) throw new Error('PR comes from a fork');
  branch = pull.head.ref;
  const reviews = await all(`/{repo}/pulls/${pr}/reviews`);
  Object.assign(context, { pull, reviews });
  if (REVIEWERS.includes(role)) since = lastReview(reviews, bot, role)?.commit ?? null;
}
mkdirSync('.agent', { recursive: true });
writeFileSync('.agent/context.md', contextText(context));
const mode = modeOf(role, reason);
output('bot_id', String((await api(`/users/${encodeURIComponent(bot)}`)).id));
output('branch', branch);
output('mode', mode);
output('schema', JSON.stringify(schemaOf(role, reason)));
output('since', since ?? '');
// finish.mjs compares them with the ticket after the run: builders may not change them.
output('criteria', JSON.stringify(criteria));
output('prompt', buildPrompt({ role, reason, pr, since, ticket: Boolean(issue) }));
