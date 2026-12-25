// Compares a PR with its base through the API (nothing from the PR is executed).
import { all, api } from '../orchestrator/gh.mjs';
import { guard } from './guard.mjs';

const number = process.env.PR_NUMBER;
const pr = await api(`/{repo}/pulls/${number}`);
const compare = await api(`/{repo}/compare/${pr.base.sha}...${pr.head.sha}?per_page=1`);
const base = compare.merge_base_commit.sha;

async function content(path, ref) {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const file = await api(`/{repo}/contents/${encoded}?ref=${ref}`, { allow: [404] });
  return file?.content ? Buffer.from(file.content, 'base64').toString('utf8') : null;
}

const relevant = /pom\.xml$|^\.github\/workflows\/|^tools\/guard\/|(^|\/)src\/test\/.*\.java$|\.test\.(m?js|tsx?)$/;
const files = (await all(`/{repo}/pulls/${number}/files`)).filter(
  (f) => relevant.test(f.filename) || relevant.test(f.previous_filename ?? ''),
);
const changes = await Promise.all(files.map(async (f) => ({
  path: f.filename,
  oldPath: f.previous_filename,
  before: f.status === 'added' ? null : await content(f.previous_filename ?? f.filename, base),
  after: f.status === 'removed' ? null : await content(f.filename, pr.head.sha),
})));
const problems = guard(changes);
const byOwner = pr.user.login === process.env.GITHUB_REPOSITORY_OWNER;
for (const problem of problems) console.log(`::${byOwner ? 'warning' : 'error'}::${problem}`);
if (problems.length && !byOwner) process.exit(1);
console.log(problems.length ? 'Allowed: the PR comes from the repository owner' : 'The gates are intact');
