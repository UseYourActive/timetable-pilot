// Whether a merge of main into a PR branch changed nothing of the PR itself, so the reviews of the merged commit
// still count. Pure helpers; run.mjs reads the comparisons and texts from GitHub.

/** Files a comparison lists, by path; null when GitHub cut the list (300 files) or a file was renamed or copied. */
export function filesOf(compare) {
  const files = compare?.files ?? [];
  if (files.length >= 300 || files.some((f) => f.status === 'renamed' || f.status === 'copied')) return null;
  return new Map(files.map((f) => [f.filename, f.status === 'removed' ? null : f.sha]));
}

/**
 * `brought`: what the merge changed on the branch (compare reviewed...merge), `fromMain`: what main changed since
 * the branch left it (compare reviewed...main), `own`: what the branch changed (compare main...reviewed); each a
 * `filesOf` map. Returns null when the merge took or dropped something else than main's version, otherwise the
 * files both sides changed: their merged text must still be checked with `joinedText`.
 */
export function mergeOnlyBringsMain({ brought, fromMain, own }) {
  if (!brought || !fromMain || !own) return null;
  const both = [];
  for (const path of new Set([...brought.keys(), ...fromMain.keys()])) {
    if (own.has(path)) both.push(path);
    else if (!brought.has(path) || !fromMain.has(path) || brought.get(path) !== fromMain.get(path)) {
      return null;
    }
  }
  return both;
}

const counts = (text) => {
  const map = new Map();
  for (const line of (text ?? '').split('\n')) map.set(line, (map.get(line) ?? 0) + 1);
  return map;
};

/**
 * A text changed on both sides was joined without writing anything new: each line occurs as often as in the reviewed
 * version, plus what main added, minus what main removed. `null` stands for a missing file.
 */
export function joinedLines({ base, reviewed, main, merged }) {
  if ([base, reviewed, main, merged].includes(null)) return false;
  const expected = counts(reviewed);
  for (const [line, n] of counts(main)) expected.set(line, (expected.get(line) ?? 0) + n);
  for (const [line, n] of counts(base)) expected.set(line, (expected.get(line) ?? 0) - n);
  const actual = counts(merged);
  for (const line of new Set([...expected.keys(), ...actual.keys()])) {
    if ((expected.get(line) ?? 0) !== (actual.get(line) ?? 0)) return false;
  }
  return true;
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

/** The text git would write without a conflict: both sides' changes to `base` applied, or null when they meet. */
export function mergeOf(base, ours, theirs) {
  const [a, b, c] = [base, ours, theirs].map((t) => t.split('\n'));
  const mine = hunks(a, b);
  const other = hunks(a, c);
  if (!mine || !other) return null;
  const all = [...mine.map((h) => ({ ...h, side: 0 })), ...other.map((h) => ({ ...h, side: 1 }))]
    .sort((x, y) => x.from - y.from || x.to - y.to);
  const kept = [];
  const reach = [-1, -1]; // the end of the last change of each side
  for (const h of all) {
    const last = kept.at(-1);
    const same = last && last.from === h.from && last.to === h.to && last.lines.join('\n') === h.lines.join('\n');
    if (same) continue;
    if (h.from <= reach[1 - h.side]) return null; // changes that meet or touch are a conflict for git too
    reach[h.side] = h.to;
    kept.push(h);
  }
  const out = [];
  let at = 0;
  for (const h of kept) {
    out.push(...a.slice(at, h.from), ...h.lines);
    at = h.to;
  }
  out.push(...a.slice(at));
  return out.join('\n');
}

/**
 * A file changed on both sides was merged without a word of its own: it is what git writes without a conflict, or,
 * for Markdown such as docs/lessons.md, both sides were kept (`joinedLines`). `null` stands for a missing file.
 */
export function joinedText({ path, base, reviewed, main, merged }) {
  if ([base, reviewed, main, merged].includes(null)) return false;
  if (mergeOf(base, reviewed, main) === merged) return true;
  return path.endsWith('.md') && joinedLines({ base, reviewed, main, merged });
}
