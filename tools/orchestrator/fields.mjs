// Fills the fields of every ticket that GitHub shows beside its text: the type, the milestone and the pull request
// ("Development"). It only fills what is empty, never changes the text of a ticket and never opens a closed one, so a
// second run changes nothing. Which field is filled by whom, and when it may stay empty: docs/agents/README.md.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/fields.mjs [--dry-run]
import { appendFileSync } from 'node:fs';
import { api } from './gh.mjs';
import { EPIC, EPICS, epicTitleOf, partOf } from './epics.mjs';

/** The milestone of a ticket that fits under no milestone of its epic: the agents and their tools. */
export const DEFAULT_MILESTONE = 'M0 Foundation';
/** Marks the comment that names the pull request of a finished ticket, or why there is none. */
export const MARK = '<!-- fields:development -->';
const IDEA = ['idea', 'idea:proposed'];

/** The type of GitHub for a ticket, from its label `type:`; Task for decisions, updates and epics. */
export function typeOf(issue) {
  const has = (l) => issue.labels.includes(l);
  if (has(EPIC) || has('type:decision') || has('type:dependency') || has('retrospective')) return 'Task';
  if (has('type:bug') || has('security') || has('sonarqube')) return 'Bug';
  if (has('type:feature') || has('improvement') || IDEA.some(has)) return 'Feature';
  if (/^\[deps\]/i.test(issue.title)) return 'Task';
  return /^fix\b/i.test(issue.title) ? 'Bug' : 'Task';
}

/**
 * Creates a ticket with its type of GitHub, taken from its labels. When GitHub refuses the type, the ticket is created
 * without it, and the next upkeep tries again.
 */
export async function createIssue(body, call = api) {
  try {
    return await call('/{repo}/issues', { method: 'POST', body: { ...body, type: body.type ?? typeOf({ title: body.title, labels: body.labels ?? [] }) } });
  } catch (error) {
    if (!/: (403|422) /.test(error.message)) throw error;
    return call('/{repo}/issues', { method: 'POST', body });
  }
}

const majority = (titles) => {
  const counts = new Map();
  for (const t of titles.filter(Boolean)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
};

/**
 * The milestone a ticket gets: the one of its epic (on GitHub, else by the rules of epics.mjs), else the one most of the
 * epic's tickets have, else DEFAULT_MILESTONE. A later part of an epic follows the rule of the first. Only milestones that exist count; null when none does.
 */
export function milestoneOf(issue, { byNumber, children, milestones }) {
  const epic = issue.labels.includes(EPIC) ? issue : byNumber.get(issue.parent);
  const rule = (title) => EPICS.find((e) => e.title === partOf(title ?? '').title)?.milestone;
  const own = epic ? (children.get(epic.number) ?? []).map((n) => byNumber.get(n)?.milestone) : [];
  const options = [epic && epic !== issue ? epic.milestone : null, rule(epic?.title ?? epicTitleOf(issue)), majority(own), DEFAULT_MILESTONE];
  return options.find((m) => m && milestones.has(m)) ?? null;
}

/** The pull request that built a finished ticket: by its branch `feature/<n>-…`, by its title `(#n)`, or for an update the one it analysed. */
export function pullRequestOf(issue) {
  const merged = issue.refs.filter((r) => r.pr && r.merged);
  const byBranch = merged.find((r) => new RegExp(`(^|/)${issue.number}-`).test(r.branch ?? ''));
  const byTitle = merged.find((r) => new RegExp(`#${issue.number}\\b`).test(r.title ?? ''));
  const update = issue.labels.includes('type:dependency') ? (merged[0] ?? issue.refs.find((r) => r.pr)) : undefined;
  return (byBranch ?? byTitle ?? update)?.number ?? null;
}

/** Words with which the ticket writer names the tickets an idea became, e.g. "Turned into one ticket: #89". */
const HANDOFF = /\b(turned into|turns into|became|becomes|split into|handed (on|over) to|covered by|already covered|moved to|continues in|continued in|duplicate of|superseded by|replaced by|new tickets?)\b/i;

/**
 * The tickets a closed idea became, from the comments of the ticket writer: the numbers right after a hand-over word
 * ("Turned into one ticket: #89", "a duplicate of #270, #282") or, when that sentence ends in a colon, the number at the
 * start of each item of the list below it. Text in brackets is left out. Tickets mentioned in passing ("left out while
 * #34 is open", "after #114 is merged") and tickets that only mention the idea are no hand-over.
 */
export function handedOnTo(issue) {
  const named = [];
  for (const comment of issue.comments) {
    let list = false; // a hand-over sentence that ends in a colon names its tickets in the list below it
    for (const line of comment.replace(/\([^)\n]*\)/g, '').split('\n')) {
      if (list && /^\s*([-*]|\d+\.)\s/.test(line)) {
        named.push(...run(line.replace(/^\s*([-*]|\d+\.)\s+(\*\*)?/, '')));
        continue;
      }
      if (list && !line.trim()) continue;
      list = false;
      for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
        const at = sentence.search(HANDOFF);
        if (at < 0) continue;
        named.push(...run(sentence.slice(at).replace(HANDOFF, '').replace(/^[^#.]{0,80}?(?=#\d)/, '')));
        list = /:\s*$/.test(sentence);
      }
    }
  }
  return [...new Set(named)].filter((n) => n !== issue.number);
}
/** The numbers of a run of tickets at the start of a text: "#282, #288 and #290 raise …" gives 282, 288, 290. */
const run = (text) => [...(text.match(/^(#\d+\b(\s*(,|and|&|\/)\s*(?=#))?)+/)?.[0] ?? '').matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

/** The comment that shows the pull request of a finished ticket, or the reason why there is none; null when nothing is missing. */
export function developmentOf(issue, epics = new Set()) {
  if (issue.state !== 'closed' || issue.labels.includes(EPIC) || issue.closedBy.length || issue.comments.some((c) => c.includes(MARK))) return null;
  const pr = pullRequestOf(issue);
  if (pr) return `${MARK}\nDevelopment: #${pr}${issue.labels.includes('type:dependency') ? ' (the update this ticket analysed)' : ''}.`;
  const became = handedOnTo(issue).filter((n) => !epics.has(n)).map((n) => `#${n}`).join(', ');
  const idea = !issue.labels.length || issue.labels.some((l) => [...IDEA, 'improvement'].includes(l));
  const why = issue.labels.includes('retrospective') || issue.milestone === 'History'
    ? 'the work was done before tickets were used; the commits are listed in the text.'
    : idea && became ? `this idea was closed and handed on to ${became}, where the work and its pull request are.`
      : idea && issue.refs.some((r) => !r.pr && r.number !== issue.number && !epics.has(r.number))
        ? `this idea was closed (${issue.stateReason ?? 'completed'}); its comments name no ticket it became.`
        : idea ? `this idea was closed (${issue.stateReason ?? 'completed'}) without becoming a ticket.`
        : issue.stateReason === 'not_planned' ? 'the ticket was closed as not planned.'
          : `no merged pull request names this ticket in its branch (feature/${issue.number}-…) or title.`;
  return `${MARK}\nNo pull request: ${why}`;
}

/**
 * @param {object} state issues ({ number, title, state, stateReason, labels, milestone, type, parent, closedBy, refs,
 *   comments }), milestones (Set of titles), canType (false when the app may not set the type)
 * @returns {{ type: object[], milestone: object[], comment: object[], kept: string[] }}
 */
export function plan({ issues, milestones, canType = true }) {
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  const children = new Map();
  for (const i of issues) if (i.parent) children.set(i.parent, [...(children.get(i.parent) ?? []), i.number]);
  const kept = [];
  const type = canType ? issues.filter((i) => !i.type).map((i) => ({ number: i.number, name: typeOf(i) })) : [];
  if (!canType && issues.some((i) => !i.type)) kept.push('type: the app may not set the type of a ticket');
  const milestone = [];
  for (const i of issues.filter((x) => !x.milestone)) {
    const title = milestoneOf(i, { byNumber, children, milestones });
    if (title) milestone.push({ number: i.number, title });
    else kept.push(`milestone of #${i.number}: no milestone exists`);
  }
  const epics = new Set(issues.filter((i) => i.labels.includes(EPIC)).map((i) => i.number));
  const comment = issues.map((i) => ({ number: i.number, body: developmentOf(i, epics) })).filter((c) => c.body);
  return { type, milestone, comment, kept };
}

/** How many tickets have their fields, after the planned changes. */
export function count({ issues }, planned = { type: [], milestone: [], comment: [] }) {
  const typed = new Set(planned.type.map((t) => t.number));
  const placed = new Set(planned.milestone.map((m) => m.number));
  const shown = new Set(planned.comment.map((c) => c.number));
  const finished = issues.filter((i) => i.state === 'closed' && !i.labels.includes(EPIC));
  return {
    tickets: issues.length,
    type: issues.filter((i) => i.type || typed.has(i.number)).length,
    milestone: issues.filter((i) => i.milestone || placed.has(i.number)).length,
    finished: finished.length,
    development: finished.filter((i) => i.closedBy.length || i.comments.some((c) => c.includes(MARK)) || shown.has(i.number)).length,
  };
}

export const countLine = (c) => `${c.tickets} tickets: ${c.type} with a type, ${c.milestone} with a milestone; `
  + `${c.finished} finished, ${c.development} of them show their pull request or why there is none`;

/**
 * Carries out a plan, one change a second (GitHub allows about 80 changes a minute). When GitHub refuses the first type (no right to set it), the other types are left out and the
 * reason is kept; milestones and comments go on.
 */
export async function apply(planned, { call, numbers, pause = () => new Promise((r) => setTimeout(r, 1000)) }) {
  const done = { type: [], milestone: [], comment: [], kept: [...planned.kept] };
  for (const t of planned.type) {
    try {
      await call(`/{repo}/issues/${t.number}`, { method: 'PATCH', body: { type: t.name } });
      done.type.push(t);
    } catch (error) {
      if (!/: (403|404|422) /.test(error.message)) throw error;
      done.kept.push(`type: GitHub refused it for #${t.number} (${error.message.split(':').slice(1, 2).join('').trim()}); the app may not set the type`);
      done.refused = { number: t.number, ...answerOf(error) };
      break;
    }
    await pause();
  }
  for (const m of planned.milestone) {
    await call(`/{repo}/issues/${m.number}`, { method: 'PATCH', body: { milestone: numbers.get(m.title) } });
    done.milestone.push(m);
    await pause();
  }
  for (const c of planned.comment) {
    await call(`/{repo}/issues/${c.number}/comments`, { method: 'POST', body: { body: c.body } });
    done.comment.push(c);
    await pause();
  }
  return done;
}

/** The HTTP status and message of an error thrown by `api()`, e.g. `PATCH /x: 403 {"message":"Resource not accessible"}`. */
export function answerOf(error) {
  const [, status, text = ''] = error.message.match(/: (\d{3}) ?([\s\S]*)$/) ?? [];
  let message = text.trim();
  try { message = JSON.parse(message).message ?? message; } catch { /* not JSON: the text as it is */ }
  return { status: Number(status), message };
}

/** Marks the ticket that asks the owner to grant the upkeep app the right to set the type of tickets. */
export const TYPE_RIGHT = '<!-- fields:type-right -->';
export const TYPE_RIGHT_TITLE = 'Grant the upkeep app the right to set the type of tickets';

/**
 * What happens to the owner ticket about the right to set the type: `create` or `update` it when GitHub refused a type,
 * `close` it once a type was set, else `none`.
 * @param {{ refused: object|null|undefined, setCount: number, openTicket: object|null|undefined }} state
 */
export function typeRight({ refused, setCount, openTicket }) {
  if (refused) return openTicket ? 'update' : 'create';
  return setCount > 0 && openTicket ? 'close' : 'none';
}

const runLink = (env) => (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
  ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null);

/** What GitHub answered, when and in which run; the text of the owner ticket and of the comments on it. */
export function refusalText(refused, { date, env }) {
  const link = runLink(env);
  return `GitHub refused to set the type of #${refused.number}: HTTP ${refused.status} ${refused.message}.\n\n`
    + `- Date of the run: ${date}\n- Run: ${link ?? 'not in GitHub Actions'}`;
}

/** The text of the owner ticket: the marker, the answer of GitHub and what to do. */
export function typeRightBody(refused, { date, env }) {
  return `${TYPE_RIGHT}\n## Goal\nThe ticket upkeep (\`tools/orchestrator/fields.mjs\`) may set the type (Bug, Feature, Task) of every ticket.\n\n`
    + `## What happened\n${refusalText(refused, { date, env })}\n\n`
    + '## What to do\n1. Open the installation settings of the GitHub App of the upkeep (Settings → GitHub Apps → Configure).\n'
    + '2. Under Repository permissions, set Issues: Read and write, and accept the change.\n'
    + '3. Start the upkeep again (Actions → Ticket upkeep → Run workflow).\n\n'
    + 'The upkeep closes this ticket by itself once it has set a type.';
}

/**
 * Creates, updates or closes the owner ticket about the right to set the type, after `apply()`. Reads the open tickets
 * labelled `needs-owner` only when something may change; in a dry run it only says what it would do.
 * @returns {Promise<string|null>} the line for the step summary, or null when nothing happens
 */
export async function reportTypeRight(done, { call, dryRun = false, env = process.env, now = new Date() }) {
  const refused = done.refused ?? null;
  const setCount = done.type.length;
  if (!refused && !setCount) return null;
  const open = await call('/{repo}/issues?state=open&labels=needs-owner&per_page=100');
  const openTicket = (open ?? []).find((i) => !i.pull_request && (i.body ?? '').includes(TYPE_RIGHT)) ?? null;
  const action = typeRight({ refused, setCount, openTicket });
  if (action === 'none') return null;
  if (dryRun) return `Owner ticket: would ${action}`;
  const date = now.toISOString().slice(0, 10);
  if (action === 'create') {
    // Without a type: GitHub has just refused one, so createIssue() would only try in vain; the next upkeep fills it.
    const created = await call('/{repo}/issues', { method: 'POST', body: {
      title: TYPE_RIGHT_TITLE, labels: ['needs-owner', 'P1'], assignees: [env.GITHUB_REPOSITORY.split('/')[0]], body: typeRightBody(refused, { date, env }),
    } });
    return `Owner ticket: #${created.number} created`;
  }
  if (action === 'update') {
    await call(`/{repo}/issues/${openTicket.number}/comments`, { method: 'POST', body: { body: `Refused again.\n\n${refusalText(refused, { date, env })}` } });
    return `Owner ticket: #${openTicket.number} updated`;
  }
  const link = runLink(env);
  await call(`/{repo}/issues/${openTicket.number}/comments`, { method: 'POST', body: {
    body: `The upkeep set the type of #${done.type[0].number} on ${date}${link ? ` (${link})` : ''}, so it has the right now. Closing.` } });
  await call(`/{repo}/issues/${openTicket.number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
  return `Owner ticket: #${openTicket.number} closed`;
}

/** One run of the upkeep on a read state: plans, carries out (unless a dry run), reports the owner ticket; the summary lines. */
export async function fill({ issues, numbers }, { call, dryRun = false, env = process.env, now = new Date(), pause, log = () => {} }) {
  const planned = plan({ issues, milestones: new Set(numbers.keys()) });
  const before = countLine(count({ issues }));
  for (const t of planned.type) log(`#${t.number} type ${t.name}`);
  for (const m of planned.milestone) log(`#${m.number} milestone ${m.title}`);
  for (const c of planned.comment) log(`#${c.number} ${c.body.split('\n')[1]}`);
  const done = dryRun ? planned : await apply(planned, { call, numbers, ...(pause ? { pause } : {}) });
  const owner = await reportTypeRight(done, { call, dryRun, env, now });
  return [`Before: ${before}`, `${dryRun ? 'Planned' : 'After'}: ${countLine(count({ issues }, done))}`, ...done.kept.map((k) => `Left empty: ${k}`),
    ...(owner ? [owner] : [])];
}

const QUERY = `query($owner: String!, $name: String!, $after: String) { repository(owner: $owner, name: $name) {
  issues(first: 40, after: $after) { pageInfo { hasNextPage endCursor } nodes {
    number title state stateReason issueType { name } milestone { title } parent { number }
    labels(first: 30) { nodes { name } }
    closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { number } }
    timelineItems(first: 60, itemTypes: [CROSS_REFERENCED_EVENT]) { nodes { ... on CrossReferencedEvent { isCrossRepository source {
      __typename ... on PullRequest { number merged headRefName title } ... on Issue { number } } } } }
    comments(last: 50) { nodes { body } } } } } }`;

export function issueOf(node) {
  return {
    number: node.number, title: node.title, state: node.state.toLowerCase(), stateReason: node.stateReason?.toLowerCase() ?? null,
    labels: node.labels.nodes.map((l) => l.name), milestone: node.milestone?.title ?? null, type: node.issueType?.name ?? null,
    parent: node.parent?.number ?? null, closedBy: node.closedByPullRequestsReferences.nodes.map((p) => p.number),
    refs: node.timelineItems.nodes.filter((n) => !n.isCrossRepository).map((n) => n.source).filter((s) => s?.number).map((s) => ({
      number: s.number, pr: s.__typename === 'PullRequest', merged: Boolean(s.merged), branch: s.headRefName, title: s.title,
    })),
    comments: node.comments.nodes.map((c) => c.body ?? ''),
  };
}

async function readState() {
  const [owner, name] = process.env.GITHUB_REPOSITORY.split('/');
  const issues = [];
  for (let after = null; ;) {
    const { data, errors } = await api('/graphql', { method: 'POST', body: { query: QUERY, variables: { owner, name, after } } });
    if (errors?.length) throw new Error(errors.map((e) => e.message).join('; '));
    issues.push(...data.repository.issues.nodes.map(issueOf));
    if (!data.repository.issues.pageInfo.hasNextPage) break;
    after = data.repository.issues.pageInfo.endCursor;
  }
  const list = [];
  for (let page = 1; ; page++) {
    const chunk = await api(`/{repo}/milestones?state=all&per_page=100&page=${page}`);
    list.push(...chunk);
    if (chunk.length < 100) break;
  }
  return { issues, numbers: new Map(list.map((m) => [m.title, m.number])) };
}

if (process.argv[1]?.endsWith('fields.mjs')) {
  const lines = await fill(await readState(), { call: api, dryRun: process.argv.includes('--dry-run'), log: console.log });
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Fields of the tickets\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
}
