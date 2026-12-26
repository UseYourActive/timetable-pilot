// Keeps every ticket under an epic (a parent issue of GitHub): the bigger thing it is a part of. The ticket writer
// links its tickets itself; this links the others by label or milestone and closes epics whose tickets are all done.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/epics.mjs [--dry-run]
import { all, api } from './gh.mjs';

export const EPIC = 'epic';
/** In the text of an epic that never ends, such as security. */
export const STANDING = '<!-- standing -->';
const DAY = 86_400_000;

/** The first epics. `tickets` are earlier ones; labels, milestones and titles say where new ones belong. */
export const EPICS = [
  { title: 'Epic: code quality and security', standing: true, labels: ['security', 'sonarqube'], goal: 'Findings of CodeQL and SonarQube are repaired soon, the most serious first, so that the code can be trusted and shown at the defence.' },
  { title: 'Epic: dependency updates', standing: true, labels: ['type:dependency'], text: /^\[deps\]/, goal: 'Libraries stay current. Every update is judged by its release notes, and the reasons for or against it are written down.' },
  { title: 'Epic: agents and their tools', standing: true, milestone: 'M0 Foundation', text: /^Fix the (workflow|agent runs|analysis)/, goal: 'The agents work without help: nothing gets stuck, faults are noticed within an hour, and every run costs less than before.' },
  { title: 'Epic: timetables that are measurably good and fast', tickets: [21, 50, 52, 82, 89, 90], goal: 'It can be shown with numbers that generated timetables are at least as good as the official ones, and that the application stays fast with the data of the whole university.' },
  { title: 'Epic: architecture of the annotation', milestone: 'M1 Annotation architecture', goal: 'The system is built as the signed annotation says: separate services in containers, one class per rule, events between the parts, Panache for the data.' },
  { title: 'Epic: login, roles and published timetables (F2, F14)', milestone: 'M2 Access and publishing', goal: 'Staff log in, plan and publish. Visitors see published timetables without an account and nothing else.' },
  { title: 'Epic: change a timetable by hand', milestone: 'M3 Editing', goal: 'Staff move and pin single classes, see at once which rule is broken, and let the system plan the rest again.' },
  { title: 'Epic: exam schedules', milestone: 'M4 Exams', goal: 'Regular and resit exam sessions are planned, checked and published like weekly timetables.' },
  { title: 'Epic: my timetable (search and calendars)', milestone: 'M5 Search and calendars', goal: 'A student or teacher finds the own timetable in seconds and has it in the calendar of the phone.' },
  { title: 'Epic: part-time studies, holidays and preferences', milestone: 'M6 Part-time and preferences', goal: 'The plan respects what is special: part-time classes on dates, holidays, and when teachers can and want to teach.' },
  { title: 'Epic: diploma thesis', milestone: 'Thesis document', goal: 'A complete thesis of 120 pages in Bulgarian, in the official template, in which every statement is proven, and a prepared defence.' },
  { title: 'Epic: the application online', milestone: 'Online', goal: 'Everyone can open the whole application at a public address. It costs nothing, updates itself, and is checked every day.' },
];

export const isEpic = (issue) => issue.labels.includes(EPIC);

/** The title of the epic a ticket belongs to by the rules above, or null. */
export function epicTitleOf(issue) {
  const rule = EPICS.find((e) => e.tickets?.includes(issue.number))
    ?? EPICS.find((e) => e.labels?.some((l) => issue.labels.includes(l)) || e.text?.test(issue.title))
    ?? EPICS.find((e) => e.milestone && e.milestone === issue.milestone);
  return rule?.title ?? null;
}

export const epicBody = (epic) => [
  `## Goal\n${epic.goal}`,
  '## How it works\nThe tickets of this epic are listed below as sub-issues. Agents work on the tickets, not on the epic.'
    + (epic.standing ? ` This epic never ends.\n\n${STANDING}` : ' It closes by itself a day after its last ticket.'),
].join('\n\n');

/**
 * @param {object} state now, issues ({ number, id, title, state, labels, milestone, body, closedAt }), children (Map of
 *   epic number to the numbers of its tickets)
 * @returns {{ create: object[], link: object[], close: number[], orphans: number[] }}
 */
export function plan({ now, issues, children }) {
  const epics = issues.filter(isEpic);
  const known = new Map(epics.map((e) => [e.title, e]));
  const parented = new Set([...children.values()].flat());
  const link = [];
  const orphans = [];
  for (const issue of issues) {
    if (isEpic(issue) || parented.has(issue.number)) continue;
    if (issue.labels.some((l) => ['retrospective', 'idea', 'idea:proposed'].includes(l))) continue;
    const epic = known.get(epicTitleOf(issue));
    if (epic) link.push({ epic: epic.number, issue: issue.number, id: issue.id, reopen: epic.state === 'closed' && issue.state === 'open' });
    else if (issue.state === 'open') orphans.push(issue.number);
  }
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  const linkedNow = new Set(link.map((l) => l.epic));
  const close = epics.filter((e) => {
    const own = (children.get(e.number) ?? []).map((n) => byNumber.get(n));
    return e.state === 'open' && !e.body?.includes(STANDING) && !linkedNow.has(e.number) && own.length > 0
      && own.every((i) => i?.state === 'closed' && now - i.closedAt > DAY);
  }).map((e) => e.number);
  return { create: EPICS.filter((e) => !known.has(e.title)), link, close, orphans };
}

async function readState() {
  const issues = (await all('/{repo}/issues?state=all')).filter((i) => !i.pull_request).map((i) => ({
    number: i.number, id: i.id, title: i.title, state: i.state, body: i.body, labels: i.labels.map((l) => l.name),
    milestone: i.milestone?.title ?? null, closedAt: Date.parse(i.closed_at),
  }));
  const children = new Map(await Promise.all(issues.filter(isEpic).map(async (e) => [e.number, (await all(`/{repo}/issues/${e.number}/sub_issues`)).map((i) => i.number)])));
  return { now: Date.now(), issues, children };
}

if (process.argv[1]?.endsWith('epics.mjs')) {
  const dryRun = process.argv.includes('--dry-run');
  let found = plan(await readState());
  for (const epic of found.create) {
    console.log(`Create: ${epic.title}`);
    if (!dryRun) await api('/{repo}/issues', { method: 'POST', body: { title: epic.title, body: epicBody(epic), labels: [EPIC] } });
  }
  if (found.create.length && !dryRun) found = plan(await readState());
  for (const { epic, issue, id, reopen } of found.link) {
    console.log(`#${issue} belongs to epic #${epic}`);
    if (dryRun) continue;
    await api(`/{repo}/issues/${epic}/sub_issues`, { method: 'POST', body: { sub_issue_id: id } });
    if (reopen) await api(`/{repo}/issues/${epic}`, { method: 'PATCH', body: { state: 'open' } });
    await new Promise((resolve) => setTimeout(resolve, 500)); // GitHub limits rapid changes
  }
  for (const number of found.close) {
    console.log(`Epic #${number} is complete`);
    if (!dryRun) await api(`/{repo}/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
  }
  if (found.orphans.length) console.log(`Without an epic: ${found.orphans.map((n) => `#${n}`).join(', ')}`);
}
