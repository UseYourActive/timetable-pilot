// What filled the machines of GitHub Actions and what held the tickets in a stretch of time, over all workflows (#617):
// jobs and machine minutes per workflow and job, busy machines and waiting jobs, machine minutes per merged PR, and
// the tickets that waited for a file of an open PR. It only reads; ci-times.mjs keeps the daily times of ci.yml.
// Above MAX_RUNS runs it reads an even sample and scales the numbers.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/machines.mjs --from <ISO> --to <ISO> [--json]
import { pathToFileURL } from 'node:url';
import { DATA_BRANCH } from './run-record.mjs';
import { WAITING_PATH } from './waiting.mjs';

const MINUTE = 60_000;
/** A job can start long after its run: runs created up to this long before the stretch are read as well. */
export const BEFORE = 180 * MINUTE;
/** Runs whose jobs are read at most, one request each. */
export const MAX_RUNS = 600;
/** GitHub lists at most so many runs for one span of time; a span with more is split. */
export const MAX_LISTED = 1000;
/** Requests at the same time, so that reading takes about a minute. */
const PARALLEL = 8;
const ISO = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
export const USAGE = 'Usage: node tools/orchestrator/machines.mjs --from <ISO> --to <ISO> [--json], for example --from 2026-12-28T09:30Z --to 2026-12-28T11:15Z';

const time = (iso) => (typeof iso === 'string' ? Date.parse(iso) : NaN);
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

/** The stretch from the arguments; throws with a message for a missing or wrong date. A stretch that has not ended is cut at `now`. */
export function parseArgs(argv, now = Date.now()) {
  const date = (flag) => {
    const i = argv.indexOf(flag);
    const value = i >= 0 ? argv[i + 1] : undefined;
    if (!value || value.startsWith('--')) throw new Error(`${flag} is missing`);
    const day = ISO.exec(value)?.[1];
    // Date.parse turns 30 February into 2 March
    if (!day || !Number.isFinite(time(value)) || !iso(time(`${day}T00:00:00Z`)).startsWith(day)) {
      throw new Error(`${flag} wants a date and time with its zone, such as 2026-12-28T09:30Z, not ${value}`);
    }
    return time(value);
  };
  const from = date('--from');
  const to = date('--to');
  if (to <= from) throw new Error('--to must be after --from');
  if (from >= now) throw new Error('--from lies in the future');
  return { from, to: Math.min(to, now), json: argv.includes('--json') };
}

/** The file of a workflow; the workflows of GitHub itself, such as Dependabot, have only a path like `dynamic/…`. */
export const workflowName = (run) => String(run.path ?? run.name ?? 'unknown').replace(/@.*$/, '').split('/').at(-1);
/** The name of a job without the values of its matrix, so a matrix is one line. */
export const matrixName = (name) => String(name ?? 'unknown').replace(/ \(.*$/, '');

/** Runs that can have a job in the stretch: not left out as a whole, and not finished before it. */
export const runsToRead = (runs, { from }) => runs.filter((r) => r.conclusion !== 'skipped'
  && !(r.status === 'completed' && time(r.updated_at) < from));

/**
 * All runs, or an even sample of `limit` of them. Sorted by workflow, result and time first, so every workflow keeps
 * its share. `scale` is what the sums are multiplied with.
 */
export function sample(runs, limit = MAX_RUNS) {
  if (runs.length <= limit) return { chosen: runs, scale: 1 };
  const key = (r) => `${workflowName(r)} ${r.conclusion ?? ''} ${r.created_at}`;
  const sorted = runs.map((r) => [key(r), r]).sort(([a], [b]) => (a < b ? -1 : Number(a > b))).map(([, r]) => r);
  const step = sorted.length / limit;
  return { chosen: Array.from({ length: limit }, (_, i) => sorted[Math.floor((i + 0.5) * step)]), scale: step };
}

/** The part of a span inside the stretch, or null. */
function cut(start, end, { from, to }) {
  const a = Math.max(start, from);
  const b = Math.min(end, to);
  return b > a ? [a, b] : null;
}

/**
 * When a job had a machine and when it waited for one, cut to the stretch. GitHub names no runner for a job that was
 * skipped or cancelled in the queue. A job that has not ended lasts until the end of the stretch.
 */
export function spans(job, stretch) {
  if (job.conclusion === 'skipped') return { busy: null, waiting: null };
  const end = job.completed_at ? time(job.completed_at) : stretch.to;
  if (job.runner_id) {
    return { busy: cut(time(job.started_at), end, stretch), waiting: cut(time(job.created_at), time(job.started_at), stretch) };
  }
  // `waiting` and `pending`: held by an approval or a concurrency group, not by a missing machine
  const queued = job.status === 'completed' || job.status === 'queued';
  return { busy: null, waiting: queued ? cut(time(job.created_at), end, stretch) : null };
}

/**
 * The jobs of a run without copies: when only some jobs are repeated, GitHub lists the others again under the new
 * attempt, with a new id and `created_at` but the machine and times of the original. The original is the oldest.
 */
export function withoutCopies(jobs) {
  const originals = new Map();
  for (const job of jobs) {
    const key = job.runner_id ? JSON.stringify([job.name, job.runner_id, job.started_at, job.completed_at]) : job;
    const known = originals.get(key);
    if (!known || time(job.created_at) < time(known.created_at)) originals.set(key, job);
  }
  return [...originals.values()];
}

const sum = (list) => list.reduce((total, [a, b]) => total + b - a, 0);

/** How many spans hold at the same time: weighted by time over the stretch, and at most. */
export function load(list, { from, to }) {
  // At the same moment an end comes before a start: a machine that changes its job is one machine
  const events = list.flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let now = 0;
  let max = 0;
  for (const [, change] of events) {
    now += change;
    max = Math.max(max, now);
  }
  return { average: sum(list) / (to - from), max };
}

/** Tickets whose first reason is a file of an open PR, or of a ticket that has no PR yet; most first. */
export function heldTickets(record) {
  const held = new Map();
  for (const t of record.tickets) {
    if (t.kind !== 'same-file') continue;
    const by = /same file as ((?:PR|ticket) #\d+)/.exec(t.reason)?.[1] ?? 'unknown';
    held.set(by, [...(held.get(by) ?? []), t.issue]);
  }
  return [...held].map(([by, tickets]) => ({ by, tickets })).sort((a, b) => b.tickets.length - a.tickets.length);
}

/**
 * All numbers of the stretch.
 * @param {{ stretch: {from: number, to: number}, runs: object[], jobsByRun: Map<number, object[]>, scale?: number,
 *   mergedPrs: number, waiting: { record?: object, problem?: string }, requests?: number }} input
 *   `runs` are all that could have a job in the stretch, `jobsByRun` holds the jobs of those that were read
 */
export function report({ stretch, runs, jobsByRun, scale = 1, mergedPrs, waiting, requests = 0 }) {
  const rows = new Map();
  const busy = [];
  const queue = [];
  const workflows = new Map(runs.map((r) => [r.id, workflowName(r)]));
  for (const [id, jobs] of jobsByRun) {
    for (const job of withoutCopies(jobs)) {
      const s = spans(job, stretch);
      if (s.waiting) queue.push(s.waiting);
      if (!s.busy) continue;
      busy.push(s.busy);
      const workflow = workflows.get(id) ?? 'unknown';
      const name = matrixName(job.name);
      const row = rows.get(`${workflow} ${name}`) ?? { workflow, job: name, jobs: 0, minutes: 0 };
      row.jobs += 1;
      row.minutes += (s.busy[1] - s.busy[0]) / MINUTE;
      rows.set(`${workflow} ${name}`, row);
    }
  }
  const total = sum(busy) / MINUTE;
  const scaled = (row) => ({ ...row, jobs: Math.round(row.jobs * scale), minutes: row.minutes * scale, share: total ? row.minutes / total : 0 });
  const byMinutes = (a, b) => b.minutes - a.minutes;
  const perWorkflow = new Map();
  for (const { workflow, jobs, minutes } of rows.values()) {
    const w = perWorkflow.get(workflow) ?? { workflow, jobs: 0, minutes: 0 };
    perWorkflow.set(workflow, { workflow, jobs: w.jobs + jobs, minutes: w.minutes + minutes });
  }
  const scaledLoad = (list) => {
    const l = load(list, stretch);
    return { average: l.average * scale, max: Math.round(l.max * scale) };
  };
  return {
    from: iso(stretch.from),
    to: iso(stretch.to),
    runs: { toRead: runs.length, read: jobsByRun.size, scale },
    requests,
    total: { jobs: Math.round(busy.length * scale), minutes: total * scale },
    jobs: [...rows.values()].map(scaled).sort(byMinutes),
    workflows: [...perWorkflow.values()].map(scaled).sort(byMinutes),
    busy: scaledLoad(busy),
    waiting: scaledLoad(queue),
    mergedPrs,
    minutesPerPr: mergedPrs ? (total * scale) / mergedPrs : null,
    held: waiting.record ? { at: waiting.record.at, by: heldTickets(waiting.record) } : { problem: waiting.problem },
  };
}

/** The report as Markdown. */
export function format(r) {
  const percent = (x) => `${(x * 100).toFixed(1)} %`;
  const load2 = (l) => `${l.average.toFixed(1)} on average, ${l.max} at most`;
  const lines = [
    `Machines from ${r.from} to ${r.to}: ${r.total.jobs} jobs, ${Math.round(r.total.minutes)} machine minutes`,
    r.runs.scale > 1
      ? `Even sample: ${r.runs.read} of ${r.runs.toRead} runs read, numbers multiplied by ${r.runs.scale.toFixed(2)}; the maxima are estimates`
      : `All ${r.runs.toRead} runs read`,
    '',
    `- Busy machines: ${load2(r.busy)}`,
    `- Waiting jobs: ${load2(r.waiting)}`,
    `- Machine minutes per merged PR: ${r.minutesPerPr === null ? 'no PR was merged' : `${Math.round(r.minutesPerPr)} (${r.mergedPrs} merged)`}`,
    '',
    '| Workflow | Job | Jobs | Minutes | Share |', '| --- | --- | ---: | ---: | ---: |',
    ...r.jobs.map((j) => `| ${j.workflow} | ${j.job} | ${j.jobs} | ${Math.round(j.minutes)} | ${percent(j.share)} |`),
    '',
    '| Workflow | Jobs | Minutes | Share |', '| --- | ---: | ---: | ---: |',
    ...r.workflows.map((w) => `| ${w.workflow} | ${w.jobs} | ${Math.round(w.minutes)} | ${percent(w.share)} |`),
    '',
  ];
  if (r.held.problem) lines.push(`Tickets that wait for a file: unknown, ${r.held.problem}`);
  else {
    const count = r.held.by.reduce((n, h) => n + h.tickets.length, 0);
    lines.push(`Tickets that wait for a file at ${r.held.at}: ${count}`);
    if (count) lines.push('', '| Held by | Tickets | Which |', '| --- | ---: | --- |', ...r.held.by.map((h) => `| ${h.by} | ${h.tickets.length} | ${h.tickets.map((n) => `#${n}`).join(' ')} |`));
  }
  lines.push('', `Requests: ${r.requests}`);
  return lines.join('\n');
}

/** The runs created in a span of time, of all workflows or of one `file`; a span with more than GitHub lists is split in two. */
export async function listRuns(get, from, to, file) {
  const page = (n) => get(`/{repo}/actions/${file ? `workflows/${file}/` : ''}runs?created=${iso(from)}..${iso(to)}&per_page=100&page=${n}`);
  const first = await page(1);
  if (first.total_count > MAX_LISTED && to - from > 2000) {
    const middle = Math.floor((from + to) / 2000) * 1000;
    return [...await listRuns(get, from, middle, file), ...await listRuns(get, middle + 1000, to, file)];
  }
  const rest = await inParallel(Array.from({ length: Math.ceil(first.total_count / 100) - 1 }, (_, i) => i + 2), page);
  return [first, ...rest].flatMap((d) => d.workflow_runs);
}

/** `work` for every item, PARALLEL at a time, with the results in the order of the items. */
export async function inParallel(items, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
    }
  }));
  return results;
}

export async function jobsOf(get, id) {
  const jobs = [];
  for (let page = 1; ; page++) {
    const data = await get(`/{repo}/actions/runs/${id}/jobs?filter=all&per_page=100&page=${page}`);
    jobs.push(...data.jobs);
    if (data.jobs.length < 100) return jobs;
  }
}

/** The last version of waiting.json before `to`, or the problem in words: the other numbers come without it. */
export async function readWaiting(get, to) {
  try {
    const [commit] = await get(`/{repo}/commits?sha=${DATA_BRANCH}&path=${WAITING_PATH}&until=${iso(to)}&per_page=1`);
    if (!commit) return { problem: `no ${WAITING_PATH} before ${iso(to)}` };
    const file = await get(`/{repo}/contents/${WAITING_PATH}?ref=${commit.sha}`);
    const record = JSON.parse(Buffer.from(file.content, 'base64').toString());
    return Array.isArray(record?.tickets) ? { record } : { problem: `${WAITING_PATH} has no tickets` };
  } catch (error) {
    return { problem: `${WAITING_PATH} cannot be read (${String(error.message).split('\n')[0].slice(0, 200)})` };
  }
}

/** Reads everything with `call(path)` (the API of gh.mjs), counting the requests. */
export async function collect({ stretch, repo, call, limit = MAX_RUNS }) {
  let requests = 0;
  const get = (path) => { requests += 1; return call(path); };
  const listed = await listRuns(get, Math.floor((stretch.from - BEFORE) / 1000) * 1000, stretch.to);
  // A run that starts while the pages are read moves the others: each one counts once
  const runs = runsToRead([...new Map(listed.map((r) => [r.id, r])).values()], stretch);
  const { chosen, scale } = sample(runs, limit);
  const jobs = await inParallel(chosen, (r) => jobsOf(get, r.id));
  const merged = await get(`/search/issues?q=${encodeURIComponent(`repo:${repo} is:pr is:merged merged:${iso(stretch.from)}..${iso(stretch.to)}`)}&per_page=1`);
  const waiting = await readWaiting(get, stretch.to);
  return report({ stretch, runs, jobsByRun: new Map(chosen.map((r, i) => [r.id, jobs[i]])), scale, mergedPrs: merged.total_count, waiting, requests });
}

async function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    process.exitCode = 1;
    return;
  }
  const { api, REPO } = await import('./gh.mjs');
  const result = await collect({ stretch: args, repo: REPO, call: (path) => api(path) });
  console.log(args.json ? JSON.stringify(result, null, 2) : format(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
