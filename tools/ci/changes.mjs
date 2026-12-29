// Chooses the jobs of a pull request from its changed files (#99). Each slow job lists only the
// paths that cannot affect it; any other file, a file nobody thought of included, runs the job.
// Jobs under a minute always run. Outside a pull request (main, manual runs) everything runs.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { UNRELATED } from './paths.mjs';
import { fingerprint, passedBefore } from './reuse.mjs';

/** The jobs whose `if:` reads the output of the `changes` job. */
export const FILTERED = ['backend', 'container', 'monitoring', 'e2e', 'mutation'];

/**
 * @param {string[]} files changed paths, relative to the repository root
 * @returns {Record<string, boolean>} per filtered job: must it run
 */
export function choose(files) {
  return Object.fromEntries(
    FILTERED.map((job) => [job, files.some((f) => !UNRELATED[job].some((re) => re.test(f)))]),
  );
}

/**
 * The job `alerts` (#317) runs `promtool` on the alert rules; it is the only job that runs when listed files
 * change, not unless they are unrelated: the rules, the configuration of Prometheus and the workflow itself.
 */
export const ALERT_FILES = [/^monitoring\/prometheus\//, /^\.github\/workflows\/ci\.yml$/];

/** @param {string[]} files @returns {boolean} must the job `alerts` run */
export const alertsChanged = (files) => files.some((f) => ALERT_FILES.some((re) => re.test(f)));

/** Everything runs: on main, on manual runs, and when the changed files are unknown. */
export const ALL = Object.fromEntries(FILTERED.map((job) => [job, true]));

/**
 * The filtered jobs of a run. Only a pull request leaves jobs out, and never when its list of files is
 * empty: that is unexpected, so everything runs instead of nothing.
 * @param {string} event name of the event that started the run
 * @param {string[]} files changed paths; empty when unknown
 */
export const chosenFor = (event, files) => (event === 'pull_request' && files.length ? choose(files) : ALL);

if (import.meta.url === `file://${process.argv[1]}`) {
  const { EVENT, BASE, GITHUB_OUTPUT } = process.env;
  let files = [];
  if (EVENT === 'pull_request' && BASE) {
    files = execFileSync('git', ['diff', '--name-only', BASE, 'HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    console.log(files.join('\n'));
  }
  let chosen = chosenFor(EVENT, files);
  const alerts = files.length ? alertsChanged(files) : true;
  // The same files have passed the mutation tests before: their result stands (reuse.mjs).
  let print = '';
  if (chosen.mutation) {
    const tree = execFileSync('git', ['ls-tree', '-r', 'HEAD'], { encoding: 'utf8', maxBuffer: 1e8 });
    print = fingerprint(tree, readFileSync('.github/workflows/ci.yml', 'utf8'));
    if (await passedBefore(print, { repository: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN })) {
      console.log(`The mutation tests have passed with exactly these files: ${print}`);
      chosen = { ...chosen, mutation: false };
    }
  }
  const lines = [...Object.entries(chosen).map(([job, run]) => `${job}=${run}`), `alerts=${alerts}`, `mutation-inputs=${print}`];
  console.log(lines.join('\n'));
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}
