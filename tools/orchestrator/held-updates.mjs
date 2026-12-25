// Some updates are held back for a reason that can disappear. This checks the reasons and reopens the
// ticket when one is gone. The holds are linked: a new Timefold decision also decides about Quarkus.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/held-updates.mjs [--dry-run]
import { readFileSync } from 'node:fs';
import { all, api } from './gh.mjs';

const TIMEFOLD = 'TimefoldAI/timefold-solver';
const MARK = '<!-- held-update -->';
const major = (version) => Number(version.match(/\d+/)[0]);

/** In the source of SolutionManager, does analyze() ask for the paid edition? Null when the code looks different. */
export function analysisIsPaid(source) {
  const start = source.search(/ScoreAnalysis<[^>]*>\s+analyze\(/);
  if (start < 0) return null;
  const body = source.slice(start, source.indexOf('\n    }', start));
  return /Feature\.SCORE_ANALYSIS/.test(body);
}

/** The Quarkus version a Timefold release is built with, from its parent POM. */
export const builtWith = (pom) => pom.match(/<version\.io\.quarkus>([^<]+)</)?.[1] ?? null;

/**
 * Which reasons are gone. `releases` are the newest Timefold releases per major version, newest first:
 * { version, paid, quarkus }. `ours` is the Timefold version in our POM.
 */
export function goneReasons({ ours, releases }) {
  const gone = {};
  const free = releases.find((r) => major(r.version) >= 2 && r.paid === false);
  if (major(ours) >= 2) gone['free-score-analysis'] = { key: `ours-${major(ours)}`, text: `The project now uses Timefold ${ours}.` };
  else if (free) gone['free-score-analysis'] = { key: free.version, text: `Timefold ${free.version} has score analysis without the paid edition.` };

  // Only a Timefold version we may use counts, so the two holds are decided together.
  const usable = releases.find((r) => (major(r.version) === major(ours) || (free && major(r.version) === major(free.version)))
    && r.quarkus && major(r.quarkus) >= 4);
  if (usable) {
    gone['timefold-on-quarkus-4'] = { key: usable.version, text: `Timefold ${usable.version}, which we may use, is built with Quarkus ${usable.quarkus}.` };
  }
  return gone;
}

export function reopenText(hold, gone, others) {
  return [
    MARK,
    `**The reason for holding back ${hold.name} is gone** (${gone.key}). ${gone.text}`,
    `The reason was: ${hold.reason}`,
    '## What to do\n'
      + `1. Decide again and record it in [\`${hold.decision}\`](../blob/main/${hold.decision}).\n`
      + '2. If we update: make the changes listed in this ticket, and remove the entry from `agents/held-updates.json` and `.github/dependabot.yml`.\n'
      + '3. If we still wait: write the new reason in both files and close this ticket.',
    `## Decide together with\n${others.map((x) => `- #${x.ticket} ${x.name}: ${x.reason}`).join('\n')}\n\n`
      + 'Update Timefold first. Quarkus follows as soon as the Timefold version in use is built for it.',
  ].join('\n\n');
}

async function raw(path) {
  const response = await fetch(`https://raw.githubusercontent.com/${TIMEFOLD}/${path}`);
  return response.ok ? response.text() : null;
}

async function readRelease(tag) {
  const [pom, source] = await Promise.all([
    raw(`${tag}/build/build-parent/pom.xml`),
    raw(`${tag}/core/src/main/java/ai/timefold/solver/core/impl/solver/DefaultSolutionManager.java`),
  ]);
  return { version: tag.replace(/^v/, ''), paid: source && analysisIsPaid(source), quarkus: pom && builtWith(pom) };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const holds = JSON.parse(readFileSync('agents/held-updates.json', 'utf8'));
  const ours = readFileSync('pom.xml', 'utf8').match(/<timefold\.version>([^<]+)</)[1];
  const tags = (await all(`/repos/${TIMEFOLD}/releases`)).filter((r) => !r.prerelease && /^v?\d+(\.\d+)+$/.test(r.tag_name)).map((r) => r.tag_name);
  const newest = [...new Map(tags.toReversed().map((t) => [major(t), t])).values()].filter((t) => major(t) >= 1);
  const releases = (await Promise.all(newest.map(readRelease))).sort((a, b) => major(b.version) - major(a.version));
  console.log(`We use Timefold ${ours}`);
  for (const r of releases) console.log(`Timefold ${r.version}: score analysis ${r.paid === null ? 'UNKNOWN' : r.paid ? 'paid' : 'free'}, built with Quarkus ${r.quarkus ?? 'UNKNOWN'}`);
  for (const r of releases.filter((x) => x.paid === null || !x.quarkus)) console.log(`::warning::Timefold ${r.version} is organised differently; check the held updates by hand`);

  const gone = goneReasons({ ours, releases });
  for (const hold of holds) {
    const reason = gone[hold.waitsFor];
    if (!reason) {
      console.log(`${hold.name}: still waiting. ${hold.reason}`);
      continue;
    }
    const comments = await all(`/{repo}/issues/${hold.ticket}/comments`);
    if (comments.some((c) => c.body.startsWith(MARK) && c.body.includes(`(${reason.key})`))) {
      console.log(`${hold.name}: already reopened for ${reason.key}`);
      continue;
    }
    console.log(`${hold.name}: reopening #${hold.ticket}. ${reason.text}`);
    if (dryRun) continue;
    await api(`/{repo}/issues/${hold.ticket}/comments`, { method: 'POST', body: { body: reopenText(hold, reason, holds.filter((x) => x !== hold)) } });
    await api(`/{repo}/issues/${hold.ticket}`, { method: 'PATCH', body: { state: 'open' } });
    await api(`/{repo}/issues/${hold.ticket}/labels`, { method: 'POST', body: { labels: ['role:architect', 'agent:ready'] } });
  }
}

if (process.argv[1]?.endsWith('held-updates.mjs')) await main();
