// Reads and writes run records on the data branch `agent-runs`, which has no common history with
// `main` and is never merged. One file per run attempt, so parallel runs never conflict.
import { execFileSync } from 'node:child_process';
import { api } from './gh.mjs';
import { DATA_BRANCH, recordPath } from './run-record.mjs';

const README = `# Agent run records\n\nOne JSON file per agent run, written by \`tools/orchestrator/finish.mjs\` on \`main\`.\n`
  + 'Summary: `node tools/orchestrator/run-stats.mjs`. This branch is data only and is never merged.\n';

async function ensureBranch() {
  if (await api(`/{repo}/git/ref/heads/${DATA_BRANCH}`, { allow: [404] })) return;
  const tree = await api('/{repo}/git/trees', {
    method: 'POST', body: { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: README }] },
  });
  const commit = await api('/{repo}/git/commits', {
    method: 'POST', body: { message: 'chore(runs): start the run records', tree: tree.sha, parents: [] },
  });
  // 422: a parallel run created it first
  await api('/{repo}/git/refs', { method: 'POST', body: { ref: `refs/heads/${DATA_BRANCH}`, sha: commit.sha }, allow: [422] });
}

export const saveRecord = (record) => saveFile(recordPath(record), record, `chore(runs): ${record.role} run ${record.runId ?? '?'}`);

/** Writes one JSON file to the data branch; a file that exists already stays as it is. */
export async function saveFile(path, record, message) {
  await ensureBranch();
  const content = Buffer.from(`${JSON.stringify(record, null, 2)}\n`).toString('base64');
  const body = { message, content, branch: DATA_BRANCH };
  for (let attempt = 1; attempt <= 5; attempt++) {
    // 409: the branch moved under a parallel write; 422: this attempt was already recorded
    const response = await api(`/{repo}/contents/${path}`, { method: 'PUT', body, allow: [409, 422] });
    if (response) return path;
    const existing = await api(`/{repo}/contents/${path}?ref=${DATA_BRANCH}`, { allow: [404] });
    if (existing) return path;
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
  throw new Error(`Run record ${path} not saved`);
}

/** The records in the output of `git cat-file --batch`: "<sha> blob <size>\n<content>\n" per file. Broken files are left out. */
export function parseBatch(bytes) {
  const records = [];
  let at = 0;
  while (at < bytes.length) {
    const end = bytes.indexOf(10, at);
    if (end < 0) break;
    const length = Number(bytes.subarray(at, end).toString().split(' ')[2]);
    if (!Number.isInteger(length)) { at = end + 1; continue; } // "<name> missing"
    try { records.push(JSON.parse(bytes.subarray(end + 1, end + 1 + length).toString())); } catch { /* broken file */ }
    at = end + 1 + length + 1;
  }
  return records;
}

/** Every record on the data branch from `since` (YYYY-MM-DD) on, read with git: one fetch, no API call per file. */
export function loadRecords({
  repo = process.env.GITHUB_REPOSITORY, token = process.env.GH_TOKEN, since, dir = 'runs',
  remote = repo ? `https://github.com/${repo}.git` : 'origin',
} = {}) {
  const git = (args, input, encoding = 'utf8') => execFileSync('git', args, {
    encoding: encoding ?? undefined, input, maxBuffer: 256 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  });
  // The token goes in a header, as actions/checkout does, so it is never stored with the URL
  const auth = token ? ['-c', `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`] : [];
  try {
    git([...auth, 'fetch', '-q', '--depth=1', remote, DATA_BRANCH]);
  } catch (error) {
    if (/couldn't find remote ref/i.test(String(error.stderr))) return []; // no run recorded yet
    throw error;
  }
  const files = git(['ls-tree', '-r', '--name-only', 'FETCH_HEAD', dir])
    .split('\n')
    .filter((f) => f.endsWith('.json') && (!since || f.slice(dir.length + 1, dir.length + 11) >= since));
  if (!files.length) return [];
  return parseBatch(git(['cat-file', '--batch'], `${files.map((f) => `FETCH_HEAD:${f}`).join('\n')}\n`, null));
}

/** A JSON file of the data branch and its blob sha, or null when it is not there. */
export async function readFile(path) {
  const file = await api(`/{repo}/contents/${path}?ref=${DATA_BRANCH}`, { allow: [404] });
  if (!file?.content) return null;
  try {
    return { record: JSON.parse(Buffer.from(file.content, 'base64').toString()), sha: file.sha };
  } catch {
    return { record: null, sha: file.sha }; // a broken file is replaced
  }
}

/**
 * Changes a JSON file of the data branch that several runs write: `change` gets the stored record (or null) and returns
 * the new one, the same one when there is nothing to write. After a parallel write it is asked again with that version.
 * @returns the record that is stored now
 */
export async function updateFile(path, change, message, { wait = 1000 } = {}) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const stored = await readFile(path);
    const before = stored?.record ?? null;
    const next = change(before);
    if (next === before) return before;
    if (await replaceFile(path, next, message, stored?.sha ?? null)) return next;
    await new Promise((resolve) => setTimeout(resolve, wait * attempt));
  }
  throw new Error(`${path} not saved`);
}

/** Writes a JSON file of the data branch over the version `sha` (null: a new file). A parallel write wins; the next one follows. */
export async function replaceFile(path, record, message, sha) {
  await ensureBranch();
  const content = Buffer.from(`${JSON.stringify(record, null, 2)}\n`).toString('base64');
  return api(`/{repo}/contents/${path}`, {
    method: 'PUT', body: { message, content, branch: DATA_BRANCH, ...(sha ? { sha } : {}) }, allow: [409, 422],
  });
}
