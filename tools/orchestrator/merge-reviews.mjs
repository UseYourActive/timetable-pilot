// Whether the reviews of a commit still count after main was merged into it. This decides what lands without a new
// review, so everything that is unclear, incomplete or unreadable asks the reviewers again.
// run.mjs cannot be imported by a test (it would run), so the reading of GitHub is here and takes `api` and `all` (gh.mjs).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REGULAR = new Set(['100644', '100755']);

/** The files of a tree (`/git/trees/<commit>?recursive=1`), path to `{ mode, sha }`; null when GitHub cut the list. */
export function filesOf(tree) {
  if (tree?.truncated !== false || !Array.isArray(tree.tree)) return null;
  return new Map(tree.tree.filter((e) => e.type !== 'tree').map((e) => [e.path, { mode: e.mode, sha: e.sha }]));
}

const same = (a, b) => a?.mode === b?.mode && a?.sha === b?.sha;

/** The mode git gives a file whose mode one side changed, or both in the same way; null when they differ. */
function modeOf(base, reviewed, main) {
  if (reviewed === main || main === base) return reviewed;
  return reviewed === base ? main : null;
}

/**
 * Compares the files (`filesOf`) of the merge base, the reviewed commit, the merged commit of main and the merge.
 * Returns null when a file that at most one side changed is not exactly that side's version, or when a file both
 * sides changed cannot be a merged text; otherwise the files both changed, whose text `joinedText` must still check.
 */
export function mergeOnlyBringsMain({ base, reviewed, main, merged }) {
  const versions = [base, reviewed, main, merged];
  if (versions.some((v) => !v)) return null;
  const both = [];
  for (const path of new Set(versions.flatMap((v) => [...v.keys()]))) {
    const [b, r, m, j] = versions.map((v) => v.get(path));
    if (same(r, b)) {
      if (!same(j, m)) return null;
    } else if (same(m, b)) {
      if (!same(j, r)) return null;
    } else {
      if ([b, r, m, j].some((f) => !REGULAR.has(f?.mode))) return null; // missing, a symbolic link or a submodule
      if (j.mode !== modeOf(b.mode, r.mode, m.mode)) return null;
      both.push(path);
    }
  }
  return both;
}

/** Longer than any marker git writes itself, so that a text that shows a conflict is not taken for one. */
const MARKER = 40;
const marker = (char) => char.repeat(MARKER);

/**
 * What git makes of the changes of both sides to `base`, with the algorithm of `git merge`: the text, and how many
 * conflicts are in it. Our own merge accepted conflicts and moved lines (#816), so git itself decides. Throws when git fails.
 */
function gitMerge(base, ours, theirs, ...options) {
  const cwd = mkdtempSync(join(tmpdir(), 'merge-reviews-'));
  try {
    for (const [name, text] of Object.entries({ base, ours, theirs })) writeFileSync(join(cwd, name), text);
    const args = ['merge-file', '-p', '-q', '--diff-algorithm=histogram', `--marker-size=${MARKER}`, ...options,
      'ours', 'base', 'theirs'];
    const { status, stdout, stderr, error } = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 2 ** 30 });
    if (error) throw error;
    // The number of conflicts, at most 127; everything else is a failure
    if (status === null || status > 127) throw new Error(`git merge-file ended with ${status}: ${stderr}`);
    return { text: stdout, conflicts: status };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

/** The text git writes when it merges both sides without a conflict; null when there is one. */
export function mergeOf(base, ours, theirs) {
  const { text, conflicts } = gitMerge(base, ours, theirs);
  return conflicts === 0 ? text : null;
}

/** A conflict in the style diff3: the lines of ours, of the base and of theirs. */
const CONFLICT = new RegExp(`^${marker('<')} ours\n(.*?)^\\|{${MARKER}} base\n(.*?)^${marker('=')}\n(.*?)^${marker('>')} theirs\n`, 'gms');

/**
 * Whether `merged` is git's merge in which every conflict is two additions at the same place, solved by keeping both,
 * in either order and each in one piece. A conflict about a line of the base is none of these. So a rule can only
 * stand where git itself puts it: under another heading it would mean something else. `null` stands for a missing text.
 */
export function joinedLines({ base, reviewed, main, merged }) {
  const texts = [base, reviewed, main, merged];
  if (texts.some((t) => typeof t !== 'string' || '<|=>'.split('').some((c) => t.includes(marker(c))))) return false;
  // Git ends the last line of an addition for its marker, so a missing end of line would not be noticed
  if (texts.some((t) => t && !t.endsWith('\n'))) return false;
  const { text } = gitMerge(base, reviewed, main, '--diff3');
  let from = 0; // in git's text
  let at = 0; // in the merged text
  const next = (part) => {
    if (!merged.startsWith(part, at)) return false;
    at += part.length;
    return true;
  };
  for (const conflict of text.matchAll(CONFLICT)) {
    const [whole, ours, old, theirs] = conflict;
    if (old || !next(text.slice(from, conflict.index))) return false;
    if (!next(ours + theirs) && !next(theirs + ours)) return false;
    from = conflict.index + whole.length;
  }
  return next(text.slice(from)) && at === merged.length;
}

/**
 * A file changed on both sides was merged without a word of its own: it is what git writes without a conflict, or,
 * for Markdown with a conflict, both additions were kept (`joinedLines`). `null` stands for a missing or unreadable text.
 */
export function joinedText({ path, base, reviewed, main, merged }) {
  if ([base, reviewed, main, merged].some((t) => typeof t !== 'string')) return false;
  const text = mergeOf(base, reviewed, main);
  if (text !== null) return text === merged;
  return path.endsWith('.md') && joinedLines({ base, reviewed, main, merged });
}

/** The text of an answer of `/git/blobs/<sha>`; null when it is incomplete (`encoding: "none"`) or not a text. */
export function textOf(blob) {
  if (blob?.encoding !== 'base64' || typeof blob.content !== 'string') return null;
  const bytes = Buffer.from(blob.content, 'base64');
  if (bytes.length !== blob.size || bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Whether the merge of `main` into the commit `reviewed` brought nothing but main's changes. Throws when a request or git fails. */
export async function onlyBringsMain({ merge, reviewed, main }, api) {
  const compare = await api(`/{repo}/compare/${reviewed}...${main}`);
  if (!(compare.files?.length < 300)) return false; // GitHub lists at most 300
  const commits = [compare.merge_base_commit.sha, reviewed, main, merge];
  const trees = await Promise.all(commits.map((sha) => api(`/{repo}/git/trees/${sha}?recursive=1`)));
  const versions = trees.map(filesOf);
  const [base, ours, theirs, merged] = versions;
  const both = mergeOnlyBringsMain({ base, reviewed: ours, main: theirs, merged });
  if (!both) return false;
  for (const path of both) {
    const texts = await Promise.all(versions.map(async (v) => textOf(await api(`/{repo}/git/blobs/${v.get(path).sha}`))));
    if (!joinedText({ path, base: texts[0], reviewed: texts[1], main: texts[2], merged: texts[3] })) return false;
  }
  return true;
}

/** The verdicts of a builder's merge: with those of the commit before it when the merge brought only main's changes. */
async function withEarlier(sha, reviews, [reviewed, main], github, depth) {
  try {
    const earlier = await reviewsOf(reviewed, github, depth + 1);
    // Each request counts: nothing to keep, or each role has already judged the merge itself
    if (Object.keys(earlier).every((role) => role in reviews)) return reviews;
    if (!(await onMain(main, github.api)) || !(await onlyBringsMain({ merge: sha, reviewed, main }, github.api))) return reviews;
    return { ...earlier, ...reviews };
  } catch (error) { // one PR must not stop the others
    console.log(`::warning::Merge ${sha} not compared with main, so its reviewers are asked again: ${error.message}`);
    return reviews;
  }
}

const onMain = async (sha, api) => (await api(`/{repo}/compare/main...${sha}`)).ahead_by === 0;

/**
 * The verdict of each role on a commit. Bringing a branch up to date makes a new commit without reviews. When GitHub
 * itself merged main into the reviewed commit, or a builder did and added nothing, nothing in the PR changed, so the
 * verdicts of that commit still count, for at most 10 merges in a row.
 */
export async function reviewsOf(sha, github, depth = 0) {
  const { api, all } = github;
  const [statuses, commit] = await Promise.all([all(`/{repo}/commits/${sha}/statuses`), api(`/{repo}/commits/${sha}`)]);
  const reviews = {};
  for (const s of statuses.toReversed()) {
    if (s.context.startsWith('agent-review/')) reviews[s.context.slice('agent-review/'.length)] = s.state;
  }
  if (commit.parents.length !== 2 || depth === 10) return reviews;
  const parents = commit.parents.map((p) => p.sha);
  const byGitHub = commit.committer?.login === 'web-flow' && commit.commit.verification?.verified;
  if (!byGitHub) return withEarlier(sha, reviews, parents, github, depth);
  if (!(await onMain(parents[1], api))) return reviews;
  return { ...(await reviewsOf(parents[0], github, depth + 1)), ...reviews };
}
