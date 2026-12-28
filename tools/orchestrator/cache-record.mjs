// A daily record of the total of the caches of GitHub Actions (#348), in a marked comment on #328, so that
// it can be shown later that the cleaning of caches.mjs keeps them below 8 GB on main. Step summaries of old
// runs cannot be read through the API, a comment stays. One line per day: when caches.yml runs several times
// a day, the line of the day keeps the highest total, so that a day above the limit is never hidden by a
// later, smaller reading. A failure only warns.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/cache-record.mjs [--dry-run]
import { all, api } from './gh.mjs';

export const ISSUE = 328;
export const MARKER = '<!-- cache-usage-record -->';
/** 8 GB as the ticket counts them: 8 × 2^30 bytes. */
export const LIMIT_BYTES = 8 * 2 ** 30;
/** The author of the comment: caches.yml runs this with the job token, not with the token of the agent App (#465). */
const BOT = 'github-actions[bot]';

const HEAD = [
  MARKER,
  '## Total of the caches, once a day (#348)',
  '',
  'Read from `GET /repos/{owner}/{repo}/actions/cache/usage` after each cleaning of `caches.yml`; the line of a day keeps its highest total. '
    + `The limit is 8 GB (${LIMIT_BYTES} bytes); GitHub removes the oldest caches above 10 GB.`,
  '',
  '| Date (UTC) | Bytes | GB | Caches | Below 8 GB |',
  '|---|---:|---:|---:|---|',
];

const ROW = /^\| (\d{4}-\d{2}-\d{2}) \| (\d+) \| [^|]+ \| (\d+) \| [^|]+ \|$/;

/** One line of the record. */
export function line(date, bytes, count) {
  return `| ${date} | ${bytes} | ${(bytes / 2 ** 30).toFixed(2)} | ${count} | ${bytes < LIMIT_BYTES ? 'yes' : '**no**'} |`;
}

/** The days in a record, oldest first. */
export function days(body = '') {
  return body.split('\n').map((l) => l.match(ROW)).filter(Boolean)
    .map(([, date, bytes, count]) => ({ date, bytes: Number(bytes), count: Number(count) }));
}

/**
 * The record with the reading of `now` (a Date) added: a new day adds a line, the same day again keeps the
 * higher of the two totals. `body` is the old record or empty.
 */
export function update(body, now, bytes, count) {
  const date = now.toISOString().slice(0, 10);
  const byDate = new Map(days(body).map((d) => [d.date, d]));
  const old = byDate.get(date);
  if (!old || bytes > old.bytes) byDate.set(date, { date, bytes, count });
  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => line(d.date, d.bytes, d.count));
  return [...HEAD, ...rows].join('\n') + '\n';
}

/**
 * Whether this run may write the record: only in GitHub Actions on main (a dispatch on main, or a pull request
 * into main that closed, for which caches.yml checks out main) and never with `--dry-run`. A local run or a
 * dispatch on another branch writes nothing.
 */
export function mayRecord(argv = process.argv, env = process.env) {
  if (argv.includes('--dry-run') || env.GITHUB_ACTIONS !== 'true') return false;
  return env.GITHUB_REF === 'refs/heads/main' || (env.GITHUB_EVENT_NAME === 'pull_request' && env.GITHUB_BASE_REF === 'main');
}

/** Reads the usage and writes it into the marked comment on #328, creating the comment the first time. */
export async function record(now = new Date(), log = console.log) {
  try {
    const usage = await api('/{repo}/actions/cache/usage');
    const comments = await all(`/{repo}/issues/${ISSUE}/comments`);
    const mine = comments.find((c) => c.user?.login === BOT && c.body?.startsWith(MARKER));
    const body = update(mine?.body ?? '', now, usage.active_caches_size_in_bytes, usage.active_caches_count);
    if (mine) await api(`/{repo}/issues/comments/${mine.id}`, { method: 'PATCH', body: { body } });
    else await api(`/{repo}/issues/${ISSUE}/comments`, { method: 'POST', body: { body } });
    log(`Recorded ${usage.active_caches_size_in_bytes} bytes in ${usage.active_caches_count} caches on #${ISSUE}`);
  } catch (error) {
    log(`::warning::Recording the total of the caches failed: ${error.message}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (mayRecord()) await record();
  else console.log('The record of #348 is written only from main, not with --dry-run');
}
