// Collects the patch notes of every version between the old and the new one of a Dependabot PR.
// Dependabot's own text is often cut off or has no notes at all, for example for large updates.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name PR=1 node tools/orchestrator/patch-notes.mjs
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { all, api } from './gh.mjs';
import { ANALYSIS_SCHEMA } from './dependency-report.mjs';

/** Where the releases are, when the PR text has no link to the project or a link to another one. */
const HOMES = {
  'io.quarkus.platform:quarkus-bom': 'quarkusio/quarkus',
  'io.quarkus.platform:quarkus-maven-plugin': 'quarkusio/quarkus',
  'ai.timefold.solver:timefold-solver-bom': 'TimefoldAI/timefold-solver',
};
const LIMIT = 60_000;

/** The updated dependencies in a PR's title and text. */
export function updates(title, body) {
  const found = new Map();
  const add = (name, from, to) => found.has(`${name} ${to}`) || found.set(`${name} ${to}`, { name, from, to, home: homeOf(name, body) });
  for (const m of body.matchAll(/^Updates `([^`]+)` from (\S+) to (\S+)/gm)) add(m[1], m[2], m[3].replace(/\.$/, ''));
  for (const m of body.matchAll(/^\| \[?([^\]|\s]+)\]?(?:\([^)]*\))? \| `([^`]+)` \| `([^`]+)` \|/gm)) add(m[1], m[2], m[3]);
  if (!found.size) {
    const m = title.match(/bump (\S+) from (\S+) to (\S+)/i);
    if (m) add(m[1], m[2], m[3]);
  }
  return [...found.values()];
}

function homeOf(name, body) {
  if (HOMES[name]) return HOMES[name];
  const at = body.indexOf(`[${name}](https://github.com/`);
  return at < 0 ? null : body.slice(at).match(/github\.com\/([\w.-]+\/[\w.-]+)/)[1];
}

const parts = (version) => version.match(/\d+(?:\.\d+)*/)?.[0].split('.').map(Number) ?? [];
export function compare(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  }
  return 0;
}

/** Final releases after `from`, up to and including `to`, newest first. One repo may release many packages. */
export function between(releases, { name, from, to }) {
  const short = name.split(/[/:]/).at(-1);
  return releases
    .map((r) => ({ ...r, tag: r.tag_name.match(/^(.*?)[@/_-]?v?(\d+(?:\.\d+)+)$/) }))
    .filter((r) => !r.prerelease && !r.draft && r.tag)
    .filter((r) => {
      const prefix = r.tag[1].split('/').at(-1).replace(/[@_-]$/, '');
      return !prefix || prefix === 'v' || short === prefix || short.includes(`-${prefix}-`) || short.endsWith(`-${prefix}`);
    })
    .filter((r) => compare(r.tag[2], from) > 0 && compare(r.tag[2], to) <= 0)
    .sort((a, b) => compare(b.tag[2], a.tag[2]));
}

async function main() {
  const pull = await api(`/{repo}/pulls/${process.env.PR}`);
  if (pull.user.login !== 'dependabot[bot]') throw new Error('Only Dependabot PRs are analysed');
  mkdirSync('.agent/notes', { recursive: true });
  const index = [];
  for (const [i, update] of updates(pull.title, pull.body ?? '').entries()) {
    let notes = [];
    if (update.home) {
      try {
        const pages = await all(`/repos/${update.home}/releases`);
        notes = between(pages, update);
      } catch (error) {
        console.log(`::warning::${update.name}: ${error.message.slice(0, 200)}`);
      }
    }
    const file = `.agent/notes/${i + 1}-${update.name.replace(/[^\w.-]+/g, '-')}.md`;
    const text = notes.map((r) => {
      const body = r.body ?? '';
      return `## ${r.tag_name} (${r.published_at?.slice(0, 10)}) ${r.html_url}\n\n${body.slice(0, LIMIT)}${body.length > LIMIT ? '\n\n(cut off here)' : ''}`;
    });
    if (notes.length) writeFileSync(file, text.join('\n\n'));
    const where = notes.length ? `${notes.length} releases in \`${file}\`` : 'no releases found; use the PR text and say in the report that the notes are incomplete';
    index.push(`- ${update.name}: ${update.from} to ${update.to}. ${where}`);
  }
  console.log(index.join('\n'));
  writeFileSync('.agent/update.md', `# ${pull.title}\n\n## Updated dependencies\n${index.join('\n')}\n\n## Text of the PR\n${pull.body}\n\n## Changes\n`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `sha=${pull.head.sha}\nschema=${JSON.stringify(ANALYSIS_SCHEMA)}\n`);
  }
}

if (process.argv[1]?.endsWith('patch-notes.mjs')) await main();
