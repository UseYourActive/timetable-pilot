// The mutation tests use two thirds of the machine time of CI. Their result depends only on the files they read, so a
// run whose files are exactly those of a run that passed does not repeat them (docs/agents/README.md). The fingerprint
// of these files is the name of an artifact that the `mutation` job uploads after its last check. Whatever is unknown
// (another file, no answer from GitHub) runs the tests, and the nightly always runs all of them.
import { createHash } from 'node:crypto';
import { UNRELATED } from './paths.mjs';

const CI = '.github/workflows/ci.yml';
/** The jobs of ci.yml whose text decides what is tested and what counts as passed. */
const JOBS = ['changes', 'mutation-shard', 'mutation'];
/** Files that Maven, the shards and the score never read, besides those that leave the job out already. */
const NOT_READ = [
  ...UNRELATED.mutation, /^\.gitignore$/, /^\.env\.example$/, /^deploy\//, /^monitoring\//,
  /^tools\/ci\/(?!(changes|paths|reuse|mutation-score)\.mjs$|maven-plugins\.sh$)/,
];

/** The text of the jobs above, and everything before the first job. */
export function relevantCi(yaml) {
  const [head, ...rest] = yaml.replaceAll('\r\n', '\n').split(/^jobs:\s*$/m);
  const blocks = rest.join('jobs:\n').split(/^(?= {2}[\w-]+:\s*$)/m);
  const named = JOBS.map((job) => blocks.find((b) => new RegExp(`^ {2}${job}:\\s*\\n`).test(b)));
  if (named.some((b) => !b)) throw new Error('ci.yml: a job of the mutation tests is missing');
  return [head, ...named].join('\n');
}

/**
 * @param {string} tree output of `git ls-tree -r HEAD`: mode, type and hash of the content, a tab, the path
 * @param {string} ci text of ci.yml
 */
export function fingerprint(tree, ci) {
  const read = tree.split('\n').filter(Boolean).filter((line) => {
    const path = line.slice(line.indexOf('\t') + 1);
    return path !== CI && !NOT_READ.some((re) => re.test(path));
  });
  if (!read.length) throw new Error('No files');
  return createHash('sha256').update([...read.sort(), relevantCi(ci)].join('\n')).digest('hex').slice(0, 40);
}

export const markerOf = (print) => `mutation-passed-${print}`;

/** Whether a run of this repository, not of a fork, has passed with this fingerprint. */
export function passed(artifacts, print) {
  return artifacts.some((a) => a.name === markerOf(print) && !a.expired
    && a.workflow_run?.head_repository_id && a.workflow_run.head_repository_id === a.workflow_run.repository_id);
}

/** Asks GitHub; every problem counts as "not passed". */
export async function passedBefore(print, { repository, token, get = fetch }) {
  try {
    const response = await get(`https://api.github.com/repos/${repository}/actions/artifacts?per_page=100&name=${markerOf(print)}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000),
    });
    return response.ok && passed((await response.json()).artifacts ?? [], print);
  } catch {
    return false;
  }
}
