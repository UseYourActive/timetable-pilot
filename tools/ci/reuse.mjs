// Some checks of CI take many machine minutes, and their result depends only on the files they read. A run whose files
// are exactly those of a run that passed does not repeat them (docs/agents/README.md). The fingerprint of these files
// is the name of an artifact that the check uploads after its last step. Whatever is unknown (another file, no answer
// from GitHub) runs the check. Called by changes.mjs for the checks of ci.yml (REUSED), and by a workflow of its own for others:
//   node tools/ci/reuse.mjs server-install    writes `inputs` (the fingerprint) and `passed` to GITHUB_OUTPUT
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { UNRELATED } from './paths.mjs';

/**
 * @typedef {object} Check
 * @property {string} name start of the name of its marker
 * @property {string} title for the log
 * @property {string} workflow the file whose text decides what is checked and what counts as passed
 * @property {string[]} [jobs] the jobs of the workflow that count, with everything before the first job; without it all of it
 * @property {boolean} [always] a manual run, and with it the nightly, runs the check whatever its marker says
 * @property {RegExp[]} notRead files the check never reads; any other file counts, one that nobody thought of included
 */

/** @type {Check} The nightly runs always run all of them. */
export const MUTATION = {
  name: 'mutation',
  title: 'The mutation tests',
  workflow: '.github/workflows/ci.yml',
  jobs: ['changes', 'mutation-shard', 'mutation'],
  // Files that Maven, the shards and the score never read, besides those that leave the job out already.
  notRead: [
    ...UNRELATED.mutation, /^\.gitignore$/, /^\.env\.example$/, /^deploy\//, /^monitoring\//,
    /^tools\/ci\/(?!(changes|paths|reuse|mutation-score)\.mjs$|maven-plugins\.sh$)/,
  ],
};

/** @returns {Check} a job of ci.yml that starts the whole stack; paths.mjs lists what it never reads */
const stackJob = (name, title) => ({
  name, title, workflow: '.github/workflows/ci.yml', jobs: ['changes', name], always: true, notRead: UNRELATED[name],
});
export const CONTAINER = stackJob('container', 'The checks of the container images');
export const MONITORING = stackJob('monitoring', 'The monitoring checks');
export const E2E = stackJob('e2e', 'The browser tests');
export const DESIGN = stackJob('design', 'The design scan');

/** The checks of ci.yml that changes.mjs leaves out when they have passed; each has the name of its output. */
export const REUSED = [CONTAINER, MONITORING, E2E, DESIGN, MUTATION];

/**
 * @type {Check} The job builds the images from the source code, so the server modules and the client count. A manual
 * run always runs it.
 */
export const SERVER_INSTALL = {
  name: 'server-install',
  title: 'The server installation test',
  workflow: '.github/workflows/server-install.yml',
  notRead: [
    /^(docs|thesis|site|agents|\.agent|scripts)\//, /^[^/]+\.md$/, /^LICENSE$/, /^\.gitignore$/, /^\.env\.example$/,
    /^\.github\/(?!scripts\/)/, /^tools\/(?!ci\/((paths|reuse)\.mjs|maven-plugins\.sh)$)/,
  ],
};

/** The text of the workflow that counts: the jobs of the check and everything before the first job, or all of it. */
export function relevantText({ workflow, jobs }, yaml) {
  const text = yaml.replaceAll('\r\n', '\n');
  if (!jobs) return text;
  const [head, ...rest] = text.split(/^jobs:\s*$/m);
  const blocks = rest.join('jobs:\n').split(/^(?= {2}[\w-]+:\s*$)/m);
  const named = jobs.map((job) => blocks.find((b) => new RegExp(`^ {2}${job}:\\s*\\n`).test(b)));
  if (named.some((b) => !b)) throw new Error(`${workflow}: a job of the check is missing`);
  return [head, ...named].join('\n');
}

/**
 * @param {Check} check
 * @param {string} tree output of `git ls-tree -r HEAD`: mode, type and hash of the content, a tab, the path
 * @param {string} yaml text of the workflow of the check
 */
export function fingerprint(check, tree, yaml) {
  const read = tree.split('\n').filter(Boolean).filter((line) => {
    const path = line.slice(line.indexOf('\t') + 1);
    return path !== check.workflow && !check.notRead.some((re) => re.test(path));
  });
  if (!read.length) throw new Error('No files');
  return createHash('sha256').update([...read.sort(), relevantText(check, yaml)].join('\n')).digest('hex').slice(0, 40);
}

/** The files of HEAD. Without quotePath=false git puts names with Cyrillic letters in quotes, and no pattern fits them. */
export const treeOfHead = () => execFileSync('git', ['-c', 'core.quotePath=false', 'ls-tree', '-r', '--full-tree', 'HEAD'], { encoding: 'utf8', maxBuffer: 1e8 });

/** The fingerprint of the checked out commit. */
export const fingerprintOfHead = (check) => fingerprint(check, treeOfHead(), readFileSync(new URL(`../../${check.workflow}`, import.meta.url), 'utf8'));

export const markerOf = (check, print) => `${check.name}-passed-${print}`;

/** Whether a run of this repository, not of a fork, has passed with this fingerprint. */
export function passed(check, artifacts, print) {
  return artifacts.some((a) => a.name === markerOf(check, print) && !a.expired
    && a.workflow_run?.head_repository_id && a.workflow_run.head_repository_id === a.workflow_run.repository_id);
}

/** Asks GitHub; every problem counts as "not passed". */
export async function passedBefore(check, print, { repository, token, get = fetch }) {
  try {
    const response = await get(`https://api.github.com/repos/${repository}/actions/artifacts?per_page=100&name=${markerOf(check, print)}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000),
    });
    return response.ok && passed(check, (await response.json()).artifacts ?? [], print);
  } catch {
    return false;
  }
}

/**
 * Leaves out the chosen checks of ci.yml that have passed with the same files.
 * @param {string} event name of the event that started the run
 * @param {Record<string, boolean>} chosen per job: must it run (changes.mjs)
 * @param {{printOf?: (check: Check) => string, hasPassed: (check: Check, print: string) => Promise<boolean>}} ask
 * @returns {Promise<{chosen: Record<string, boolean>, prints: Record<string, string>}>} the fingerprint of a check that
 *   was not chosen is empty
 */
export async function leaveOut(event, chosen, { printOf = fingerprintOfHead, hasPassed }) {
  const result = { ...chosen };
  const prints = {};
  await Promise.all(REUSED.map(async (check) => {
    prints[check.name] = chosen[check.name] ? printOf(check) : '';
    if (!chosen[check.name] || (check.always && event === 'workflow_dispatch')) return;
    if (await hasPassed(check, prints[check.name])) result[check.name] = false;
  }));
  return { chosen: result, prints };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = [SERVER_INSTALL].find((c) => c.name === process.argv[2]);
  if (!check) throw new Error(`Unknown check: ${process.argv[2]}`);
  const { GITHUB_REPOSITORY, GH_TOKEN, GITHUB_OUTPUT } = process.env;
  const print = fingerprintOfHead(check);
  const before = await passedBefore(check, print, { repository: GITHUB_REPOSITORY, token: GH_TOKEN });
  console.log(`${check.title} ${before ? 'has passed' : 'has not passed yet'} with exactly these files: ${print}`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `inputs=${print}\npassed=${before}\n`);
}
