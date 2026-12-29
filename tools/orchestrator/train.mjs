// The merge train: approved PRs are merged into one branch, tested there together once, and then all land in main.
// Testing them one after the other took half an hour each, and the waiting PRs held the files other tickets need (#368).
// The train is a draft PR from `landing/*`; its text names the PRs and the commits that were tested.

export const TRAIN_BRANCH = 'landing/';
/** More would mostly mean that one bad PR stops many good ones. */
const LONGEST_TRAIN = 8;

/** Whether the newest finished run of CI on main (a workflow run of GitHub, or none) leaves main red. */
export function mainIsRed(run) {
  return ['failure', 'timed_out', 'startup_failure'].includes(run?.conclusion);
}

/** The text of the train's PR. It must not contain a word like "Closes", because the train itself is never merged. */
export function trainText(members) {
  return `These approved pull requests are tested together and then merged one by one. This pull request itself is never merged.\n\n${
    members.map((m) => `- #${m.number} at ${m.sha}`).join('\n')}\n`;
}

/** The PRs of a train and their tested commits, from its text. */
export function trainMembers(text) {
  return [...(text ?? '').matchAll(/^- #(\d+) at ([0-9a-f]{40})\s*$/gm)].map((m) => ({ number: Number(m[1]), sha: m[2] }));
}

/**
 * What happens with the approved PRs.
 * @param {{ number, sha, behind, issue, repairs }[]} approved green and reviewed, in the order of decide.mjs: the one that holds
 *   the most waiting tickets before the others; `repairs`: its ticket is the one that makes a red main green again
 * @param {{ number, branch, members: { number, sha }[], checks, onMain: boolean } | null} train the open one; `onMain`: it
 *   still contains the newest main
 * @param {boolean} testing an approved PR is being tested alone on the newest main at the moment
 * @param {boolean} mainRed the newest finished run of CI on main failed
 * @returns {object[]} actions for run.mjs
 */
export function decideLanding(approved, train, testing, mainRed = false) {
  const find = (m) => approved.find((a) => a.number === m.number && a.sha === m.sha);
  // Another commit in main or in one of its PRs: what was tested is not what would be merged.
  const stale = train && (!train.members.length || !train.onMain || !train.members.every(find));
  if (stale) return [{ type: 'drop-train', pr: train.number, branch: train.branch }];
  if (mainRed) {
    // Nothing lands on a red main: a train would fail for main's fault and blame its first PR. The only exception is
    // the repair: a PR that already contains the newest main and is green on top of it makes main green again.
    // The PR of the repair ticket goes first, and is brought up to date when main has moved since.
    const own = approved.find((a) => a.repairs);
    if (own?.behind) return testing ? [] : [{ type: 'update-branch', pr: own.number }];
    const repair = own ?? approved.find((a) => !a.behind);
    return repair ? [{ type: 'merge', pr: repair.number, issue: repair.issue }] : [];
  }
  if (train) {
    const { number, branch, members } = train;
    if (train.checks === 'pending') return [];
    if (train.checks === 'success') {
      return [{ type: 'merge-train', pr: number, branch, members: members.map((m) => ({ ...m, issue: find(m).issue })) }];
    }
    // They do not work together, or one of them does not work with the newest main. The first is tested alone: it
    // lands or goes back to its builder. Its new commit ends this train, and the others get a new one.
    const first = find(members[0]);
    return first.behind ? [{ type: 'update-branch', pr: first.number }] : [{ type: 'merge', pr: first.number, issue: first.issue }];
  }
  if (testing || !approved.length) return [];
  const upToDate = approved.find((a) => !a.behind);
  if (upToDate) return [{ type: 'merge', pr: upToDate.number, issue: upToDate.issue }];
  if (approved.length === 1) return [{ type: 'update-branch', pr: approved[0].number }];
  return [{ type: 'start-train', members: approved.slice(0, LONGEST_TRAIN).map(({ number, sha }) => ({ number, sha })) }];
}
