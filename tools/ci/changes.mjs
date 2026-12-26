// Chooses the jobs of a pull request from its changed files (#99). Each slow job lists only the
// paths that cannot affect it; any other file, a file nobody thought of included, runs the job.
// Jobs under a minute always run. Outside a pull request (main, manual runs) everything runs.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

/** The jobs whose `if:` reads the output of the `changes` job. */
export const FILTERED = ['backend', 'container', 'mutation'];

// Files no Maven module, image or smoke check reads.
const PAPERWORK = [
  /^docs\//,
  /^thesis\//,
  /^site\//,
  /^agents\//,
  /^\.agent\//,
  /^[^/]+\.md$/,
  /^LICENSE$/,
  /^\.github\/(?!workflows\/ci\.yml$)/,
  /^tools\/(?!ci\/)/,
];

const UNRELATED = {
  // The backend job also runs the client's coverage for the analysis, so frontend/ counts.
  backend: [...PAPERWORK, /^scripts\//, /^compose[^/]*\.ya?ml$/, /^keycloak\//, /^timetable-it\//],
  container: PAPERWORK,
  // PIT mutates the control code of timetable-app only, tested by the modules of its command.
  mutation: [...PAPERWORK, /^frontend\//, /^scripts\//, /^compose[^/]*\.ya?ml$/, /^keycloak\//, /^timetable-(it|auth)\//],
};

/**
 * @param {string[]} files changed paths, relative to the repository root
 * @returns {Record<string, boolean>} per filtered job: must it run
 */
export function choose(files) {
  return Object.fromEntries(
    FILTERED.map((job) => [job, files.some((f) => !UNRELATED[job].some((re) => re.test(f)))]),
  );
}

/** Everything runs: on main, on manual runs, and when the changed files are unknown. */
export const ALL = Object.fromEntries(FILTERED.map((job) => [job, true]));

if (import.meta.url === `file://${process.argv[1]}`) {
  const { EVENT, BASE, GITHUB_OUTPUT } = process.env;
  let chosen = ALL;
  if (EVENT === 'pull_request' && BASE) {
    const files = execFileSync('git', ['diff', '--name-only', BASE, 'HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    // An empty diff is unexpected; run everything instead of nothing.
    if (files.length) chosen = choose(files);
    console.log(files.join('\n'));
  }
  const lines = Object.entries(chosen).map(([job, run]) => `${job}=${run}`);
  console.log(lines.join('\n'));
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}
