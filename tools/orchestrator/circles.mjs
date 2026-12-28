// Tickets that wait for each other, and PRs that are rejected again for the same reason: both go to the ticket writer,
// because no builder or reviewer can get out of them (docs/agents/README.md, "Tickets that wait for each other").
// Pure functions, tested in circles.test.mjs; run.mjs reads the reviews and hands the findings over.
import { issueOfBranch, LABEL } from './decide.mjs';
import { BLOCKED_MARK, DECISION_START } from './run-result.mjs';
import { normalize } from './criteria.mjs';

/** The mark of a hand-over; its key says what was handed over, so the same finding is handed over once. */
const HANDED_MARK = new RegExp(`^${BLOCKED_MARK}\\r?\\n<!-- handed-over: (\\S+) -->`);
/**
 * Two reasons of a rejection are the same when they share at least this part of their words (likeness). On PR 279 the
 * same reason scored 0.35 to 0.50 in seven of ten pairs; the new reason "the timing holds, the table lacks a row" after
 * "a shard takes 5m13s" scored 0.32.
 */
export const SAME_REASON = 0.35;

const VERDICT = /^\*\*([\w-]+): (approved|changes requested)\*\*/;

/**
 * A review of an agent as run.mjs reads it from GitHub (finish.mjs writes them), or null for another review.
 * @param {{ id: number, body: string, commit_id: string, submitted_at: string, html_url?: string }} review
 */
export function reviewOf(review, pr) {
  const match = VERDICT.exec(review.body ?? '');
  if (!match) return null;
  return {
    id: review.id, pr, reviewer: match[1], rejected: match[2] === 'changes requested', sha: review.commit_id, at: review.submitted_at, url: review.html_url ?? null,
    body: review.body, criteria: rejectedCriteria(review.body),
  };
}

/** The rejected criteria of a review with what the reviewer wrote about each, from its table (criteria.mjs, verdictTable). */
export function rejectedCriteria(body) {
  const rows = (body ?? '').split(/\r?\n/).filter((line) => line.startsWith('| ') && !line.startsWith('| ---'));
  return rows.map((line) => line.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\([\\|])/g, '$1')))
    .filter((cells) => cells.length === 3 && cells[1] === 'rejected')
    .map(([criterion, , how]) => ({ criterion, how }));
}

/**
 * Words that carry the meaning of a reason. Numbers, run ids, times, commands in backticks and the words of how it was
 * checked change with every run, so they do not count: measured on the eleven rejections of PR 279 (#196), where the
 * same reason ("the median is above 5 min") shared only 10 to 46 % of all its words and numbers from one review to the next.
 */
const STOP = new Set(('the and for with was were are has have had this that from into its but not than then there their they them '
  + 'which what when where while who will would can could should also only each every both all any more most less some such very '
  + 'just still now new newest latest one two three after before above below over under about again does did done gives give '
  + 'shows show says say see seen ran run runs view list json jobs branch workflow command commands checked check read took take '
  + 'takes per head').split(' '));
const words = (text) => new Set((String(text ?? '').toLowerCase().replace(/`[^`]*`/g, ' ').match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)));

/** How much two reasons share: the words in both against the words in either (0 to 1). */
export function likeness(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.size && !y.size) return 1;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both);
}

/** In a review without a table of criteria only these words before the number make a ticket the reason. */
const WAITS_FOR = /\b(?:needs|depends on|waits for|blocked by) #(\d+)\b/gi;

/**
 * The open tickets a rejection names as its reason, other than the ticket of its own PR: those in what the reviewer
 * wrote about the rejected criteria. Reviews mention other tickets in passing too, for example in a confirmed row.
 */
function namedTickets(rejection, own, open) {
  const hasTable = /^\| --- \| --- \| --- \|$/m.test(rejection.body);
  const found = hasTable ? rejection.criteria.flatMap((c) => [...c.how.matchAll(/#(\d+)\b/g)]) : [...rejection.body.matchAll(WAITS_FOR)];
  return [...new Set(found.map((m) => Number(m[1])))].filter((n) => n !== own && open.has(n));
}

/**
 * The open tickets that can be handed over. Everybody can open an issue in a public repository, and a hand-over sets a
 * label that starts an agent, so an issue of an untrusted author is never part of it.
 */
const ticketsOf = (state) => new Set(state.issues.filter((i) => i.trusted && !i.labels.includes('epic')).map((i) => i.number));

/**
 * The rejections that still hold: per PR and reviewer the newest review, when it is a rejection and the PR is still
 * rejected by that reviewer on its newest commit. A new commit or a newer approval means the PR moves on.
 */
export function standingRejections(prs, reviewsByPr) {
  const standing = [];
  for (const pr of prs) {
    const newest = new Map();
    for (const r of reviewsByPr.get(pr.number) ?? []) if (r) newest.set(r.reviewer, r); // oldest first, so the newest stays
    for (const [reviewer, r] of newest) if (r.rejected && pr.reviews?.[reviewer] === 'failure') standing.push(r);
  }
  return standing;
}

/**
 * Who waits for whom, from the reasons of the decision (decide.mjs, decideWithReasons) and the rejections that still hold.
 * @param {{ issue: number, reasons: object[] }[]} reasons
 * @param {{ prs: object[], issues: object[] }} state as decide.mjs reads it
 * @param {Map<number, object[]>} reviewsByPr the agent reviews of each PR (reviewOf), oldest first
 * @returns {{ from: number, to: number, kind: string, why: string }[]}
 */
export function waitGraph(reasons, state, reviewsByPr = new Map()) {
  const open = ticketsOf(state);
  const ticketOfPr = new Map(state.prs.map((p) => [p.number, issueOfBranch(p.branch)]));
  const edges = [];
  const add = (from, to, kind, why) => {
    if (from !== to && open.has(from) && open.has(to) && !edges.some((e) => e.from === from && e.to === to && e.kind === kind)) {
      edges.push({ from, to, kind, why });
    }
  };
  for (const { issue, reasons: list } of reasons) {
    for (const r of list) {
      if (r.kind === 'waits-for') for (const to of r.issues) add(issue, to, 'depends-on', `#${issue} says "Depends on: #${to}"`);
      if (r.kind === 'same-file' && r.pr) add(issue, ticketOfPr.get(r.pr), 'same-file', `#${issue} changes \`${r.file}\`, which PR #${r.pr} of #${ticketOfPr.get(r.pr)} changes`);
      if (r.kind === 'same-file' && r.issue) add(issue, r.issue, 'same-file', `#${issue} changes \`${r.file}\`, which #${r.issue} changes`);
    }
  }
  for (const r of standingRejections(state.prs, reviewsByPr)) {
    const own = ticketOfPr.get(r.pr);
    for (const to of namedTickets(r, own, open)) {
      add(own, to, 'rejection', `the ${r.reviewer} rejected PR #${r.pr} of #${own} naming #${to}${r.url ? ` (${r.url})` : ''}`);
    }
  }
  return edges;
}

/** The circles of the graph: each group of two or more tickets in which every one waits, through the others, for itself. */
export function circlesOf(edges) {
  // Tarjan's strongly connected components
  const next = new Map();
  for (const e of edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
  const index = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const groups = [];
  let counter = 0;
  const visit = (v) => {
    index.set(v, counter);
    low.set(v, counter++);
    stack.push(v);
    onStack.add(v);
    for (const w of next.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      const group = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        group.push(w);
      } while (w !== v);
      if (group.length > 1) groups.push(group.sort((a, b) => a - b));
    }
  };
  for (const v of [...new Set(edges.flatMap((e) => [e.from, e.to]))].sort((a, b) => a - b)) if (!index.has(v)) visit(v);
  return groups.sort((a, b) => a[0] - b[0]).map((tickets) => {
    const inside = edges.filter((e) => tickets.includes(e.from) && tickets.includes(e.to))
      .sort((a, b) => a.from - b.from || a.to - b.to || a.kind.localeCompare(b.kind));
    return { tickets, edges: inside, key: `circle-${inside.map((e) => `${e.from}>${e.to}:${e.kind}`).join(',')}` };
  });
}

/**
 * Rejections that repeat themselves: the newest rejection of a reviewer rejects a criterion that its rejection before
 * rejected too, on an earlier commit, for the same reason. A criterion rejected for a new reason is progress.
 * @param {{ prs: object[], issues: object[] }} state as decide.mjs reads it
 * @param {Map<number, object[]>} reviewsByPr the agent reviews of each PR (reviewOf), oldest first
 */
export function repetitionsOf(state, reviewsByPr) {
  const found = [];
  const open = ticketsOf(state);
  for (const pr of state.prs.filter((p) => open.has(issueOfBranch(p.branch)))) {
    const reviews = reviewsByPr.get(pr.number) ?? [];
    for (const newest of standingRejections([pr], reviewsByPr)) {
      const earlier = reviews.filter((r) => r?.rejected && r.reviewer === newest.reviewer && r.id !== newest.id && r.sha !== newest.sha
        && Date.parse(r.at) < Date.parse(newest.at)).at(-1);
      if (!earlier) continue;
      for (const c of newest.criteria) {
        const before = earlier.criteria.find((b) => normalize(b.criterion) === normalize(c.criterion));
        if (!before || likeness(before.how, c.how) < SAME_REASON) continue;
        found.push({
          pr: pr.number, issue: issueOfBranch(pr.branch), criterion: c.criterion, rejections: [earlier, newest].map((r) => ({ ...r, how: r === newest ? c.how : before.how })),
          key: `repeat-${pr.number}-${newest.id}-${Buffer.from(normalize(c.criterion)).toString('base64url').slice(0, 40)}`,
        });
      }
    }
  }
  return found;
}

/**
 * The keys already handed over, from the comments of a ticket. Everybody can comment on a public ticket and the keys can
 * be guessed, so only the hand-overs of the bot itself count, and only the mark at their start, not one in a quoted text.
 */
export const handedKeys = (comments, bot) => new Set(comments.filter((c) => c.user?.login === bot)
  .map((c) => HANDED_MARK.exec(c.body ?? '')?.[1]).filter(Boolean));

/** When a ticket last went to the ticket writer or came back from it, from the bot's own comments; 0 when never. */
export const decidedAt = (comments, bot) => Math.max(0, ...comments
  .filter((c) => c.user?.login === bot && [BLOCKED_MARK, DECISION_START].some((start) => c.body?.startsWith(start)))
  .map((c) => Date.parse(c.created_at)));

/**
 * The reviews written after the ticket of their PR last went to the ticket writer. An older one judged the ticket as it
 * was before the decision, so it says nothing about the corrected ticket.
 * @param {(issue: number) => number} decided when each ticket was last decided on (decidedAt)
 */
export const sinceDecision = (prs, reviewsByPr, decided) => new Map(prs.filter((p) => reviewsByPr.has(p.number))
  .map((p) => [p.number, reviewsByPr.get(p.number).filter((r) => Date.parse(r.at) > decided(issueOfBranch(p.branch)))]));

/** The state after these tickets were handed over, so that the same run decides with it and starts no builder on them. */
export const withBlocked = (state, tickets) => ({
  ...state,
  issues: state.issues.map((i) => (tickets.includes(i.number)
    ? { ...i, labels: [...i.labels.filter((l) => l !== LABEL.working && l !== LABEL.waiting), LABEL.blocked] } : i)),
});

/** The ticket of a circle that gets the hand-over: one whose PR is rejected for another ticket, else the oldest. */
export function ticketOfCircle(circle) {
  return circle.edges.find((e) => e.kind === 'rejection')?.from ?? circle.tickets[0];
}

/** The comment that hands a circle to the ticket writer, with the whole circle as proof (run-result.mjs, blockedOf). */
export function circleComment(circle) {
  const list = circle.tickets.map((n) => `#${n}`).join(', ');
  return [
    `${BLOCKED_MARK}\n<!-- handed-over: ${circle.key} -->\n**Blocked: the tickets ${list} wait for each other.** The ticket writer decides; until then no builder or reviewer starts on this ticket.`,
    `## Criterion\nThe criteria of ${list} that need another ticket of this circle.`,
    `## Reason\nNone of these tickets can finish before another one of them does, so each waits for ever.`,
    `## Proof\n${circle.edges.map((e) => `- #${e.from} waits for #${e.to}: ${e.why}`).join('\n')}`,
    `## Proposal\nMake one ticket answer only for what its own change can reach, move the rest into the ticket it waits for, or let one depend on the other.`,
  ].join('\n\n');
}

/** The comment that hands a repeated rejection to the ticket writer, with the rejections. */
export function repetitionComment(found) {
  const quote = (r) => `- ${r.reviewer} on ${r.sha.slice(0, 7)} (${r.at})${r.url ? `, ${r.url}` : ''}: ${r.how || '(no reason given)'}`;
  return [
    `${BLOCKED_MARK}\n<!-- handed-over: ${found.key} -->\n**Blocked: PR #${found.pr} was rejected again for the same criterion without progress on it.** The ticket writer decides; until then no builder or reviewer starts on this ticket.`,
    `## Criterion\n${found.criterion}`,
    `## Reason\nThe builder changed the PR, and the reviewer rejected the criterion again for the same reason.`,
    `## Proof\n${found.rejections.map(quote).join('\n')}`,
    `## Proposal\nCheck whether the criterion can be reached by this ticket's own change; correct it, split it, or make it depend on the ticket it needs.`,
  ].join('\n\n');
}

/**
 * What to hand to the ticket writer now: each circle and repetition once, and a circle again only when it changed.
 * @param {(issue: number) => Set<string>} handed the keys already handed over on a ticket
 * @returns {{ issue: number, key: string, comment: string }[]}
 */
export function handOvers({ circles, repetitions }, handed) {
  const result = [];
  for (const circle of circles) {
    const issue = ticketOfCircle(circle);
    if (!circle.tickets.some((n) => handed(n).has(circle.key))) result.push({ issue, key: circle.key, comment: circleComment(circle) });
  }
  for (const found of repetitions) {
    if (!handed(found.issue).has(found.key) && !result.some((r) => r.issue === found.issue)) {
      result.push({ issue: found.issue, key: found.key, comment: repetitionComment(found) });
    }
  }
  return result;
}
