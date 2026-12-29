// Whether the reviews of a commit still count after main was merged into it. This decides what lands without a new
// review, so everything that is unclear, incomplete or unreadable asks the reviewers again.
// run.mjs cannot be imported by a test (it would run), so the reading of GitHub is here and takes `api` and `all` (gh.mjs).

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

/** Most cells of the table of common lines (40 MB); larger changes count as not merged by git. */
const CELLS = 10_000_000;

/** The changes from `a` to `b` as hunks `{ from, to, lines }`: lines `from`..`to` of `a` become `lines`. */
export function hunks(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const n = endA - start;
  const m = endB - start;
  if (n * m > CELLS) return null;
  // Longest common subsequence of the middle parts, from the end, so that the walk below goes forward.
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = a[start + i] === b[start + j]
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const result = [];
  let i = 0;
  let j = 0;
  let open = null;
  const close = () => { if (open) { result.push(open); open = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) { close(); i++; j++; continue; }
    open ??= { from: start + i, to: start + i, lines: [] };
    if (j < m && (i === n || table[i * width + j + 1] >= table[(i + 1) * width + j])) { open.lines.push(b[start + j]); j++; }
    else { i++; open.to = start + i; }
  }
  close();
  return result;
}

/** The hunks found from the end of the texts. Among equal lines they lie elsewhere than those of `hunks`. */
function hunksFromEnd(a, b) {
  return hunks(a.toReversed(), b.toReversed())
    ?.map((h) => ({ from: a.length - h.to, to: a.length - h.from, lines: h.lines.toReversed() })).reverse() ?? null;
}

/** The changes of both sides in the order of `base`, a change both made only once; null when a text is too long. */
function changesOf(find, a, b, c) {
  const mine = find(a, b);
  const other = find(a, c);
  if (!mine || !other) return null;
  const all = [...mine.map((h) => ({ ...h, side: 0 })), ...other.map((h) => ({ ...h, side: 1 }))]
    .sort((x, y) => x.from - y.from || x.to - y.to);
  return all.filter((h) => h.side === 0 || !mine.some((x) => x.from === h.from && x.to === h.to
    && x.lines.length === h.lines.length && x.lines.every((line, i) => line === h.lines[i])));
}

/** `base` with the changes applied; null when changes of both sides meet or touch, which is a conflict for git too. */
function applied(find, a, b, c) {
  const changes = changesOf(find, a, b, c);
  if (!changes) return null;
  const out = [];
  let at = 0;
  let last = null;
  for (const h of changes) {
    if (last && (h.side === last.side ? h.from < at : h.from <= at)) return null;
    out.push(...a.slice(at, h.from), ...h.lines);
    at = h.to;
    last = h;
  }
  return [...out, ...a.slice(at)].join('\n');
}

/**
 * The text git would write without a conflict: both sides' changes to `base` applied, or null when they meet.
 * Also null when equal lines in the text leave open where a change belongs, and that gives another result.
 */
export function mergeOf(base, ours, theirs) {
  const texts = [base, ours, theirs].map((t) => t.split('\n'));
  const text = applied(hunks, ...texts);
  return text !== null && text === applied(hunksFromEnd, ...texts) ? text : null;
}

/** Whether `merged` is `base` with all changes of both sides, where lines added at the same place stand in either order. */
function keepsBoth(find, a, b, c, merged) {
  const changes = changesOf(find, a, b, c);
  if (!changes) return false;
  let at = 0; // in the base
  let done = 0; // in the merged text
  const next = (lines) => {
    const equal = lines.every((line, i) => merged[done + i] === line);
    done += lines.length;
    return equal;
  };
  for (let i = 0; i < changes.length; i++) {
    const [h, other] = [changes[i], changes[i + 1]];
    if (h.from < at || !next(a.slice(at, h.from))) return false;
    at = h.to;
    if (h.from === h.to && other?.from === h.from && other.to === h.to) {
      const start = done;
      if (!next([...h.lines, ...other.lines])) {
        done = start;
        if (!next([...other.lines, ...h.lines])) return false;
      }
      i++;
    } else if (!next(h.lines)) return false;
  }
  return next(a.slice(at)) && done === merged.length;
}

/**
 * A text changed on both sides holds the changes of both and no other line, and each side's lines stay together and
 * in their order: a rule moved to another heading would mean something else. `null` stands for a missing text.
 */
export function joinedLines({ base, reviewed, main, merged }) {
  const texts = [base, reviewed, main, merged];
  if (texts.some((t) => typeof t !== 'string')) return false;
  const lines = texts.map((t) => t.split('\n'));
  return keepsBoth(hunks, ...lines) || keepsBoth(hunksFromEnd, ...lines);
}

/**
 * A file changed on both sides was merged without a word of its own: it is what git writes without a conflict, or,
 * for Markdown, both sides were kept (`joinedLines`). `null` stands for a missing or unreadable text.
 */
export function joinedText({ path, base, reviewed, main, merged }) {
  if ([base, reviewed, main, merged].some((t) => typeof t !== 'string')) return false;
  if (mergeOf(base, reviewed, main) === merged) return true;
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

/** Whether the merge of `main` into the commit `reviewed` brought nothing but main's changes. Throws when a request fails. */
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
