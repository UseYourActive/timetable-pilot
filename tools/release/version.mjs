// The newest version in CHANGELOG.md and its text. release.yml publishes it when it has no tag yet.
// Usage: node tools/release/version.mjs [notes file]   prints the version, or nothing when there is none
import { readFileSync, writeFileSync } from 'node:fs';

/** @returns {{ version: string, notes: string } | null} the first section "## [1.2.3] - 2026-12-26" */
export function newest(changelog) {
  const sections = changelog.replaceAll('\r\n', '\n').split(/^## /m).slice(1);
  for (const section of sections) {
    const [heading, ...lines] = section.split('\n');
    const match = /^\[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/.exec(heading.trim());
    if (match) return { version: match[1], notes: lines.join('\n').trim() };
  }
  return null;
}

if (process.argv[1]?.endsWith('version.mjs')) {
  const found = newest(readFileSync('CHANGELOG.md', 'utf8'));
  if (found && process.argv[2]) writeFileSync(process.argv[2], `${found.notes}\n`);
  if (found) console.log(found.version);
}
