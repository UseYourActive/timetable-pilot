// Chooses the jobs of a pull request from its changed files (#99). Each filtered job lists only the
// paths that cannot affect it; any other file, a file nobody thought of included, runs the job.
// `frontend`, `client-tests-*` and `backend-services` follow the choice of `backend` (ci.yml); jobs that ci.yml
// gives no `if:` on an output of `changes` always run. Outside a pull request (main, manual runs) every job is chosen.
// Of the chosen jobs, those that passed before with exactly the same files are left out (reuse.mjs).
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { UNRELATED } from './paths.mjs';
import { leaveOut, passedBefore, REUSED } from './reuse.mjs';

/** The jobs whose `if:` reads the output of the `changes` job. */
export const FILTERED = ['backend', 'container', 'monitoring', 'e2e', 'ui-speed', 'mutation'];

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
 * The job `alerts` (#317) runs `promtool` on the alert rules; like `design` it runs when listed files
 * change, not unless they are unrelated: the rules, the configuration of Prometheus and the workflow itself.
 */
export const ALERT_FILES = [/^monitoring\/prometheus\//, /^\.github\/workflows\/ci\.yml$/];

/** @param {string[]} files @returns {boolean} must the job `alerts` run */
export const alertsChanged = (files) => files.some((f) => ALERT_FILES.some((re) => re.test(f)));

/** The job `design` (#446) scans the rendered pages: when the client, the scan, the Node version or the workflow changes. */
export const DESIGN_FILES = [/^frontend\//, /^tools\/design\//, /^\.nvmrc$/, /^\.github\/workflows\/ci\.yml$/];

/** @param {string[]} files @returns {boolean} must the job `design` run */
export const designChanged = (files) => files.some((f) => DESIGN_FILES.some((re) => re.test(f)));

/**
 * The job `sonar-github` (#638) analyses `.github/` alone when `backend`, whose SonarQube analysis reads it too, is
 * left out. Never both: two analyses of one pull request replace each other, and on main, where `backend` always
 * runs, an analysis of the root project alone would replace the full one. So it is not in FILTERED or ALL.
 * @param {Record<string, boolean>} chosen the filtered jobs of the run (chosenFor)
 * @param {string[]} files changed paths; empty when unknown
 * @returns {boolean} must the job `sonar-github` run
 */
export const sonarGithub = (chosen, files) => !chosen.backend && files.some((f) => f.startsWith('.github/'));

/** Everything is chosen: on main, on manual runs, and when the changed files are unknown. */
export const ALL = Object.fromEntries(FILTERED.map((job) => [job, true]));

/**
 * The filtered jobs of a run. Only a pull request leaves jobs out, and never when its list of files is
 * empty: that is unexpected, so everything runs instead of nothing.
 * @param {string} event name of the event that started the run
 * @param {string[]} files changed paths; empty when unknown
 */
export const chosenFor = (event, files) => (event === 'pull_request' && files.length ? choose(files) : ALL);

/**
 * The changed files of a pull request, a moved file with its old and its new name (#737). Without -z git puts names
 * with Cyrillic letters in quotes, and without --no-renames it leaves out the old name of a moved file.
 * @param {string} base commit to compare HEAD with
 * @param {string} [cwd] folder of the repository
 * @returns {string[]} paths relative to the repository root
 */
export const changedFiles = (base, cwd) =>
  execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD'], { cwd, encoding: 'utf8' }).split('\0').filter(Boolean);

if (import.meta.url === `file://${process.argv[1]}`) {
  const { EVENT, BASE, GITHUB_OUTPUT } = process.env;
  let files = [];
  if (EVENT === 'pull_request' && BASE) {
    files = changedFiles(BASE);
    console.log(files.join('\n'));
  }
  // The same files have passed a check before: its result stands (reuse.mjs).
  const design = files.length ? designChanged(files) : true;
  const { chosen, prints } = await leaveOut(EVENT, { ...chosenFor(EVENT, files), design }, {
    hasPassed: (check, print) => passedBefore(check, print, { repository: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN }),
  });
  for (const { name, title } of REUSED) if (prints[name] && !chosen[name]) console.log(`${title} passed before with exactly these files: ${prints[name]}`);
  const alerts = files.length ? alertsChanged(files) : true;
  const lines = [...Object.entries(chosen).map(([job, run]) => `${job}=${run}`), `alerts=${alerts}`,
    `sonar-github=${sonarGithub(chosen, files)}`,
    ...Object.entries(prints).map(([name, print]) => `${name}-inputs=${print}`)];
  console.log(lines.join('\n'));
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}
