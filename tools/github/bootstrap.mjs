// Seeds GitHub: labels, milestones, tickets, history and the protection of main. Safe to repeat.
// Usage: GH_TOKEN=$(gh auth token) GITHUB_REPOSITORY=owner/name node tools/github/bootstrap.mjs [--dry-run]
import { HISTORY, MILESTONES, TICKETS } from './backlog.mjs';
import { all, api } from '../orchestrator/gh.mjs';

const dryRun = process.argv.includes('--dry-run');
const LABELS = {
  idea: ['fbca04', 'Raw idea for the ticket writer'],
  'agent:ready': ['0e8a16', 'Complete; an agent may start'],
  'agent:working': ['1d76db', 'An agent has started it'],
  'agent:waiting': ['d4c5f9', 'Out of tokens or stuck; retried automatically'],
  'type:feature': ['a2eeef', ''], 'type:bug': ['d73a4a', ''], 'type:decision': ['c2e0c6', ''], 'type:dependency': ['0366d6', ''],
  retrospective: ['cccccc', 'Work finished before tickets existed'],
  P0: ['b60205', 'Most urgent'], P1: ['d93f0b', ''], P2: ['fbca04', ''], P3: ['c5def5', 'Least urgent'],
  ...Object.fromEntries(['backend-developer', 'frontend-developer', 'solver-engineer', 'architect', 'test-writer', 'docs-keeper']
    .map((r) => [`role:${r}`, ['5319e7', '']])),
};

export function ticketBody(ticket, numbers) {
  return [
    `## Goal\n${ticket.goal}`,
    `## Acceptance criteria\n${ticket.criteria.map((c) => `- [ ] ${c}`).join('\n')}`,
    ticket.docs && `## Docs to update\n\`docs/${ticket.docs}\``,
    ticket.deps.length && `Depends on: ${ticket.deps.map((d) => `#${numbers.get(d)}`).join(', ')}`,
  ].filter(Boolean).join('\n\n');
}

/** Tickets ordered so that dependencies come first. */
export function ordered(tickets) {
  const byKey = new Map(tickets.map((x) => [x.key, x]));
  const done = new Set();
  const result = [];
  const visit = (key, path) => {
    if (done.has(key)) return;
    if (path.includes(key)) throw new Error(`Circular dependency: ${[...path, key].join(' > ')}`);
    const ticket = byKey.get(key);
    if (!ticket) throw new Error(`Unknown ticket ${key}`);
    ticket.deps.forEach((d) => visit(d, [...path, key]));
    done.add(key);
    result.push(ticket);
  };
  tickets.forEach((x) => visit(x.key, []));
  return result;
}

async function main() {
  if (dryRun) {
    const numbers = new Map(ordered(TICKETS).map((x, i) => [x.key, i + 1]));
    for (const x of ordered(TICKETS)) console.log(`#${numbers.get(x.key)} [${MILESTONES[x.milestone][0]}] P${x.priority} ${x.title}`);
    console.log(`${TICKETS.length} tickets, ${HISTORY.length} closed history tickets`);
    return;
  }
  const labels = new Set((await all('/{repo}/labels')).map((l) => l.name));
  for (const [name, [color, description]] of Object.entries(LABELS)) {
    if (!labels.has(name)) await api('/{repo}/labels', { method: 'POST', body: { name, color, description } });
  }
  const milestones = new Map((await all('/{repo}/milestones?state=all')).map((m) => [m.title, m.number]));
  for (const [title, description] of MILESTONES) {
    if (!milestones.has(title)) {
      milestones.set(title, (await api('/{repo}/milestones', { method: 'POST', body: { title, description } })).number);
    }
  }
  const milestone = (i) => milestones.get(MILESTONES[i][0]);
  const existing = new Map((await all('/{repo}/issues?state=all')).filter((i) => !i.pull_request).map((i) => [i.title, i.number]));
  const create = async (body) => {
    if (existing.has(body.title)) return existing.get(body.title);
    const issue = await api('/{repo}/issues', { method: 'POST', body });
    await new Promise((resolve) => setTimeout(resolve, 1100)); // GitHub limits rapid creation
    console.log(`#${issue.number} ${issue.title}`);
    return issue.number;
  };

  for (const x of HISTORY) {
    const known = existing.has(x.title);
    const number = await create({
      title: x.title, labels: ['retrospective'], milestone: milestones.get('History'),
      body: `${x.summary}\n\nWritten afterwards as a record; the work was done on 2026-12-13.\n\nCommits: ${x.commits.join(', ')}`,
    });
    if (!known) await api(`/{repo}/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
  }
  const numbers = new Map();
  for (const x of ordered(TICKETS)) {
    numbers.set(x.key, await create({
      title: x.title, body: ticketBody(x, numbers), milestone: milestone(x.milestone),
      labels: ['type:feature', `role:${x.role}`, `P${x.priority}`, 'agent:ready'],
    }));
  }
  await api('/{repo}', { method: 'PATCH', body: { allow_auto_merge: true, delete_branch_on_merge: true, allow_merge_commit: false, allow_rebase_merge: false } });
  const rulesets = await api('/{repo}/rulesets', { allow: [403] });
  if (rulesets === null) {
    console.log('Protection of main: not available on this GitHub plan (needs Pro or a public repository). Run this again later.');
  } else if (!rulesets.some((r) => r.name === 'main')) {
    await api('/{repo}/rulesets', {
      method: 'POST',
      body: {
        name: 'main', target: 'branch', enforcement: 'active',
        conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
        rules: [
          { type: 'deletion' }, { type: 'non_fast_forward' },
          { type: 'pull_request', parameters: { required_approving_review_count: 0, dismiss_stale_reviews_on_push: false, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: false } },
          { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, required_status_checks: [{ context: 'ci-ok' }, { context: 'gate-guard' }] } },
        ],
      },
    });
    console.log('main is protected');
  }
}

if (process.argv[1]?.endsWith('bootstrap.mjs')) await main();
