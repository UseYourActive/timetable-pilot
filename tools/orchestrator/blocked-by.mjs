// Copies the line "Depends on: #1, #2" of every open ticket into the field "blocked by" of GitHub, so that a ticket's
// page shows what blocks it and what it blocks, and lists can filter by it. The line stays the source: the orchestrator
// reads it with dependencies() and never the field. Only tickets with the line are touched; their field is made equal to
// the line, so a relation the line no longer names is removed and a second run changes nothing. A ticket that names
// itself, a missing ticket (or a pull request) or an epic gets a warning in the summary instead of a relation.
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/blocked-by.mjs [--dry-run]
import { appendFileSync } from 'node:fs';
import { api, all } from './gh.mjs';
import { dependencies } from './decide.mjs';
import { EPIC } from './epics.mjs';

/** True when the text has a line "Depends on:", even one that names no ticket ("Depends on: none"). */
export const hasLine = (body) => /^depends on:/im.test(body ?? '');

/**
 * @param {object} state issues ({ number, id, state, labels, body, pr, blockedBy: numbers or null when not read })
 * @returns {{ add: object[], remove: object[], warnings: string[] }} add/remove: { number, blocker, id } with the id of the blocker
 */
export function plan({ issues }) {
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  const add = [];
  const remove = [];
  const warnings = [];
  for (const issue of issues.filter((i) => i.state === 'open' && !i.pr && hasLine(i.body))) {
    const wanted = [];
    for (const n of new Set(dependencies(issue.body))) {
      const other = byNumber.get(n);
      if (n === issue.number) warnings.push(`#${issue.number} depends on itself`);
      else if (!other || other.pr) warnings.push(`#${issue.number} depends on #${n}, which is no ticket`);
      else if (other.labels.includes(EPIC)) warnings.push(`#${issue.number} depends on the epic #${n}; name its tickets instead`);
      else wanted.push(n);
    }
    const current = issue.blockedBy ?? [];
    for (const n of wanted.filter((w) => !current.includes(w))) add.push({ number: issue.number, blocker: n, id: byNumber.get(n).id });
    for (const n of current.filter((c) => !wanted.includes(c) && byNumber.has(c))) remove.push({ number: issue.number, blocker: n, id: byNumber.get(n).id });
  }
  return { add, remove, warnings };
}

/** Carries out a plan, one change a second (GitHub allows about 80 changes a minute). */
export async function apply(planned, { call, pause = () => new Promise((r) => setTimeout(r, 1000)) }) {
  for (const r of planned.remove) {
    await call(`/{repo}/issues/${r.number}/dependencies/blocked_by/${r.id}`, { method: 'DELETE', allow: [404] });
    await pause();
  }
  for (const a of planned.add) {
    await call(`/{repo}/issues/${a.number}/dependencies/blocked_by`, { method: 'POST', body: { issue_id: a.id } });
    await pause();
  }
}

/** A ticket as plan() needs it, from an issue of the REST list. */
export function issueOf(item) {
  return {
    number: item.number, id: item.id, state: item.state, body: item.body ?? '', pr: Boolean(item.pull_request),
    labels: item.labels.map((l) => (typeof l === 'string' ? l : l.name)),
    blocked: item.issue_dependencies_summary?.total_blocked_by ?? 0, blockedBy: [],
  };
}

/**
 * Reads every issue and, for open tickets with the line that have relations, the tickets that block them. Blockers
 * of another repository are left out, so they stay.
 */
export async function readState(call = api, list = all) {
  const issues = (await list('/{repo}/issues?state=all')).map(issueOf);
  for (const i of issues.filter((x) => x.state === 'open' && !x.pr && hasLine(x.body) && x.blocked > 0)) {
    const blockers = await list(`/{repo}/issues/${i.number}/dependencies/blocked_by`);
    i.blockedBy = blockers.filter((b) => b.repository_url === undefined || b.repository_url.endsWith(`/${process.env.GITHUB_REPOSITORY}`)).map((b) => b.number);
  }
  return { issues };
}

if (process.argv[1]?.endsWith('blocked-by.mjs')) {
  const dryRun = process.argv.includes('--dry-run');
  const state = await readState();
  const planned = plan(state);
  for (const r of planned.remove) console.log(`#${r.number} no longer blocked by #${r.blocker}`);
  for (const a of planned.add) console.log(`#${a.number} blocked by #${a.blocker}`);
  if (!dryRun) await apply(planned, { call: api });
  const lines = [`${dryRun ? 'Planned' : 'Done'}: ${planned.add.length} relations added, ${planned.remove.length} removed`,
    ...planned.warnings.map((w) => `Warning: ${w}`)];
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Dependencies of the tickets\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
}
