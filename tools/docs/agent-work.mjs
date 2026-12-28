// Writes docs/agents/work.md, the page of the site about the work of the agents in the last 30 days: runs, results,
// time and tokens per day and role, start to merge per ticket, agents at work at the same time, and marks for changes
// to the roles and tools of the agents. Run while the site is built (site/package.json "generate"), which the pulse
// starts every day; the page is not committed.
// The numbers come from the run records of the data branch with the functions of run-stats.mjs (`summarise`), so the
// table per role equals `node tools/orchestrator/run-stats.mjs 30 --json`. Without the records the page says so and the
// site is built all the same. Amounts of money and names of models are never shown.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FINISHED, FOLLOW_UPS, median, summarise } from '../orchestrator/run-record.mjs';
import { ticketOf } from './status.mjs';

const DAY = 86_400_000;
/** Agents that may work at the same time (docs/agents/README.md, "Working in parallel"). */
export const PARALLEL_LIMIT = 10;
/** Folders whose commits are marked in the charts: the roles and the tools of the agents. */
export const CHANGE_PATHS = { 'agents/roles': 'role', 'agents/mcp': 'tools', 'agents/playbooks': 'role' };
const REPO = 'UseYourActive/timetable-pilot';

const time = (s) => (typeof s === 'string' ? Date.parse(s) : NaN);
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const whenOf = (r) => time(r.finishedAt ?? r.startedAt);
const total = (values) => values.reduce((a, b) => a + b, 0);

/** The records that count, exactly as `summarise` counts them: inside the window and no rehearsal. */
function counted(records, now, days) {
  const since = now.getTime() - days * DAY;
  return records.filter((r) => {
    if (!r || typeof r !== 'object' || Array.isArray(r) || r.result === 'rehearsal') return false;
    const t = whenOf(r);
    return Number.isFinite(t) && t >= since && t <= now.getTime();
  });
}

/** The most runs that overlap at one moment of the day [from, to). */
export function mostAtOnce(intervals, from, to) {
  const inside = intervals.filter(([s, e]) => s < to && e > from);
  let most = 0;
  for (const point of [from, ...inside.map(([s]) => s).filter((s) => s >= from)]) {
    most = Math.max(most, inside.filter(([s, e]) => s <= point && e > point).length);
  }
  return most;
}

/**
 * The numbers of the page.
 * @param records run records of the data branch
 * @param pulls closed PRs of GitHub, or null when they could not be read
 * @param changes commits that changed roles or tools: { date, area }, or null when they could not be read
 */
export function workNumbers({ records = [], pulls = null, changes = null, now = new Date(), days = 30 }) {
  const list = Array.isArray(records) ? records : [];
  const runs = counted(list, now, days);
  // From the day the window of `summarise` begins in (partly) to today, so every counted run has its day
  const first = Date.parse(`${dayOf(now.getTime() - days * DAY)}T00:00:00Z`);
  const intervals = runs.map((r) => [time(r.startedAt), time(r.finishedAt)]).filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e >= s);
  const daily = [];
  for (let from = first; from <= now.getTime(); from += DAY) {
    const day = dayOf(from);
    const own = runs.filter((r) => dayOf(whenOf(r)) === day);
    const tokens = own.map((r) => r.tokens?.total).filter(Number.isFinite);
    const roles = {};
    for (const r of own) {
      const role = r.role ?? 'unknown';
      const row = roles[role] ??= { runs: 0, finished: 0, durationMs: 0, tokens: 0 };
      row.runs += 1;
      if (FINISHED.includes(r.result)) row.finished += 1;
      if (Number.isFinite(r.durationMs)) row.durationMs += r.durationMs;
      if (Number.isFinite(r.tokens?.total)) row.tokens += r.tokens.total;
    }
    const results = {};
    for (const r of own) results[r.result ?? 'unknown'] = (results[r.result ?? 'unknown'] ?? 0) + 1;
    daily.push({
      day,
      runs: own.length,
      results,
      durationMs: total(own.map((r) => r.durationMs).filter(Number.isFinite)),
      tokens: tokens.length ? total(tokens) : null,
      limitStops: own.filter((r) => r.result === 'out-of-tokens').length,
      mostAtOnce: mostAtOnce(intervals, from, from + DAY),
      roles,
    });
  }

  const merged = new Map();
  for (const p of pulls ?? []) {
    const at = time(p?.merged_at);
    if (!Number.isFinite(at)) continue;
    for (const key of [ticketOf(p), `pr${p.number}`]) if (key) merged.set(key, Math.max(merged.get(key) ?? 0, at));
  }
  const byTicket = new Map();
  for (const r of runs) if (Number.isInteger(r.issue)) byTicket.set(r.issue, [...(byTicket.get(r.issue) ?? []), r]);
  // Runs before the window still count for the start of a ticket that ran in it
  for (const r of list) if (r && byTicket.has(r.issue) && !runs.includes(r) && r.result !== 'rehearsal') byTicket.get(r.issue).push(r);
  const tickets = [...byTicket].map(([issue, own]) => {
    const start = Math.min(...own.map((r) => time(r.startedAt ?? r.finishedAt)).filter(Number.isFinite));
    const prs = own.map((r) => r.pr).filter(Number.isInteger);
    const end = Math.max(merged.get(issue) ?? 0, ...prs.map((n) => merged.get(`pr${n}`) ?? 0));
    const reasons = {};
    for (const r of own) if (FOLLOW_UPS.includes(r.reason)) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
    return {
      issue,
      startedAt: Number.isFinite(start) ? new Date(start).toISOString() : null,
      mergedAt: end > 0 ? new Date(end).toISOString() : null,
      hours: end > 0 && Number.isFinite(start) ? (end - start) / 3_600_000 : null,
      runs: own.length,
      reviews: own.filter((r) => r.mode === 'review').length,
      rejections: own.filter((r) => r.result === 'changes-requested').length,
      reasons,
    };
  }).sort((a, b) => (b.mergedAt ?? '').localeCompare(a.mergedAt ?? '') || b.issue - a.issue);

  return {
    generatedAt: now.toISOString(),
    days,
    roles: summarise(list, { now, days }),
    daily,
    tickets,
    medianHours: median(tickets.map((t) => t.hours)),
    pullsRead: pulls !== null,
    changes: changes === null ? null : changes.filter((c) => c.date >= daily[0].day && c.date <= daily.at(-1).day),
    skipped: list.length - list.filter((r) => r && typeof r === 'object' && !Array.isArray(r) && Number.isFinite(whenOf(r))).length,
  };
}

/** Text for Markdown and HTML; braces as entities, since VitePress compiles every page as a Vue template. */
const escape = (s) => String(s).replace(/[\\|<>&{}"]/g, (c) => ({ '\\': '\\\\', '|': '\\|', '<': '&lt;', '>': '&gt;', '&': '&amp;', '{': '&#123;', '}': '&#125;', '"': '&quot;' })[c]);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const minutes = (ms) => (Number.isFinite(ms) ? `${Math.round(ms / 60_000)} min` : '–');
const hours = (h) => (h === null ? '–' : h < 48 ? `${Math.round(h)} h` : `${(h / 24).toFixed(1)} d`);
const share = (x) => (x === null || !Number.isFinite(x) ? '–' : `${Math.round(x * 100)} %`);
const thousands = (n) => (n === null ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));
const listOf = (counts) => Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${escape(k)} ${v}`).join(', ') || '–';

let chartId = 0;
/**
 * A bar chart as inline SVG. The colours are the variables of the site's theme, which switch with the light and dark
 * theme; `<title>` and `<desc>` are read by screen readers, and every bar has its own `<title>` as a tooltip.
 */
export function barChart({ title, desc, labels, values, format = String, marks = [], limit = null }) {
  const id = `chart-${++chartId}`;
  const width = 720; const height = 240; const left = 48; const bottom = 28; const top = 16;
  const plot = height - bottom - top;
  const most = Math.max(1, limit ?? 0, ...values.filter(Number.isFinite));
  const step = (width - left - 8) / Math.max(1, values.length);
  const y = (v) => top + plot - (v / most) * plot;
  const parts = [
    `<svg role="img" aria-labelledby="${id}-t ${id}-d" viewBox="0 0 ${width} ${height}" width="100%" style="max-width: ${width}px; font-size: 11px">`,
    `<title id="${id}-t">${escape(title)}</title><desc id="${id}-d">${escape(desc)}</desc>`,
    `<line x1="${left}" x2="${width - 8}" y1="${y(0)}" y2="${y(0)}" style="stroke: var(--vp-c-divider)"/>`,
    `<text x="${left - 6}" y="${y(most) + 4}" text-anchor="end" style="fill: var(--vp-c-text-2)">${escape(format(most))}</text>`,
    `<text x="${left - 6}" y="${y(0) + 4}" text-anchor="end" style="fill: var(--vp-c-text-2)">0</text>`,
  ];
  values.forEach((v, i) => {
    const x = left + i * step;
    if (Number.isFinite(v) && v > 0) {
      parts.push(`<rect x="${(x + 1).toFixed(1)}" y="${y(v).toFixed(1)}" width="${Math.max(1, step - 2).toFixed(1)}" height="${(y(0) - y(v)).toFixed(1)}" rx="2" style="fill: var(--vp-c-brand-1)"><title>${escape(`${labels[i]}: ${format(v)}`)}</title></rect>`);
    }
    if (i % Math.ceil(values.length / 10) === 0) {
      parts.push(`<text x="${(x + step / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" style="fill: var(--vp-c-text-2)">${escape(labels[i])}</text>`);
    }
  });
  for (const m of marks) {
    const x = (left + m.index * step + 1).toFixed(1);
    parts.push(`<line x1="${x}" x2="${x}" y1="${top}" y2="${y(0)}" stroke-dasharray="3 3" style="stroke: var(--vp-c-text-2)"><title>${escape(m.label)}</title></line>`);
    parts.push(`<text x="${x}" y="${top - 4}" text-anchor="middle" style="fill: var(--vp-c-text-2)">${escape(m.short)}</text>`);
  }
  if (limit !== null) {
    parts.push(`<line x1="${left}" x2="${width - 8}" y1="${y(limit)}" y2="${y(limit)}" stroke-dasharray="6 3" style="stroke: var(--vp-c-danger-1)"><title>Allowed: ${limit}</title></line>`);
    parts.push(`<text x="${width - 10}" y="${y(limit) - 4}" text-anchor="end" style="fill: var(--vp-c-text-1)">allowed ${limit}</text>`);
  }
  parts.push('</svg>');
  return `<figure>\n${parts.join('\n')}\n</figure>`;
}

const HEAD = '# Work of the agents\n\nGenerated from the [run records](./README.md#measuring-the-runs) by `tools/docs/agent-work.mjs` every time the site is built, at least once a day. Do not edit.\n';

/** The Markdown of the page; `numbers` null means the records could not be read. */
export function workPage(numbers, reason = 'The run records could not be read') {
  if (!numbers) {
    return `${HEAD}\n::: warning The numbers are missing\n${escape(reason)} when the site was built, so this page has no charts this time. `
      + 'They return with the next build. Meanwhile `node tools/orchestrator/run-stats.mjs 30` prints the summary.\n:::\n';
  }
  const n = numbers;
  const runCount = total(n.daily.map((d) => d.runs));
  const head = `${HEAD}\n_State of ${n.generatedAt.slice(0, 16).replace('T', ' ')} UTC, the last ${n.days} days (UTC)._\n`
    + (n.skipped ? `\n${n.skipped} broken record(s) without a time were left out.\n` : '');
  if (!runCount) return `${head}\nNo agent runs recorded in the last ${n.days} days.\n`;

  const labels = n.daily.map((d) => short(d.day));
  const index = new Map(n.daily.map((d, i) => [d.day, i]));
  const marks = [];
  for (const c of n.changes ?? []) {
    const i = index.get(c.date);
    if (i === undefined) continue;
    const old = marks.find((m) => m.index === i);
    if (old) { if (!old.areas.includes(c.area)) old.areas.push(c.area); continue; }
    marks.push({ index: i, areas: [c.area] });
  }
  for (const m of marks) {
    m.label = `${labels[m.index]}: ${m.areas.map((a) => (a === 'tools' ? 'tools of the agents changed' : 'roles changed')).join(', ')}`;
    m.short = m.areas.map((a) => (a === 'tools' ? 'T' : 'R')).join('');
  }
  const markNote = n.changes === null
    ? 'The changes to roles and tools could not be read this time, so the charts have no marks.'
    : 'Dashed lines mark days with a change to the roles (R, `agents/roles/`, `agents/playbooks/`) or the tools (T, `agents/mcp/`) of the agents, on `main`.';
  const allTokens = total(n.daily.map((d) => d.tokens ?? 0));

  const roleRows = n.roles.map((r) => `| ${escape(r.role)} | ${r.runs} | ${minutes(r.medianDurationMs)} | ${share(r.firstAttemptFinished)} (${r.firstAttempts}) | ${r.rework} | ${thousands(r.tokens)} | ${share(allTokens ? (r.tokens ?? 0) / allTokens : null)} | ${listOf(r.results)} |`).join('\n');
  const dayRows = n.daily.filter((d) => d.runs).map((d) => Object.entries(d.roles).sort(([a], [b]) => a.localeCompare(b)).map(([role, x]) =>
    `| ${short(d.day)} | ${escape(role)} | ${x.runs} | ${x.finished} | ${minutes(x.durationMs)} | ${thousands(x.tokens)} | ${share(d.tokens ? x.tokens / d.tokens : null)} |`).join('\n')).join('\n');
  const totalRows = n.daily.map((d) => `| ${short(d.day)} | ${d.runs} | ${listOf(d.results)} | ${minutes(d.durationMs)} | ${thousands(d.tokens)} | ${d.limitStops} | ${d.mostAtOnce} |`).join('\n');
  const ticketRows = n.tickets.map((t) => `| [#${t.issue}](https://github.com/${REPO}/issues/${t.issue}) | ${t.startedAt ? short(t.startedAt) : '–'} | ${t.mergedAt ? short(t.mergedAt) : '–'} | ${hours(t.hours)} | ${t.runs} | ${t.reviews} | ${t.rejections} | ${listOf(t.reasons)} |`).join('\n');
  const mergedTickets = n.tickets.filter((t) => t.hours !== null).slice(0, 30).reverse();

  return `${head}
${markNote}

## Runs per day

${barChart({ title: 'Agent runs per day', desc: `Runs of all agents per day for the last ${n.days} days, ${runCount} in all; the table below has the numbers.`, labels, values: n.daily.map((d) => d.runs), marks })}

| Day | Runs | Results | Time | Tokens | Stopped by the plan limit | Most at the same time |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
${totalRows}

- **Time:** the duration of the runs added up, from checking out the branch to the end of the run.
- **Stopped by the plan limit:** runs that ended \`out-of-tokens\`.

## Tokens per day

${barChart({ title: 'Tokens per day', desc: `Tokens of all agent runs per day for the last ${n.days} days, ${thousands(allTokens)} in all; the table of the roles below has the numbers.`, labels, values: n.daily.map((d) => d.tokens ?? 0), format: thousands, marks })}

The size of the limit of the plan is not published, so the share of the plan is shown as the share of all tokens of the day or of the ${n.days} days that a role used, and as the runs stopped by the limit above.

## Per role

The same numbers as \`node tools/orchestrator/run-stats.mjs ${n.days} --json\`.

| Role | Runs | Median duration | Finished at first attempt | Rework after review | Tokens | Share of tokens | Results |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
${roleRows}

::: details Per day and role

| Day | Role | Runs | Finished | Time | Tokens | Share of the day's tokens |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
${dayRows}

:::

## Agents at the same time

${barChart({ title: 'Most agents at work at the same time, per day', desc: `The highest number of agent runs that overlapped at one moment of each day, against the ${PARALLEL_LIMIT} allowed; the table of the runs per day has the numbers.`, labels, values: n.daily.map((d) => d.mostAtOnce), limit: PARALLEL_LIMIT, marks })}

Runs of every role count, reviews included, from their start to their end. The dashed line is the ${PARALLEL_LIMIT} agents that may work at once.

## Tickets

${n.pullsRead ? '' : 'The pull requests could not be read this time, so no ticket has a merge.\n\n'}${mergedTickets.length ? barChart({ title: 'Time from start to merge per ticket', desc: `Time from the first agent run to the merge of the PR for the last ${mergedTickets.length} merged tickets; the median is ${hours(n.medianHours)}. The table below has the numbers.`, labels: mergedTickets.map((t) => `#${t.issue}`), values: mergedTickets.map((t) => t.hours), format: hours }) : '_No ticket with agent runs was merged in these days._'}

| Ticket | Start | Merge | Start to merge | Runs | Reviews | Changes requested | Repeated for |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
${ticketRows || '| – | | | | | | | |'}

- **Start:** the first agent run on the ticket, also before these days. **Merge:** its PR merged into \`main\`.
- **Reviews:** review runs; **Changes requested:** reviews that sent the ticket back.
- **Repeated for:** why runs continued earlier work: \`resume\` after the plan limit, \`checks-failed\`, \`changes-requested\` or \`merge-conflict\`.
`;
}

async function get(path, token) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY ?? REPO}/${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'timetable-agent-work-page' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
  return response.json();
}

/** Commits of the last days that changed roles or tools, as { date, area }. */
async function changesSince(since, token) {
  const lists = await Promise.all(Object.entries(CHANGE_PATHS).map(async ([path, area]) =>
    (await get(`commits?sha=main&path=${path}&since=${since}T00:00:00Z&per_page=100`, token)).map((c) => ({ date: String(c.commit?.committer?.date ?? '').slice(0, 10), area }))));
  return lists.flat();
}

export async function main({
  out = 'docs/agents/work.md', token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN, now = new Date(), days = 30,
  load = async (options) => (await import('../orchestrator/run-store.mjs')).loadRecords(options),
  pullsOf = async () => [1, 2, 3].reduce(async (all, page) => [...await all, ...await get(`pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`, token)], []),
  changesOf = (since) => changesSince(since, token),
} = {}) {
  const since = new Date(now.getTime() - days * DAY).toISOString().slice(0, 10);
  let page;
  try {
    // A ticket's start may lie before the window, so read one more month
    const records = await load({ token, since: new Date(now.getTime() - 2 * days * DAY).toISOString().slice(0, 10) });
    const optional = async (what, read) => {
      if (!token) return null;
      try { return await read(); } catch (error) { console.warn(`${what} not read: ${error.message}`); return null; }
    };
    const [pulls, changes] = await Promise.all([optional('Pull requests', pullsOf), optional('Changes', () => changesOf(since))]);
    page = workPage(workNumbers({ records, pulls, changes, now, days }));
  } catch (error) {
    // A failed git command repeats its arguments, the header with the token among them
    console.warn(`Agent work page without numbers: ${String(error.stderr || error.message).replace(/(authorization:\s*\w+\s+)\S+/gi, '$1***').trim()}`);
    page = workPage(null);
  }
  writeFileSync(out, page);
  return page;
}

/** `--json` prints the table per role of the page, to compare with `run-stats.mjs 30 --json`; it writes no file. */
export async function rolesJson({ now = new Date(), days = 30, load } = {}) {
  const read = load ?? (async (options) => (await import('../orchestrator/run-store.mjs')).loadRecords(options));
  const records = await read({ token: process.env.GH_TOKEN, since: new Date(now.getTime() - days * DAY).toISOString().slice(0, 10) });
  return JSON.stringify(workNumbers({ records, now, days }).roles, null, 2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--json')) console.log(await rolesJson());
  else await main();
}
