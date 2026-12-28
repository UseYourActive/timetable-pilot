// Release notes from the pull requests merged into main since the last release, grouped by their Conventional Commit
// title. GitHub's own generated notes group by labels, which our pull requests do not carry (#100).
// Usage: node tools/release/notes.mjs [--since <ISO time>]   prints the notes; without --since since the newest release
import { execFileSync } from 'node:child_process';

/** The groups in the order of the notes. */
export const GROUPS = ['Features', 'Fixes', 'Updates', 'Other changes'];

/** @returns {string | null} the title of the group, null for pull requests that are no change of the application */
export function groupOf(title) {
  const match = /^(\w+)(?:\(([^)]*)\))?!?:/.exec(title.trim());
  const [type, scope] = match ? [match[1].toLowerCase(), (match[2] ?? '').toLowerCase()] : ['', ''];
  if (type === 'chore' && scope === 'release') return null;
  if (/^deps(-dev)?$/.test(scope)) return 'Updates'; // a scope deps or deps-dev is an update, whatever the type
  if (type === 'feat') return 'Features';
  if (type === 'fix') return 'Fixes';
  return 'Other changes';
}

/**
 * @param {{ number: number, title: string }[]} prs merged pull requests
 * @returns {string} markdown with one section per group that has pull requests, oldest first within a group
 */
export function releaseNotes(prs) {
  const sorted = [...prs].sort((a, b) => a.number - b.number);
  const sections = GROUPS.map((title) => {
    const lines = sorted.filter((pr) => groupOf(pr.title) === title).map((pr) => `- ${pr.title.trim()} (#${pr.number})`);
    return lines.length ? `### ${title}\n\n${lines.join('\n')}` : null;
  }).filter(Boolean);
  return sections.length ? `## Merged pull requests\n\n${sections.join('\n\n')}\n` : '';
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' });

/** @returns {string} the time of the newest published release, or '' when there is none */
export function lastRelease(run = gh) {
  return run('release', 'list', '--exclude-drafts', '--limit', '1', '--json', 'publishedAt', '--jq', '.[0].publishedAt // ""').trim();
}

/** @returns {{ number: number, title: string }[]} pull requests merged into main after `since` (all when empty) */
export function mergedSince(since, run = gh) {
  const search = since ? ['--search', `merged:>${since}`] : [];
  return JSON.parse(run('pr', 'list', '--state', 'merged', '--base', 'main', '--limit', '1000', ...search, '--json', 'number,title'));
}

if (process.argv[1]?.endsWith('notes.mjs')) {
  const at = process.argv.indexOf('--since');
  const since = at > 0 ? process.argv[at + 1] : lastRelease();
  process.stdout.write(releaseNotes(mergedSince(since)));
}
