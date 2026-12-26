// Did the quick check (tools/workspace/check.mjs) pass on the work that is handed in? Read by finish.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

export const RESULT_FILE = '.run/check.json';

/**
 * The decision on a build that says `done: true`. `record` is the content of .run/check.json (or null),
 * `head` the tree of the last commit. Returns { finished, note }: unfinished work gets the reason as a note;
 * a check that could not run hands the work in and names why.
 */
export function quickCheckDecision(record, head) {
  const how = '`node tools/workspace/check.mjs`';
  if (!record) {
    return { finished: false, note: `**Not finished: the quick check did not run.** Run ${how} on the last commit before \`done: true\`.` };
  }
  if (!head || record.tree !== head) {
    return {
      finished: false,
      note: `**Not finished: the quick check ran on older files** (commit ${String(record.commit ?? '?').slice(0, 7)}), not on the last commit. Run ${how} again after the last change.`,
    };
  }
  if (record.state === 'passed') return { finished: true, note: null };
  if (record.state === 'unable') {
    return { finished: true, note: `**Handed in without a complete quick check: it could not run.** ${record.reason ?? 'No reason given.'} CI runs the checks.` };
  }
  return { finished: false, note: `**Not finished: the quick check failed on the last commit:** ${record.reason ?? record.state}. Fix it and run ${how} again.` };
}

/** The record of the workspace, or null when there is none or it cannot be read. */
export function readRecord(file = RESULT_FILE) {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
}

/** The tree of the last commit, or null outside a repository. */
export function headTree() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}
