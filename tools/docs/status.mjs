// Writes docs/status.md, the status page of the site: finished, current and next tickets, milestones,
// what waits for the owner, and per week the merged PRs, the median time from start to merge and the
// repeated attempts. Run while the site is built (site/package.json "generate"); the page is not committed.
// Reads the GitHub API with GH_TOKEN or GITHUB_TOKEN; without a token, or when GitHub does not answer,
// the page says that the numbers are missing, and the site is built all the same.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FOLLOW_UPS, median } from '../orchestrator/run-record.mjs';
import { freshness, limitNotice, WAITING_PATH, waitingTable } from '../orchestrator/waiting.mjs';

/** The newest record of the orchestrator, read again by the browser (site/.vitepress/theme/WaitingTickets.vue). */
export const WAITING_URL = `https://raw.githubusercontent.com/UseYourActive/timetable-pilot/agent-runs/${WAITING_PATH}`;

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const PRIORITY = ['P0', 'P1', 'P2', 'P3'];
const LIST = 10;

const labelsOf = (item) => (item.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));
const has = (item, label) => labelsOf(item).includes(label);
const time = (s) => (s ? Date.parse(s) : NaN);
/** The ticket a PR builds, from its branch `feature/<issue>-<name>`. */
export const ticketOf = (pr) => Number(/^feature\/(\d+)-/.exec(pr.head?.ref ?? '')?.[1]) || null;

/** Monday 00:00 UTC of the week that holds `t`. */
export function weekStart(t) {
  const d = new Date(t);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY;
}

const ticket = (i) => ({ number: i.number, title: i.title, url: i.html_url });
const rank = (i) => {
  const p = PRIORITY.findIndex((l) => has(i, l));
  return p < 0 ? PRIORITY.length : p;
};

/**
 * The numbers of the page, from plain GitHub API objects.
 * @param issues issues of the repository (state all); PRs among them are left out
 * @param pulls closed PRs
 * @param milestones milestones (state all)
 * @param runs run records of the data branch, or null when they could not be read
 * @param waiting why each open ticket waits (tools/orchestrator/waiting.mjs), or null when it could not be read
 */
export function statusNumbers({ issues = [], pulls = [], milestones = [], runs = null, waiting = null, now = new Date(), weeks = 6 }) {
  const tickets = issues.filter((i) => !i.pull_request && !has(i, 'epic'));
  const open = tickets.filter((i) => i.state === 'open');
  const finished = tickets.filter((i) => i.state === 'closed' && i.state_reason !== 'not_planned')
    .sort((a, b) => time(b.closed_at) - time(a.closed_at));
  const current = open.filter((i) => has(i, 'agent:working') || has(i, 'agent:waiting') || has(i, 'agent:blocked'))
    .sort((a, b) => rank(a) - rank(b) || a.number - b.number);
  const next = open.filter((i) => has(i, 'agent:ready') && !['agent:working', 'agent:waiting', 'agent:blocked'].some((l) => has(i, l)))
    .sort((a, b) => rank(a) - rank(b) || a.number - b.number);
  const owner = open.filter((i) => has(i, 'needs-owner')).sort((a, b) => a.number - b.number);

  const firstStart = new Map();
  for (const r of runs ?? []) {
    const start = time(r?.startedAt ?? r?.finishedAt);
    if (!r?.issue || !Number.isFinite(start)) continue;
    firstStart.set(r.issue, Math.min(firstStart.get(r.issue) ?? Infinity, start));
  }
  const thisWeek = weekStart(now.getTime());
  const rows = [];
  for (let k = weeks - 1; k >= 0; k--) {
    const from = thisWeek - k * WEEK;
    const to = from + WEEK;
    const inWeek = (t) => t >= from && t < to;
    const merged = pulls.filter((p) => inWeek(time(p.merged_at)));
    const hours = merged.map((p) => {
      const end = time(p.merged_at);
      const start = Math.min(firstStart.get(ticketOf(p)) ?? Infinity, time(p.created_at));
      return (end - start) / 3_600_000;
    });
    const repeated = runs
      ? runs.filter((r) => r && r.result !== 'rehearsal' && FOLLOW_UPS.includes(r.reason) && inWeek(time(r.startedAt ?? r.finishedAt))).length
      : null;
    rows.push({ week: new Date(from).toISOString().slice(0, 10), merged: merged.length, medianHours: median(hours), repeated });
  }

  return {
    generatedAt: now.toISOString(),
    counts: { finished: finished.length, current: current.length, next: next.length, owner: owner.length },
    finished: finished.slice(0, LIST).map(ticket),
    current: current.map(ticket),
    next: next.slice(0, LIST).map(ticket),
    owner: owner.map(ticket),
    milestones: milestones
      .map((m) => ({ title: m.title, url: m.html_url, closed: m.closed_issues ?? 0, total: (m.open_issues ?? 0) + (m.closed_issues ?? 0), state: m.state, due: m.due_on?.slice(0, 10) ?? null }))
      .filter((m) => m.total > 0)
      .sort((a, b) => (a.state === b.state ? a.title.localeCompare(b.title) : a.state === 'open' ? -1 : 1)),
    weeks: rows,
    waiting,
  };
}

/**
 * Backslashes too, so a title ending in `\` cannot undo the escape of a following `|`; `&` so `&lt;` in a title stays text.
 * Braces as entities, because VitePress compiles each page as a Vue template: `{{ … }}` in a title would run as code
 * in the build and in every browser. Vue looks for `{{` before entities are decoded.
 */
const escape = (s) => String(s).replace(/[\\|<>&{}]/g, (c) => ({ '\\': '\\\\', '|': '\\|', '<': '&lt;', '>': '&gt;', '&': '&amp;', '{': '&#123;', '}': '&#125;' })[c]);
const list = (items, empty) => (items.length ? items.map((t) => `- [#${t.number}](${t.url}) ${escape(t.title)}`).join('\n') : `_${empty}_`);
const duration = (h) => (h === null ? '–' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} d`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-21 → 21 Dec, so the column of weeks does not wrap on a phone. */
const shortDate = (iso) => (/^\d{4}-\d\d-\d\d$/.test(iso) ? `${Number(iso.slice(8))}&nbsp;${MONTHS[Number(iso.slice(5, 7)) - 1]}` : iso);
const HEAD = '# Project status\n\nGenerated from GitHub by `tools/docs/status.mjs` every time the site is built, at least once a day. Do not edit.\n';

/** The Markdown of the page; `numbers` null means GitHub did not answer. */
export function statusPage(numbers, reason = 'GitHub did not answer') {
  if (!numbers) {
    return `${HEAD}\n::: warning The numbers are missing\n${escape(reason)} when the site was built, so this page has no numbers this time. `
      + 'They return with the next build. Meanwhile the [issues](https://github.com/UseYourActive/timetable-pilot/issues) '
      + 'and [milestones](https://github.com/UseYourActive/timetable-pilot/milestones) are on GitHub.\n:::\n';
  }
  const n = numbers;
  const milestones = n.milestones.length
    ? n.milestones.map((m) => {
      const share = Math.round((100 * m.closed) / m.total);
      return `| [${escape(m.title)}](${m.url})${m.state === 'closed' ? ' (closed)' : ''} | <span style="white-space: nowrap"><progress value="${m.closed}" max="${m.total}" aria-label="${share}%" style="width: 4.5em"></progress> ${m.closed}/${m.total}</span> |`;
    }).join('\n')
    : '| – | |';
  const weeks = n.weeks.map((w) => `| ${shortDate(w.week)} | ${w.merged} | ${duration(w.medianHours)} | ${w.repeated ?? '–'} |`).join('\n');
  return `${HEAD}
_State of ${n.generatedAt.slice(0, 16).replace('T', ' ')} UTC._

| Finished | Being built | Next | Waits for the owner |
| --- | --- | --- | --- |
| ${n.counts.finished} | ${n.counts.current} | ${n.counts.next} | ${n.counts.owner} |

- **Finished:** tickets closed as done. Epics and tickets closed as not planned do not count.
- **Being built:** an agent works on it (\`agent:working\`) or it rests until the next attempt (\`agent:waiting\`), or the ticket writer corrects it (\`agent:blocked\`).
- **Next:** complete tickets (\`agent:ready\`) that no agent has started yet; they start in order of priority once their dependencies are closed.
- **Waits for the owner:** open tickets that only the owner can do (\`needs-owner\`).

## Why each open ticket waits

${waitingSection(n.waiting, Date.parse(n.generatedAt))}

## Waits for the owner

${list(n.owner, 'Nothing waits for the owner.')}

## Being built

${list(n.current, 'No ticket is being built right now.')}

## Next

The first ${LIST} by priority, then by number.

${list(n.next, 'No ticket is ready.')}

## Finished last

The ${LIST} tickets closed last.

${list(n.finished, 'No ticket is finished yet.')}

## Milestones

Closed tickets of all tickets in each milestone.

| Milestone | Closed of all |
| --- | --- |
${milestones}

## The last weeks

| Week from | Merged PRs | Median start to merge | Repeated attempts |
| --- | --- | --- | --- |
${weeks}

- **Week from:** the Monday (UTC) the week starts with, in the year of the date above; the last row is the current week, still running.
- **Merged PRs:** pull requests merged into \`main\` that week, by agents, by Dependabot and by people.
- **Median start to merge:** half of that week's merged PRs took less, half took more. The start is the first agent run on the ticket of the PR, or the opening of the PR when no run is recorded. \`–\` means nothing was merged.
- **Repeated attempts:** agent runs that week that continued earlier work: after running out of tokens (\`resume\`), after failed checks, after a review that asked for changes, or after a merge conflict. \`–\` means the [run records](agents/README.md#measuring-the-runs) could not be read.
`;
}

/**
 * The reasons of the last decision. The page is built once a day, so the browser loads the newest record, which the
 * orchestrator writes at least every 15 minutes while the pulse runs; what was known at the build stays when it cannot.
 */
function waitingSection(waiting, now) {
  const built = waiting
    ? `${limitNotice(waiting)}${freshness(waiting, now)}\n\n${waitingTable(waiting, { now })}`
    : '_The last decision of the orchestrator could not be read._';
  return `For each open ticket that is not an epic, why it is or is not being worked on, from the last decision of the orchestrator (\`waiting.json\` on the branch \`agent-runs\`). **For:** how long the reason has held.

<WaitingTickets src="${WAITING_URL}">

${built}

</WaitingTickets>`;
}

async function get(path, token, pages = 1) {
  const items = [];
  for (let page = 1; page <= pages; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY ?? 'UseYourActive/timetable-pilot'}/${path}${sep}per_page=100&page=${page}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'timetable-status-page' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
    const batch = await response.json();
    items.push(...batch);
    if (batch.length < 100) break;
  }
  return items;
}

async function readWaiting(token) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY ?? 'UseYourActive/timetable-pilot'}/contents/${WAITING_PATH}?ref=agent-runs`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github.raw+json', 'user-agent': 'timetable-status-page' },
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${WAITING_PATH}`);
  return response.json();
}

export async function main({ out = 'docs/status.md', token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN, now = new Date() } = {}) {
  let page;
  try {
    if (!token) throw new Error('No GitHub token was given');
    const [issues, pulls, milestones] = await Promise.all([
      get('issues?state=all', token, 10),
      get('pulls?state=closed&sort=updated&direction=desc', token, 3),
      get('milestones?state=all', token),
    ]);
    let runs = null;
    try {
      const { loadRecords } = await import('../orchestrator/run-store.mjs');
      runs = loadRecords({ token, since: new Date(weekStart(now.getTime()) - 7 * WEEK).toISOString().slice(0, 10) });
    } catch (error) {
      console.warn(`Run records not read: ${error.message}`);
    }
    let waiting = null;
    try {
      waiting = await readWaiting(token);
    } catch (error) {
      console.warn(`Reasons of the tickets not read: ${error.message}`);
    }
    page = statusPage(statusNumbers({ issues, pulls, milestones, runs, waiting, now }));
  } catch (error) {
    console.warn(`Status page without numbers: ${error.message}`);
    page = statusPage(null, error.message.startsWith('No GitHub token') ? 'No GitHub token was given' : 'GitHub did not answer');
  }
  writeFileSync(out, page);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
