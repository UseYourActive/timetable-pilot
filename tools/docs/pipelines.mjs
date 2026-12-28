// Writes docs/pipelines.md, the page of the site about the times of CI in the last 30 days (#326): per job the median
// and the 95th percentile of the run time and, apart from it, of the waiting time for a free machine, the time until
// `ci-ok`, results, jobs left out on purpose, repeated attempts and the size of the caches, against the budgets of
// tools/orchestrator/ci-budgets.json. The numbers come from the day files that ci-times.mjs keeps on the data branch.
// Run while the site is built (site/package.json "generate"); the page is not committed.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { GATE, loadDays, readBudgets, summarise, WORKFLOW } from '../orchestrator/ci-times.mjs';
import { barChart } from './agent-work.mjs';

const DAY = 86_400_000;
const HEAD = '# Times of the pipelines\n\nGenerated from the day files of `tools/orchestrator/ci-times.mjs` on the data branch every time the site is built, at least once a day. Do not edit. See [the agents](./agents/README.md#times-of-the-pipelines).\n';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (day) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
const min = (s) => (s === null || s === undefined ? '–' : `${(s / 60).toFixed(1)} min`);
const minutes = (m) => `${Math.round(m * 10) / 10} min`;
const escape = (s) => String(s).replace(/[\\|<>&{}]/g, (c) => ({ '\\': '\\\\', '|': '\\|', '<': '&lt;', '>': '&gt;', '&': '&amp;', '{': '&#123;', '}': '&#125;' })[c]);
const listOf = (counts) => Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${escape(k)} ${v}`).join(', ') || '–';

/** The days of the window, oldest first, each with its file or null. */
export function window(days, now = new Date(), count = 30) {
  const byDay = new Map(days.map((d) => [d.day, d]));
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(now.getTime() - (count - i) * DAY).toISOString().slice(0, 10);
    return { day, file: byDay.get(day) ?? null };
  });
}

/** The Markdown of the page; `days` null means the day files could not be read. */
export function pipelinesPage(days, { budgets = {}, now = new Date(), count = 30, reason = 'The day files could not be read' } = {}) {
  if (!days) {
    return `${HEAD}\n::: warning The numbers are missing\n${escape(reason)} when the site was built, so this page has no charts this time. They return with the next build.\n:::\n`;
  }
  const slots = window(days, now, count);
  const present = slots.filter((s) => s.file).map((s) => s.file);
  const head = `${HEAD}\n_State of ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC, the last ${count} days (UTC), workflow \`${WORKFLOW}\`._\n`;
  if (!present.length) return `${head}\nNo day of CI recorded in the last ${count} days yet; \`ci-times.yml\` records the day before once a day.\n`;
  const s = summarise(present);
  const labels = slots.map((x) => short(x.day));
  const perDay = slots.map((x) => (x.file ? summarise([x.file]) : null));
  const gateBudget = budgets[GATE] ?? null;
  const over = (value, budget) => (budget && value !== null && value > budget * 60 ? ' ⚠' : '');
  const rows = s.jobs.map((j) => `| ${escape(j.job)} | ${j.count} | ${min(j.run.median)}${over(j.run.median, budgets[j.job])} | ${min(j.run.p95)} | ${min(j.wait.median)} | ${min(j.wait.p95)} | ${budgets[j.job] ? minutes(budgets[j.job]) : '–'} | ${j.leftOut} | ${listOf(j.results)} |`).join('\n');
  const dayRows = slots.filter((x) => x.file).map((x) => {
    const d = summarise([x.file]);
    const cache = x.file.cache?.bytes;
    return `| ${short(x.day)} | ${x.file.runs?.total ?? 0} | ${x.file.runs?.read ?? 0} | ${x.file.runs?.repeated ?? 0} | ${listOf(x.file.runs?.results ?? {})} | ${min(d.gate.median)} | ${min(d.gate.p95)} | ${Number.isFinite(cache) ? `${(cache / 1e9).toFixed(2)} GB` : '–'} | ${x.file.requests ?? '–'} |`;
  }).join('\n');
  const chartOf = (job) => {
    const median = perDay.map((d) => d?.jobs.find((j) => j.job === job)?.run.median ?? null);
    const wait = perDay.map((d) => d?.jobs.find((j) => j.job === job)?.wait.median ?? null);
    const budget = budgets[job] ?? null;
    return `### ${escape(job)}\n\n${barChart({
      title: `Run time of ${job} per day`, desc: `Median run time of the job ${job} per day in minutes for the last ${count} days${budget ? `, against its budget of ${budget} minutes` : ''}; the table above has the numbers of all days together.`,
      labels, values: median.map((v) => (v === null ? null : v / 60)), format: (v) => minutes(v), limit: budget,
    })}\n\n${barChart({
      title: `Waiting time of ${job} for a machine per day`, desc: `Median time per day that the job ${job} waited for a free machine, in minutes, apart from its run time.`,
      labels, values: wait.map((v) => (v === null ? null : v / 60)), format: (v) => minutes(v),
    })}`;
  };

  return `${head}
## Until ${GATE}

${barChart({ title: `Time until ${GATE} per day`, desc: `Median time per day from the first job of a run to the end of ${GATE}, in minutes${gateBudget ? `, against the budget of ${gateBudget} minutes` : ''}. Over the ${count} days: median ${min(s.gate.median)}, 95th percentile ${min(s.gate.p95)}.`, labels, values: perDay.map((d) => (d?.gate.median == null ? null : d.gate.median / 60)), format: (v) => minutes(v), limit: gateBudget })}

Over ${present.length} day(s): median **${min(s.gate.median)}**, 95th percentile **${min(s.gate.p95)}**${gateBudget ? `, budget ${minutes(gateBudget)}` : ''}; ${s.runs.total} runs, ${s.runs.read} read, ${s.runs.repeated} repeated attempts.

## Per job

| Job | Runs | Run median | Run p95 | Wait median | Wait p95 | Budget | Left out | Results |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
${rows}

- **Run** is the time on the machine; **wait** is the time from the moment a job could start (its \`needs\` were done) until a free machine took it.
- Jobs **left out** on purpose by the \`changes\` job and cancelled jobs have no time, so they do not lower the medians. Runs cancelled by a newer push are counted but not read.
- ⚠ marks a median above the budget in \`tools/orchestrator/ci-budgets.json\`. A job whose median over a week is above its budget gets one ticket with the label \`slow-job\`.

## Per day

| Day | Runs | Read | Repeated | Results | ${GATE} median | ${GATE} p95 | Caches | Requests |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
${dayRows}

## Charts per job

${s.jobs.filter((j) => j.count).map((j) => chartOf(j.job)).join('\n\n')}
`;
}

export async function main({ out = 'docs/pipelines.md', now = new Date(), count = 30, load = loadDays, budgets = readBudgets() } = {}) {
  let page;
  try {
    const days = await load({ since: new Date(now.getTime() - count * DAY).toISOString().slice(0, 10) });
    page = pipelinesPage(days, { budgets, now, count });
  } catch (error) {
    console.warn(`Pipelines page without numbers: ${String(error.stderr || error.message).replace(/(authorization:\s*\w+\s+)\S+/gi, '$1***').trim()}`);
    page = pipelinesPage(null);
  }
  writeFileSync(out, page);
  return page;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
