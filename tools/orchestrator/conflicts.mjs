// How often PRs that change the same file really conflict (#620): every two merged PRs of the agents that were open at
// the same time, merged with each other on their last commits. The numbers decide which files SHARED in overlap.mjs names.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/conflicts.mjs [count]
//   count: the newest merged PRs of the agents (175 by default). Needs a full clone with the remote `origin`.
// It writes only loose Git objects: no branch, no other ref, no file of the working tree.
// The numbers are an estimate: the last commit of a PR often already contains `main` with the other PR.
import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { overlap } from './overlap.mjs';

const run = promisify(execFile);
const TEST_FILE = /\.test\.[cm]?[jt]sx?$|\/src\/test\//;
/** The rule for test files in SHARED: at least this many pairs, and at most this part of them conflicts. */
export const RULE = { pairs: 5, conflicts: 0.3 };
/** Files with fewer pairs say nothing and are not printed. */
const PRINTED_PAIRS = 4;

const waits = (path) => overlap([path], [path]);

/** Every two PRs that were open at the same time, with the files both changed. */
export function pairsOf(prs) {
  return prs.flatMap((a, i) => prs.slice(i + 1)
    .filter((b) => Date.parse(a.createdAt) < Date.parse(b.mergedAt) && Date.parse(b.createdAt) < Date.parse(a.mergedAt))
    .map((b) => ({ a, b, common: a.files.filter((f) => b.files.includes(f)) })));
}

/** Whether the numbers of a file allow several tickets to change it at once. */
export const meetsRule = ({ path, pairs, conflicts }) =>
  TEST_FILE.test(path) && pairs >= RULE.pairs && conflicts <= pairs * RULE.conflicts;

/** The sums over all pairs and per file; `conflicts` of a pair are the files in which its merge failed. */
export function summarize(pairs) {
  const common = pairs.filter((p) => p.common.length);
  const waiting = common.filter((p) => p.common.some(waits));
  const files = new Map();
  for (const { common: paths, conflicts } of common) {
    for (const path of paths) {
      const file = files.get(path) ?? { path, pairs: 0, conflicts: 0 };
      file.pairs++;
      if (conflicts.includes(path)) file.conflicts++;
      files.set(path, file);
    }
  }
  return {
    pairs: pairs.length,
    common: common.length,
    conflicting: common.filter((p) => p.conflicts.length).length,
    waiting: waiting.length,
    waitingConflicting: waiting.filter((p) => p.common.some((f) => waits(f) && p.conflicts.includes(f))).length,
    files: [...files.values()].filter((f) => f.pairs >= PRINTED_PAIRS)
      .sort((x, y) => y.pairs - x.pairs || y.conflicts - x.conflicts || x.path.localeCompare(y.path))
      .map((f) => ({ ...f, waits: waits(f.path), rule: meetsRule(f) })),
  };
}

export function format(sums, measured, left) {
  const leftOut = left.length ? left.map((p) => `#${p.number}`).join(', ') : 'none';
  return [
    `Measured PRs: ${measured}; left out, because their last commit cannot be fetched: ${leftOut}`, '',
    '| Pairs open at the same time | pairs | conflicts |', '|---|---|---|',
    `| all | ${sums.pairs} | |`,
    `| with a common file | ${sums.common} | ${sums.conflicting} |`,
    `| with a common file that makes tickets wait today | ${sums.waiting} | ${sums.waitingConflicting} (in such a file) |`, '',
    '| File | conflicts | pairs | makes tickets wait today | test file that meets the rule |', '|---|---|---|---|---|',
    ...sums.files.map((f) => `| ${f.path} | ${f.conflicts} | ${f.pairs} | ${f.waits ? 'yes' : 'no'} | ${f.rule ? 'yes' : 'no'} |`),
  ].join('\n');
}

/** Calls `work` for every item, only as many at once as the machine has processors. */
async function each(items, work) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(items.length, availableParallelism()) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
    }
  }));
  return results;
}

/** The files in which two commits conflict. `git merge-tree` merges them without a checkout or a ref. */
export async function conflictsOf(a, b, cwd) {
  try {
    await run('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', a, b], { cwd });
    return [];
  } catch (error) {
    // 1 means conflicts, but also a commit that does not exist; only a merge prints a tree. A fault is no result.
    if (error.code !== 1 || !/^[0-9a-f]{40,64}\0/.test(error.stdout)) throw error;
    return error.stdout.split('\0').slice(1).filter(Boolean);
  }
}

/** Fetches the last commits without creating a ref; tells which PRs have theirs and which are left out. */
export async function fetchHeads(prs, cwd) {
  const has = (pr) => run('git', ['cat-file', '-e', `${pr.head}^{commit}`], { cwd }).then(() => true, () => false);
  const fetch = (list) => run('git', ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance', '--refmap=', 'origin',
    ...list.map((pr) => `refs/pull/${pr.number}/head`)], { cwd }).catch(() => null);
  const split = async (list) => {
    const found = await each(list, has);
    return [list.filter((_, i) => found[i]), list.filter((_, i) => !found[i])];
  };
  let [, missing] = await split(prs);
  if (missing.length) await fetch(missing);
  // One ref that is gone fails the fetch of all, so what is still missing is tried one by one
  [, missing] = await split(missing);
  await each(missing, (pr) => fetch([pr]));
  [, missing] = await split(missing);
  return { fetched: prs.filter((pr) => !missing.includes(pr)), left: missing };
}

/** The whole measurement for PRs that are already read. */
export async function measure(prs, cwd = process.cwd()) {
  const { fetched, left } = await fetchHeads(prs, cwd);
  const pairs = pairsOf(fetched);
  const conflicts = await each(pairs, (p) => (p.common.length ? conflictsOf(p.a.head, p.b.head, cwd) : []));
  return format(summarize(pairs.map((p, i) => ({ ...p, conflicts: conflicts[i] }))), fetched.length, left);
}

const QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: MERGED, first: 50, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { number createdAt mergedAt updatedAt headRefName headRefOid files(first: 100) { totalCount nodes { path } } }
    }
  }
}`;

/** The newest merged PRs of the agents with their files; four requests for 175 of them. */
async function readPrs(count) {
  const { all, api, REPO } = await import('./gh.mjs');
  const [owner, name] = REPO.split('/');
  let newest = [];
  for (let after = null; ;) {
    const { data, errors } = await api('/graphql', { method: 'POST', body: { query: QUERY, variables: { owner, name, after } } });
    if (errors) throw new Error(JSON.stringify(errors));
    const { nodes, pageInfo } = data.repository.pullRequests;
    newest = [...newest, ...nodes.filter((p) => p.headRefName.startsWith('feature/'))]
      .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt)).slice(0, count);
    // A PR is updated when it is merged, so nothing on a later page was merged after the last update of this one
    const complete = newest.length === count && Date.parse(newest.at(-1).mergedAt) >= Date.parse(nodes.at(-1).updatedAt);
    if (complete || !pageInfo.hasNextPage) break;
    after = pageInfo.endCursor;
  }
  return each(newest, async ({ number, createdAt, mergedAt, headRefOid, files }) => ({
    number, createdAt, mergedAt, head: headRefOid,
    files: files.totalCount > files.nodes.length
      ? (await all(`/{repo}/pulls/${number}/files`)).map((f) => f.filename) : files.nodes.map((f) => f.path),
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await measure(await readPrs(Number(process.argv[2]) || 175)));
}
