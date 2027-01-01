// Keeps the caches of GitHub Actions below their limit (#328). GitHub removes the oldest caches above 10 GB,
// and when that is the Maven cache of main, jobs download from Maven Central, which answers HTTP 429.
// Removes the caches of closed pull requests and the old generations on main, then writes the total
// into the summary of the run. A failure only warns: the cleaning must never block anything.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/caches.mjs [--dry-run]
import { appendFileSync } from 'node:fs';
import { all, api } from './gh.mjs';

const HOUR = 3_600_000;
const GB = 1e9;
/** Above this the summary warns; GitHub starts removing at 10 GB. */
export const WARN_BYTES = 8 * GB;
/** An older generation that is still read within this time serves another lock file or branch, so it stays. */
export const IN_USE_HOURS = 24;
/** An older generation that nothing read since the newest appeared still gets this time, for jobs that already started. */
export const SUPERSEDED_HOURS = 2;
export const MAIN = 'refs/heads/main';

/**
 * The purpose of a cache: its key without what changes from one generation to the next, that is the hash of
 * the lock files, the commit and run of CodeQL, the date of the Trivy database and versions.
 * `setup-java-Linux-x64-maven-<hash>` and `setup-java-Linux-x64-maven-wrapper-<hash>` are two purposes.
 */
export function purposeOf(key) {
  return key
    .replace(/-[0-9a-f]{40}-\d+-\d+$/, '') // CodeQL overlay base: commit, run and attempt
    .replace(/-[0-9a-f]{32,}/g, '') // hash of lock files or of a script
    .replace(/-\d{4}-\d{2}-\d{2}$/, '') // date of the Trivy database
    .replace(/-v?\d+(\.\d+)+/g, ''); // version of a tool
}

const pullOf = (ref) => Number(ref.match(/^refs\/pull\/(\d+)\//)?.[1] ?? NaN);
/** What a job finds a cache by: its key and its version, a hash of the paths and the compression (#977). */
const identity = (c) => `${c.key} ${c.version}`;
const time = (iso) => new Date(iso).getTime();

/**
 * Which caches to remove, each with its reason. `caches` as the API lists them, `open` the numbers of the
 * open pull requests, `now` in milliseconds.
 * - A cache of a pull request that is no longer open goes.
 * - A cache of an open pull request goes when main keeps one with the same key and version: the jobs of the pull
 *   request find that one too (#396). Each pull request saves its own copy when main has none yet.
 * - On main the newest cache of each purpose always stays. An older one goes once nothing has read it since
 *   the newest appeared and for two hours, or nothing has read it for a day.
 * Caches of other branches and tags stay.
 */
export function choose(caches, open, now) {
  const remove = [];
  const openPulls = [];
  const openSet = new Set(open);
  for (const c of caches) {
    const pr = pullOf(c.ref);
    if (!Number.isInteger(pr)) continue;
    if (openSet.has(pr)) openPulls.push(c);
    else remove.push({ ...c, reason: `pull request #${pr} is closed` });
  }
  const onMain = caches.filter((c) => c.ref === MAIN);
  const newest = new Map();
  for (const c of onMain) {
    const purpose = purposeOf(c.key);
    const best = newest.get(purpose);
    if (!best || time(c.created_at) > time(best.created_at) || (time(c.created_at) === time(best.created_at) && c.id > best.id)) {
      newest.set(purpose, c);
    }
  }
  for (const c of onMain) {
    const best = newest.get(purposeOf(c.key));
    if (best === c) continue;
    const read = time(c.last_accessed_at);
    if (read <= time(best.created_at) && now - read > SUPERSEDED_HOURS * HOUR) remove.push({ ...c, reason: `${best.key} is newer and nothing read this one since` });
    else if (now - read > IN_USE_HOURS * HOUR) remove.push({ ...c, reason: `${best.key} is newer and nothing read this one for ${IN_USE_HOURS} hours` });
  }
  const gone = new Set(remove.map((c) => c.id));
  const kept = new Set(onMain.filter((c) => !gone.has(c.id)).map(identity));
  for (const c of openPulls) if (kept.has(identity(c))) remove.push({ ...c, reason: 'main has the same cache' });
  return remove;
}

const size = (bytes) => `${(bytes / GB).toFixed(2)} GB`;
const sum = (list) => list.reduce((s, c) => s + c.size_in_bytes, 0);

/** The summary in Markdown: the total before and after, and the share of main and of pull requests. */
export function summary(caches, removed) {
  const gone = new Set(removed.map((c) => c.id));
  const left = caches.filter((c) => !gone.has(c.id));
  const total = sum(left);
  const lines = [
    '## Caches of GitHub Actions',
    '',
    `${total >= WARN_BYTES ? '**Above the limit of 8 GB:** ' : ''}${size(total)} in ${left.length} caches `
      + `(before the cleaning ${size(sum(caches))} in ${caches.length}; GitHub removes the oldest above 10 GB).`,
    '',
    '| Branch | Caches | Size |',
    '|---|---:|---:|',
  ];
  const groups = new Map();
  for (const c of left) {
    const group = c.ref === MAIN ? 'main' : Number.isInteger(pullOf(c.ref)) ? 'pull requests' : 'other';
    const g = groups.get(group) ?? { count: 0, bytes: 0 };
    groups.set(group, { count: g.count + 1, bytes: g.bytes + c.size_in_bytes });
  }
  for (const [group, g] of groups) lines.push(`| ${group} | ${g.count} | ${size(g.bytes)} |`);
  lines.push('', `Removed ${removed.length} caches with ${size(sum(removed))}.`);
  return { text: lines.join('\n') + '\n', total };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const caches = await all('/{repo}/actions/caches', 'actions_caches');
  const open = (await all('/{repo}/pulls?state=open')).map((p) => p.number);
  const chosen = choose(caches, open, Date.now());
  const removed = [];
  for (const c of chosen) {
    console.log(`${dryRun ? 'Would remove' : 'Removing'} ${c.key} (${c.ref}, ${size(c.size_in_bytes)}): ${c.reason}`);
    if (dryRun) continue;
    try {
      await api(`/{repo}/actions/caches/${c.id}`, { method: 'DELETE', allow: [404] });
      removed.push(c);
    } catch (error) {
      console.log(`::warning::Could not remove ${c.key}: ${error.message}`);
    }
  }
  report(summary(caches, dryRun ? chosen : removed));
}

/** Writes the summary into the log and, in a run of GitHub Actions, into the summary of the run; warns above 8 GB. */
export function report({ text, total }, log = console.log, file = process.env.GITHUB_STEP_SUMMARY) {
  log(text);
  if (file) appendFileSync(file, text);
  if (total >= WARN_BYTES) log(`::warning::The caches hold ${size(total)}, more than 8 GB`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Never fails the job: a cleaning that did not work is reported, and the next one tries again.
  // The daily record on #328 (#348) is the next step of caches.yml, cache-record.mjs, with another token.
  main().catch((error) => console.log(`::warning::Cleaning the caches failed: ${error.message}`));
}
