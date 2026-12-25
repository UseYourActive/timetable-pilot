#!/usr/bin/env node
// Time from the start of an agent run to its first change, for the recent builder runs that started
// a ticket. "First change" is the first commit on the ticket's PR made after the run's job started.
// Usage: node tools/workspace/first-change.mjs [count]   (needs gh with read access to Actions)
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const gh = (...args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));

/** Seconds from the job's start to the first commit at or after it; null when there is none. */
export function firstChange(jobStart, commitDates) {
  const start = Date.parse(jobStart);
  const after = commitDates.map(Date.parse).filter((t) => t >= start).sort((a, b) => a - b);
  return after.length ? Math.round((after[0] - start) / 1000) : null;
}

/** Median of the numbers, rounded; null for none. */
export function median(values) {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}

function main(count) {
  const runs = gh('run', 'list', '--workflow', 'agent.yml', '-L', '200', '--json', 'databaseId,displayTitle,url')
    .filter((r) => /^(backend-developer|frontend-developer|solver-engineer|test-writer|docs-keeper) · issue \d+ · PR - · start/.test(r.displayTitle))
    .slice(0, count);
  const results = [];
  for (const run of runs) {
    const issue = run.displayTitle.match(/issue (\d+)/)[1];
    const job = gh('api', `repos/{owner}/{repo}/actions/runs/${run.databaseId}/jobs`).jobs[0];
    const [pr] = gh('pr', 'list', '--state', 'all', '--search', `head:feature/${issue}-`, '--json', 'number');
    const commits = pr ? gh('api', `repos/{owner}/{repo}/pulls/${pr.number}/commits`).map((c) => c.commit.committer.date) : [];
    const seconds = firstChange(job.started_at, commits);
    results.push(seconds);
    console.log(`${run.url}  issue ${issue}  ${seconds === null ? 'no change' : `${seconds} s`}`);
  }
  console.log(`median ${median(results)} s over ${results.length} runs`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(Number(process.argv[2] ?? 5));
