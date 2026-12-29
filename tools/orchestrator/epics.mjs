// Keeps every ticket under an epic (a parent issue of GitHub): the bigger thing it is a part of. The ticket writer
// links its tickets itself; this links the others by label or milestone and closes epics whose tickets are all done.
// A ticket that an agent wrote without labels would never start; it goes to the ticket writer as an idea.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/epics.mjs [--dry-run]
//        node tools/orchestrator/epics.mjs --check <file>          tells what is missing in the text of an epic
//        node tools/orchestrator/epics.mjs --todo                  epics whose text does not fit their tickets any more
//        node tools/orchestrator/epics.mjs --save <number> <file>  checks a new text and stores it on the epic
import { readFileSync } from 'node:fs';
import { all, api } from './gh.mjs';
import { createIssue } from './fields.mjs';
import { LIMIT_PATH, phaseOf } from './limit.mjs';
import { readFile } from './run-store.mjs';

export const EPIC = 'epic';
/** In the text of an epic that never ends, such as security. */
export const STANDING = '<!-- standing -->';
const DAY = 86_400_000;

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

/** The title of the epic a ticket belongs to by the rules above, or null. */
export function epicTitleOf(issue) {
  const rule = EPICS.find((e) => e.tickets?.includes(issue.number))
    ?? EPICS.find((e) => e.labels?.some((l) => issue.labels.includes(l)) || e.text?.test(issue.title))
    ?? EPICS.find((e) => e.milestone && e.milestone === issue.milestone);
  return rule?.title ?? null;
}

export function epicBody(epic, repo = process.env.GITHUB_REPOSITORY) {
  const text = readFileSync(new URL(`./epics/${epic.file}.md`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim();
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
 * @param {object} state now, issues ({ number, id, title, state, labels, milestone, body, closedAt }), children (Map of
 *   epic number to the numbers of its tickets)
 * @returns {{ create: object[], link: object[], close: number[], orphans: number[], unlabelled: number[] }}
 */
export function plan({ now, issues, children }) {
  const epics = issues.filter(isEpic);
  const known = new Map(epics.map((e) => [e.title, e]));
  const parented = new Set([...children.values()].flat());
  const link = [];
  const orphans = [];
  for (const issue of issues) {
    if (isEpic(issue) || parented.has(issue.number)) continue;
    // An open idea gets its epic from the ticket writer; everything else has one, also when it is finished
    if (issue.state === 'open' && issue.labels.some((l) => ['idea', 'idea:proposed'].includes(l))) continue;
    const old = now - (issue.createdAt ?? 0) > LINK_AFTER;
    const epic = known.get(epicTitleOf(issue)) ?? (old ? known.get(REST) : undefined);
    if (epic) link.push({ epic: epic.number, issue: issue.number, id: issue.id, reopen: epic.state === 'closed' && issue.state === 'open' });
    else orphans.push(issue.number);
  }
  const unlabelled = issues.filter((i) => i.state === 'open' && i.byAgent && !i.labels.length && now - i.createdAt > DAY / 24).map((i) => i.number);
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  const linkedNow = new Set(link.map((l) => l.epic));
  const close = epics.filter((e) => {
    const own = (children.get(e.number) ?? []).map((n) => byNumber.get(n));
    return e.state === 'open' && !e.body?.includes(STANDING) && !linkedNow.has(e.number) && own.length > 0
      && own.every((i) => i?.state === 'closed' && now - i.closedAt > DAY);
  }).map((e) => e.number);
  return { create: EPICS.filter((e) => !known.has(e.title)), link, close, orphans, unlabelled };
}

async function readState() {
  const issues = (await all('/{repo}/issues?state=all')).filter((i) => !i.pull_request).map((i) => ({
    number: i.number, id: i.id, title: i.title, state: i.state, body: i.body, labels: i.labels.map((l) => l.name),
    milestone: i.milestone?.title ?? null, closedAt: Date.parse(i.closed_at),
    createdAt: Date.parse(i.created_at), byAgent: i.user.login === process.env.AGENT_BOT,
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
  const dryRun = process.argv.includes('--dry-run');
  const state = await readState();
  let found = plan(state);
  for (const epic of found.create) {
    console.log(`Create: ${epic.title}`);
    if (!dryRun) await createIssue({ title: epic.title, body: epicBody(epic), labels: [EPIC] });
  }
  if (found.create.length && !dryRun) found = plan(await readState());
  for (const { epic, issue, id, reopen } of found.link) {
    console.log(`#${issue} belongs to epic #${epic}`);
    if (dryRun) continue;
    await api(`/{repo}/issues/${epic}/sub_issues`, { method: 'POST', body: { sub_issue_id: id } });
    if (reopen) await api(`/{repo}/issues/${epic}`, { method: 'PATCH', body: { state: 'open' } });
    await new Promise((resolve) => setTimeout(resolve, 500)); // GitHub limits rapid changes
  }
  for (const number of found.unlabelled) {
    console.log(`#${number} has no labels and goes to the ticket writer`);
    if (!dryRun) await api(`/{repo}/issues/${number}/labels`, { method: 'POST', body: { labels: ['idea'] } });
  }
  for (const number of found.close) {
    console.log(`Epic #${number} is complete`);
    if (!dryRun) await api(`/{repo}/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
  }
  if (found.orphans.length) console.log(`Without an epic: ${found.orphans.map((n) => `#${n}`).join(', ')}`);
  if (!dryRun) await refresh();
}
