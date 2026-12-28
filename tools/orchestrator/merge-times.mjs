// How long approved PRs wait to be merged (#368): from the last approving review to the merge, per PR and as a median.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/merge-times.mjs [count] [--until ISO] [--json]
//   count: the newest merged PRs of the agents (20 by default); --until: only those merged before that time, for the
//   numbers before a change of merging.
import { pathToFileURL } from 'node:url';

const REVIEW = 'agent-review/';

/**
 * When the PR was approved: the newest successful review status of its commits. A PR is approved once its last review
 * passed; its checks were green before the reviews started. Null without any review.
 * @param {{ context: string, state: string, created_at: string }[]} statuses of all its commits
 */
export function approvedAt(statuses) {
  const times = statuses.filter((s) => s.context.startsWith(REVIEW) && s.state === 'success').map((s) => Date.parse(s.created_at));
  return times.length ? Math.max(...times) : null;
}

export function median(values) {
  const sorted = values.filter(Number.isFinite).toSorted((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Minutes from approval to merge per PR, and their median. A PR merged without reviews by the agents has none. */
export function waitingTimes(prs) {
  const rows = prs.map(({ number, mergedAt, statuses }) => {
    const approved = approvedAt(statuses);
    const minutes = approved === null ? null : Math.max(0, Math.round((Date.parse(mergedAt) - approved) / 60_000));
    return { number, mergedAt, minutes };
  });
  return { rows, median: median(rows.map((r) => r.minutes).filter((m) => m !== null)) };
}

export function format({ rows, median: middle }) {
  return [
    '| PR | merged | approval to merge (min) |', '|---|---|---|',
    ...rows.map((r) => `| #${r.number} | ${r.mergedAt} | ${r.minutes ?? 'no review'} |`),
    '', `Median: ${middle ?? 'none'} minutes over ${rows.filter((r) => r.minutes !== null).length} PRs`,
  ].join('\n');
}

async function main() {
  const { all, api } = await import('./gh.mjs');
  const args = process.argv.slice(2);
  const count = Number(args.find((a) => /^\d+$/.test(a))) || 20;
  const untilAt = args.indexOf('--until');
  const until = untilAt >= 0 ? Date.parse(args[untilAt + 1]) : Infinity;
  const merged = [];
  for (let page = 1; merged.length < count && page <= 10; page++) {
    const pulls = await api(`/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
    merged.push(...pulls.filter((p) => p.merged_at && Date.parse(p.merged_at) < until && p.head.ref.startsWith('feature/')));
    if (pulls.length < 100) break;
  }
  const newest = merged.sort((a, b) => Date.parse(b.merged_at) - Date.parse(a.merged_at)).slice(0, count);
  const prs = [];
  for (const p of newest) {
    const commits = (await all(`/{repo}/pulls/${p.number}/commits`)).slice(-10);
    const statuses = (await Promise.all(commits.map((c) => all(`/{repo}/commits/${c.sha}/statuses`)))).flat();
    prs.push({ number: p.number, mergedAt: p.merged_at, statuses });
  }
  const result = waitingTimes(prs);
  console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
