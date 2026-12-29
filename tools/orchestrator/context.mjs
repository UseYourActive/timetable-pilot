// The text of `.agent/context.md`: what an agent has to know for its run, without the rounds and the history that are
// over. Pure, so every rule is unit-tested; prepare.mjs reads GitHub and writes the files.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/context.mjs <pr>
//        prints the part with the reviews of a pull request as an agent gets it, and its length (to stderr)
import { REVIEWERS } from './run-result.mjs';

export const PROGRESS_MARK = '<!-- agent-progress -->';
/** What a builder needs of an epic; the rest is the story of its tickets. */
export const EPIC_SECTIONS = ['The whole picture', 'Goal', 'Not part of it', 'Done when'];

const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
/** Whose texts an agent may read as instructions: people with rights in the repository, and the agents' own bot. */
export const isTrusted = (item, bot) => TRUSTED.has(item.author_association) || (Boolean(bot) && item.user?.login === bot);

const isProgress = (comment) => (comment.body ?? '').startsWith(PROGRESS_MARK);

/** The progress notes of the earlier runs, for `.agent/progress.md`; empty when there are none. */
export function progressOf(comments, bot) {
  const last = comments.findLast((c) => isTrusted(c, bot) && isProgress(c));
  return last ? last.body.slice(PROGRESS_MARK.length).trim() : '';
}

/** Role and verdict of a review by the agents (finish.mjs starts it with `**<role>: <verdict>**`); null for any other. */
function verdictOf(review, bot) {
  if (!bot || review.user?.login !== bot) return null;
  const [, role, verdict] = /^\*\*([a-z-]+): ([^*\n]+)\*\*/.exec(review.body) ?? [];
  return REVIEWERS.includes(role) ? { role, verdict } : null;
}

/**
 * The reviews of a PR: the newest one of each role in full, each older one as a line with a link. A review that no role
 * of the agents wrote always stays in full.
 * @param {object[]} reviews from GitHub, oldest first
 */
export function reviewsText(reviews, bot) {
  const known = reviews.filter((r) => r.body && isTrusted(r, bot)).map((review) => ({ review, by: verdictOf(review, bot) }));
  const newest = new Map(known.filter((k) => k.by).map((k) => [k.by.role, k.review]));
  const isOld = ({ review, by }) => by && newest.get(by.role) !== review;
  const parts = known.filter((k) => !isOld(k))
    .map(({ review: r }) => `## Review by ${r.user?.login} (${r.state}) of commit ${r.commit_id}\n\n${r.body}`);
  const old = known.filter(isOld);
  if (old.length) {
    parts.push('## Older reviews\n\nReplaced by the newer review of the same role above; open one only when you need its text.',
      old.map(({ review: r, by }) => `- ${by.role}: ${by.verdict}, commit ${r.commit_id.slice(0, 7)}, ${r.html_url}`).join('\n'));
  }
  return parts.join('\n\n');
}

/** The sections of a Markdown text by their `## ` title. Lines inside a code block are no titles. */
function sectionsOf(body) {
  const sections = new Map();
  let lines = null;
  let fence = null;
  for (const line of body.replaceAll('\r\n', '\n').split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
    const title = fence ? null : /^#{1,2} (.*)/.exec(line)?.[1].trim();
    if (title) sections.set(title, lines = []);
    else lines?.push(line);
  }
  return new Map([...sections].map(([title, text]) => [title, text.join('\n').trim()]));
}

/** The aim of an epic: its four sections and a link to the rest. Without one of them the whole text stays. */
export function epicText(epic) {
  const body = epic.body ?? '';
  const sections = sectionsOf(body);
  if (!EPIC_SECTIONS.every((title) => sections.get(title))) return `The epic: ${epic.html_url}\n\n${body}`;
  return [`Only its aim; what is finished, risks and links are in the epic: ${epic.html_url}`,
    ...EPIC_SECTIONS.map((title) => `## ${title}\n\n${sections.get(title)}`)].join('\n\n');
}

/**
 * The text of `.agent/context.md`. Texts of accounts that are not trusted are left out here, whatever the caller passes.
 * @param {object} run objects as GitHub's API returns them, lists oldest first
 * @param {string} run.bot login of the agents' bot
 * @param {object} [run.ticket] with run.comments, run.epic (its parent issue) and run.parts (the tickets of the epic)
 * @param {object} [run.pull] with run.reviews
 */
export function contextText({ bot, ticket, comments = [], epic, parts = [], pull, reviews = [] }) {
  const text = [];
  if (ticket) {
    text.push(`# Ticket #${ticket.number}: ${ticket.title}`, ticket.body ?? '');
    for (const c of comments.filter((x) => isTrusted(x, bot) && !isProgress(x))) text.push(`## Comment by ${c.user?.login}`, c.body ?? '');
    if (progressOf(comments, bot)) text.push('The progress notes of the earlier runs are in `.agent/progress.md`.');
    if (epic && isTrusted(epic, bot)) {
      text.push(`# The bigger picture: #${epic.number} ${epic.title}`, epicText(epic),
        '## Its tickets\n\nBuild only your own, and fit it to the others:', parts.map((i) => `- #${i.number} (${i.state}) ${i.title}`).join('\n'));
    }
  }
  if (pull) text.push(`# PR #${pull.number}: ${pull.title}`, pull.body ?? '', reviewsText(reviews, bot));
  return text.filter(Boolean).join('\n\n');
}

if (process.argv[1]?.endsWith('orchestrator/context.mjs')) {
  const { all } = await import('./gh.mjs');
  const reviews = await all(`/{repo}/pulls/${Number(process.argv[2])}/reviews`);
  const text = reviewsText(reviews, process.env.AGENT_BOT || 'timetable-builder[bot]');
  console.log(text);
  console.error(`${reviews.length} reviews, ${reviews.reduce((sum, r) => sum + (r.body ?? '').length, 0)} characters on GitHub, ${text.length} in context.md`);
}
