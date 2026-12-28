// The merge train: approved PRs are merged into one branch, tested there together once, and then all land in main.
// Testing them one after the other took half an hour each, and the waiting PRs held the files other tickets need (#368).
// The train is a draft PR from `landing/*`; its text names the PRs and the commits that were tested.

export const TRAIN_BRANCH = 'landing/';
/** More would mostly mean that one bad PR stops many good ones. */
const LONGEST_TRAIN = 8;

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
 * @param {{ number, sha, behind, issue }[]} approved green and reviewed, oldest first
 * @param {{ number, branch, members: { number, sha }[], checks, onMain: boolean } | null} train the open one; `onMain`: it
 *   still contains the newest main
 * @param {boolean} testing an approved PR is being tested alone on the newest main at the moment
 * @returns {object[]} actions for run.mjs
 */
export function decideLanding(approved, train, testing) {
  const find = (m) => approved.find((a) => a.number === m.number && a.sha === m.sha);
  if (train) {
    const { number, branch, members } = train;
    // Another commit in main or in one of its PRs: what was tested is not what would be merged.
    if (!members.length || !train.onMain || !members.every(find)) return [{ type: 'drop-train', pr: number, branch }];
    if (train.checks === 'pending') return [];
    if (train.checks === 'success') {
      return [{ type: 'merge-train', pr: number, branch, members: members.map((m) => ({ ...m, issue: find(m).issue })) }];
    }
    // They do not work together, or one of them does not work with the newest main. The oldest is tested alone: it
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
