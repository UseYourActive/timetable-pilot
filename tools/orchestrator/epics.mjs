// Keeps every ticket under an epic (a parent issue of GitHub): the bigger thing it is a part of. The ticket writer
// links its tickets itself; this links the others by label or milestone and closes epics whose tickets are all done.
// GitHub allows 100 sub-issues for one issue, so an epic that is nearly full is continued by its next part.
// A ticket that an agent wrote without labels would never start; it goes to the ticket writer as an idea.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/epics.mjs [--dry-run]
//        node tools/orchestrator/epics.mjs --check <file>          tells what is missing in the text of an epic
//        node tools/orchestrator/epics.mjs --todo                  epics whose text does not fit their tickets any more
//        node tools/orchestrator/epics.mjs --save <number> <file>  checks a new text and stores it on the epic
import { readFileSync } from 'node:fs';
import { isTrusted } from './context.mjs';
import { all, api } from './gh.mjs';
import { answerOf, createIssue } from './fields.mjs';
import { LIMIT_PATH, phaseOf } from './limit.mjs';
import { readFile } from './run-store.mjs';

export const EPIC = 'epic';
/** In the text of an epic that never ends, such as security. */
export const STANDING = '<!-- standing -->';
const DAY = 86_400_000;

/** GitHub refuses more sub-issues of one issue than this, finished ones included. */
export const LIMIT = 100;
/** With so many sub-issues the next part is created, so that the ticket writer finds it before the epic is full. */
export const NEXT_PART_AT = 95;
/** The last part an epic can have. A title with a larger number is no part, and none is created. */
export const LAST_PART = 999;

/** Tickets that fit nowhere; they get ten minutes, in which the ticket writer can link them itself. */
export const REST = 'Epic: small improvements';
const LINK_AFTER = 10 * 60_000;

/** The sections every epic has, as in docs/templates/epic.md and the form .github/ISSUE_TEMPLATE/epic.yml. */
export const SECTIONS = ['The whole picture', 'Goal', 'Who benefits', 'What it contains', 'Already there', 'Not part of it', 'Done when',
  'Depends on and affects', 'Risks and open questions', 'Where to read more'];
const PICTURE_WORDS = 50;

/** The first epics; their texts are in epics/<file>.md. `tickets` are earlier ones; labels, milestones and titles say where new ones belong. */
export const EPICS = [
  { title: 'Epic: code quality and security', standing: true, tickets: [73], labels: ['security', 'sonarqube'], file: 'quality-security' },
  { title: 'Epic: dependency updates', standing: true, labels: ['type:dependency'], text: /^\[deps\]/, file: 'dependencies' },
  { title: 'Epic: agents and their tools', standing: true, milestone: 'M0 Foundation', text: /^Fix the (workflow|agent runs|analysis)/, file: 'agents' },
  { title: 'Epic: timetables that are measurably good and fast', tickets: [21, 50, 52, 82, 86, 87, 89, 90], file: 'measured-quality' },
  { title: 'Epic: architecture of the annotation', milestone: 'M1 Annotation architecture', file: 'architecture' },
  { title: 'Epic: login, roles and published timetables (F2, F14)', milestone: 'M2 Access and publishing', file: 'login-publishing' },
  { title: 'Epic: change a timetable by hand', tickets: [178], milestone: 'M3 Editing', file: 'manual-editing' },
  { title: 'Epic: exam schedules', milestone: 'M4 Exams', file: 'exams' },
  { title: 'Epic: my timetable (search and calendars)', tickets: [179], milestone: 'M5 Search and calendars', file: 'my-timetable' },
  { title: 'Epic: part-time studies, holidays and preferences', milestone: 'M6 Part-time and preferences', file: 'part-time-preferences' },
  { title: 'Epic: diploma thesis', milestone: 'Thesis document', file: 'thesis' },
  { title: 'Epic: the application online', milestone: 'Online', file: 'online' },
  { title: 'Epic: the first version (before tickets)', milestone: 'History', file: 'history' },
  { title: REST, standing: true, file: 'small-improvements' },
];

export const isEpic = (issue) => issue.labels.includes(EPIC);

/** The title without its ending `, part 2`, and the number of the part; a title without the ending is part 1. */
export function partOf(title) {
  const [, first, part] = /^(.+), part ([2-9]|[1-9]\d{1,2})$/.exec(title) ?? [];
  return first ? { title: first, part: Number(part) } : { title, part: 1 };
}

/** The title of the epic a ticket belongs to by the rules above, or null. */
export function epicTitleOf(issue) {
  const rule = EPICS.find((e) => e.tickets?.includes(issue.number))
    ?? EPICS.find((e) => e.labels?.some((l) => issue.labels.includes(l)) || e.text?.test(issue.title))
    ?? EPICS.find((e) => e.milestone && e.milestone === issue.milestone);
  return rule?.title ?? null;
}

/** The first text of an epic; that of a later part (`continues`: the number of the part before it) says what it continues. */
export function epicBody(epic, repo = process.env.GITHUB_REPOSITORY) {
  const first = readFileSync(new URL(`./epics/${epic.file}.md`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim();
  const text = epic.continues
    ? first.replace(`## ${SECTIONS[0]}\n`, `$&This epic continues #${epic.continues}, because GitHub allows only ${LIMIT} sub-issues for one issue. Earlier tickets stay there.\n\n`)
    : first;
  return `${text.replaceAll('{main}', `https://github.com/${repo}/blob/main`)}\n\n---\nThe tickets are listed below as sub-issues. Agents work on them, not on the epic.${
    epic.standing ? `\n\n${STANDING}` : ' It closes by itself a day after its last ticket.'}`;
}

const FOOTER = /\n*---\nThe tickets are listed below as sub-issues\.[\s\S]*$/;
const SEEN = /<!-- seen: (.*?) -->/;
/** The tickets and their states, as the text of an epic knew them. */
const stateOf = (tickets) => tickets.map((t) => `#${t.number}${t.state === 'closed' ? 'x' : ''}`).sort().join(' ');

/** The text as it is stored: with the end that all epics share, and the tickets it was written for. */
export function stored(text, tickets, standing) {
  return `${text.replaceAll('\r\n', '\n').replace(FOOTER, '').replace(STANDING, '').replace(SEEN, '').trim()}\n\n---\nThe tickets are listed below as sub-issues. Agents work on them, not on the epic.${
    standing ? `\n\n${STANDING}` : ' It closes by itself a day after its last ticket.'}\n<!-- seen: ${stateOf(tickets)} -->`;
}

/** Why the text of an epic does not give the full context any more; empty when it does. */
export function outdated(body, tickets) {
  const seen = new Set((SEEN.exec(body ?? '')?.[1] ?? '').split(' ').filter(Boolean));
  const news = stateOf(tickets).split(' ').filter((t) => t && !seen.has(t));
  const now = new Set(tickets.map((t) => t.number));
  const gone = [...seen].filter((t) => !now.has(Number(t.replace(/\D/g, ''))));
  return [
    ...gaps(body),
    ...(news.length ? [`new or changed tickets (x: finished): ${news.join(' ')}`] : []),
    ...(gone.length ? [`tickets that left: ${gone.join(' ')}`] : []),
  ];
}

/** What is missing in the text of an epic, so that a reader gets the whole picture; empty when it is complete. */
export function gaps(body) {
  const found = new Map((body ?? '').split(/^#{2,3} /m).slice(1).map((part) => {
    const [title, ...text] = part.split('\n');
    return [title.trim(), text.join('\n').trim()];
  }));
  const words = (found.get(SECTIONS[0]) ?? '').split(/\s+/).length;
  return [
    ...SECTIONS.filter((s) => !found.get(s)).map((s) => `section missing or empty: ${s}`),
    ...(found.get(SECTIONS[0]) && words < PICTURE_WORDS ? [`${SECTIONS[0]}: ${words} words, at least ${PICTURE_WORDS}`] : []),
  ];
}

/**
 * @param {object} state now, issues ({ number, id, title, state, labels, milestone, body, closedAt, trusted }), children (Map of
 *   epic number to the numbers of its tickets). Anybody can open an issue with the label and the title of an epic, so
 *   only a `trusted` one, by the bot or a maintainer, gets tickets, counts as a part or is continued.
 * @returns {{ create: object[], link: object[], close: number[], orphans: number[], unlabelled: number[], full: number[] }}
 *   `create`: epics and next parts that are missing; tickets that wait for one of them are in no list until it exists.
 *   `full`: nearly full epics without a rule here, which only the ticket writer can continue
 */
export function plan({ now, issues, children }) {
  const epics = issues.filter(isEpic);
  const parts = new Map(); // title of the first part -> part number -> epic
  for (const e of epics.filter((x) => x.trusted)) {
    const { title, part } = partOf(e.title);
    parts.set(title, (parts.get(title) ?? new Map()).set(part, e));
  }
  const partsOf = (title) => [...(parts.get(title) ?? [])].sort(([a], [b]) => a - b).map(([, e]) => e);
  const canGrow = (title) => partOf(partsOf(title).at(-1).title).part < LAST_PART;
  const count = new Map(epics.map((e) => [e.number, (children.get(e.number) ?? []).length]));
  const parented = new Set([...children.values()].flat());
  const link = [];
  const orphans = [];
  const waiting = new Set(); // titles of epics without a free place for a ticket
  for (const issue of issues) {
    if (isEpic(issue) || parented.has(issue.number)) continue;
    // An open idea gets its epic from the ticket writer; everything else has one, also when it is finished
    if (issue.state === 'open' && issue.labels.some((l) => ['idea', 'idea:proposed'].includes(l))) continue;
    const old = now - (issue.createdAt ?? 0) > LINK_AFTER;
    const title = [epicTitleOf(issue), ...(old ? [REST] : [])].find((t) => parts.has(t));
    const epic = partsOf(title).find((e) => count.get(e.number) < LIMIT);
    if (epic) {
      link.push({ epic: epic.number, issue: issue.number, id: issue.id, reopen: epic.state === 'closed' && issue.state === 'open' });
      count.set(epic.number, count.get(epic.number) + 1);
    } else if (title && canGrow(title)) waiting.add(title);
    else orphans.push(issue.number);
  }
  const create = EPICS.flatMap((rule) => {
    const own = partsOf(rule.title);
    if (!parts.get(rule.title)?.has(1)) return [rule];
    if (!canGrow(rule.title)) return [];
    const last = own.at(-1);
    // A finished epic gets a next part only when a ticket needs it
    if (!waiting.has(rule.title) && (last.state === 'closed' || count.get(last.number) < NEXT_PART_AT)) return [];
    return [{ ...rule, title: `${rule.title}, part ${partOf(last.title).part + 1}`, continues: last.number, standing: Boolean(own[0].body?.includes(STANDING)) }];
  });
  const unlabelled = issues.filter((i) => i.state === 'open' && i.byAgent && !i.labels.length && now - i.createdAt > DAY / 24).map((i) => i.number);
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  const linkedNow = new Set(link.map((l) => l.epic));
  const continued = (e) => partsOf(partOf(e.title).title).some((other) => partOf(other.title).part > partOf(e.title).part);
  const close = epics.filter((e) => {
    const own = (children.get(e.number) ?? []).map((n) => byNumber.get(n));
    const ends = !e.body?.includes(STANDING) || (own.length >= LIMIT && continued(e));
    return e.state === 'open' && ends && !linkedNow.has(e.number) && own.length > 0
      && own.every((i) => i?.state === 'closed' && now - i.closedAt > DAY);
  }).map((e) => e.number);
  const ruled = new Set(EPICS.map((e) => e.title));
  const full = epics.filter((e) => e.state === 'open' && e.trusted && !ruled.has(partOf(e.title).title) && count.get(e.number) >= NEXT_PART_AT && !continued(e))
    .map((e) => e.number);
  return { create, link, close, orphans, unlabelled, full };
}

/** Links one ticket; false, with a warning, when GitHub refuses it. Limits and faults of GitHub (403, 429, 5xx) are thrown. */
async function linkTicket({ epic, issue, id, reopen }, { call, log }) {
  try {
    await call(`/{repo}/issues/${epic}/sub_issues`, { method: 'POST', body: { sub_issue_id: id } });
  } catch (error) {
    if (![404, 422].includes(error.status)) throw error;
    const parent = error.status === 422 ? await call(`/{repo}/issues/${issue}/parent`, { allow: [404] }) : null;
    if (parent) {
      log(`#${issue} already belongs to epic #${parent.number}`);
      return true;
    }
    const { status, message } = answerOf(error);
    log(`::warning::#${issue} was not linked to epic #${epic}: ${status} ${message.replace(/\s+/g, ' ')}`);
    return false;
  }
  if (reopen) await call(`/{repo}/issues/${epic}`, { method: 'PATCH', body: { state: 'open' } });
  return true;
}

/**
 * Carries out the plan of a read state. A link that GitHub refuses is reported and the rest goes on. A dry run only
 * prints; an epic that does not exist yet has its title in place of its number there.
 * @returns {Promise<number>} the exit code: 1 when a ticket was left without an epic because GitHub refused the link
 */
export async function carryOut(state, { call = api, pause = 500, renew = refresh, dryRun = false, log = console.log } = {}) {
  const issues = [...state.issues];
  const children = new Map(state.children);
  const planned = () => plan({ ...state, issues, children });
  let found = planned();
  // A new epic is added to the state by hand, as the lists of GitHub may show it only later. It can need a next part itself.
  while (found.create.length) {
    for (const epic of found.create) {
      log(`Create: ${epic.title}`);
      const body = epicBody(epic);
      const { number, id } = dryRun ? { number: epic.title } : await createIssue({ title: epic.title, body, labels: [EPIC] }, call);
      issues.push({ number, id, title: epic.title, body, state: 'open', labels: [EPIC], milestone: null, trusted: true });
      children.set(number, []);
    }
    found = planned();
  }
  let refused = 0;
  for (const link of found.link) {
    log(`#${link.issue} belongs to epic ${typeof link.epic === 'number' ? `#${link.epic}` : `"${link.epic}"`}`);
    if (dryRun) continue;
    if (!await linkTicket(link, { call, log })) refused++;
    await new Promise((resolve) => setTimeout(resolve, pause)); // GitHub limits rapid changes
  }
  for (const number of found.unlabelled) {
    log(`#${number} has no labels and goes to the ticket writer`);
    if (!dryRun) await call(`/{repo}/issues/${number}/labels`, { method: 'POST', body: { labels: ['idea'] } });
  }
  for (const number of found.close) {
    log(`Epic #${number} is complete`);
    if (!dryRun) await call(`/{repo}/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
  }
  for (const number of found.full) {
    log(`::warning::Epic #${number} has ${children.get(number).length} of the ${LIMIT} sub-issues GitHub allows; the ticket writer has to continue it in a next part`);
  }
  if (found.orphans.length) log(`Without an epic: ${found.orphans.map((n) => `#${n}`).join(', ')}`);
  if (!dryRun) await renew();
  return refused ? 1 : 0;
}

async function readState() {
  // Without a name every epic of the bot would count as one of a stranger and be created again
  const bot = process.env.AGENT_BOT || 'timetable-builder[bot]';
  const issues = (await all('/{repo}/issues?state=all')).filter((i) => !i.pull_request).map((i) => ({
    number: i.number, id: i.id, title: i.title, state: i.state, body: i.body, labels: i.labels.map((l) => l.name),
    milestone: i.milestone?.title ?? null, closedAt: Date.parse(i.closed_at),
    createdAt: Date.parse(i.created_at), byAgent: i.user?.login === bot, trusted: isTrusted(i, bot),
  }));
  const children = new Map(await Promise.all(issues.filter(isEpic).map(async (e) => [e.number, (await all(`/{repo}/issues/${e.number}/sub_issues`)).map((i) => i.number)])));
  return { now: Date.now(), issues, children };
}

/** One line per open epic whose text has to be written again. */
async function todo() {
  const epics = await all(`/{repo}/issues?state=open&labels=${EPIC}`);
  const lines = await Promise.all(epics.map(async (x) => {
    const why = outdated(x.body, await all(`/{repo}/issues/${x.number}/sub_issues`));
    return why.length ? `#${x.number} ${x.title}: ${why.join('; ')}` : null;
  }));
  return lines.filter(Boolean);
}

/** The ticket writer brings the texts up to date, at most every six hours. */
async function refresh() {
  const lines = await todo();
  console.log(lines.join('\n') || 'Every epic fits its tickets');
  if (!lines.length) return;
  const limit = (await readFile(LIMIT_PATH).catch((error) => console.log(`::warning::${LIMIT_PATH} not read: ${error.message}`)))?.record;
  if (phaseOf(limit, Date.now()) !== 'over') {
    console.log('The plan has no capacity; the texts wait for the next upkeep');
    return;
  }
  const since = new Date(Date.now() - DAY / 4).toISOString();
  for (let page = 1; page <= 10; page++) { // GitHub lists at most 1,000 runs
    const { workflow_runs: runs } = await api(`/{repo}/actions/workflows/agent.yml/runs?per_page=100&page=${page}&created=${encodeURIComponent(`>=${since}`)}`);
    if (runs.some((r) => r.display_title === 'ticket-writer · issue - · PR - · epics')) return;
    if (runs.length < 100) break;
  }
  await api('/{repo}/actions/workflows/agent.yml/dispatches', { method: 'POST', body: { ref: 'main', inputs: { role: 'ticket-writer', reason: 'epics' } } });
}

if (process.argv[1]?.endsWith('epics.mjs') && process.argv[2] === '--check') {
  const missing = gaps(readFileSync(process.argv[3], 'utf8'));
  console.log(missing.join('\n') || 'complete');
  process.exitCode = missing.length ? 1 : 0;
} else if (process.argv[1]?.endsWith('epics.mjs') && process.argv[2] === '--todo') {
  console.log((await todo()).join('\n') || 'Every epic fits its tickets');
} else if (process.argv[1]?.endsWith('epics.mjs') && process.argv[2] === '--save') {
  const [number, file] = process.argv.slice(3);
  const text = readFileSync(file, 'utf8');
  const missing = gaps(text);
  if (missing.length) {
    console.log(missing.join('\n'));
    process.exitCode = 1;
  } else {
    const [epic, tickets] = await Promise.all([api(`/{repo}/issues/${number}`), all(`/{repo}/issues/${number}/sub_issues`)]);
    if (!epic.labels.some((l) => l.name === EPIC)) throw new Error(`#${number} is no epic`);
    await api(`/{repo}/issues/${number}`, { method: 'PATCH', body: { body: stored(text, tickets, epic.body.includes(STANDING)) } });
    console.log(`Epic #${number} is up to date`);
  }
} else if (process.argv[1]?.endsWith('epics.mjs')) {
  process.exitCode = await carryOut(await readState(), { dryRun: process.argv.includes('--dry-run') });
}
