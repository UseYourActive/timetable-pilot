// Seeds GitHub: labels, milestones, tickets, history and the protection of main. Safe to repeat.
// Usage: GH_TOKEN=$(gh auth token) GITHUB_REPOSITORY=owner/name node tools/github/bootstrap.mjs [--dry-run | --update-text]
// --update-text rewrites the text of the seeded tickets; it skips closed ones and any with ticked criteria.
import { HISTORY, MILESTONES, TICKETS } from './backlog.mjs';
import { DETAILS, HISTORY_DETAILS } from './details.mjs';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { all, api } from '../orchestrator/gh.mjs';
import { createIssue } from '../orchestrator/fields.mjs';

const dryRun = process.argv.includes('--dry-run');
const updateText = process.argv.includes('--update-text');
const HOME = `https://github.com/${process.env.GITHUB_REPOSITORY ?? 'UseYourActive/timetable-pilot'}`;
const list = (items, mark = '-') => items.map((x) => `${mark} ${x}`).join('\n');
const link = (path) => `[\`${path}\`](${HOME}/${existsSync(path) && !statSync(path).isDirectory() ? 'blob' : 'tree'}/main/${path})`;

/** Full repo path of a file named in the details. */
export const fullPath = (path) => path
  .replace(/^app\//, 'timetable-app/src/main/java/bg/tuvarna/timetable/')
  .replace(/^ui\//, 'frontend/src/');

/** The document behind a short reference such as 0007, Q001 or spec.md. */
export function refPath(ref) {
  if (!/^(\d{4}|Q\d{3})$/.test(ref)) return `docs/${ref}`;
  const folder = ref.startsWith('Q') ? 'docs/quality' : 'docs/decisions';
  return `${folder}/${readdirSync(folder).find((f) => f.startsWith(ref))}`;
}
const LABELS = {
  idea: ['fbca04', 'Raw or accepted idea for the ticket writer'],
  'idea:proposed': ['fef2c0', 'Proposed by an agent; waits for the judge'],
  epic: ['3e4b9e', 'A bigger goal; its tickets are sub-issues'],
  security: ['b60205', 'Alert of CodeQL (security-tickets.mjs)'],
  improvement: ['84b6eb', 'Comes from the idea loop'],
  'needs-owner': ['e11d21', 'Only the owner can do this'],
  'agent:ready': ['0e8a16', 'Complete; an agent may start'],
  'agent:working': ['1d76db', 'An agent has started it'],
  'agent:waiting': ['d4c5f9', 'Out of tokens or stuck; retried automatically'],
  'agent:blocked': ['fbca04', 'Cannot be finished as written; the ticket writer decides'],
  'design:mockup': ['f9d0c4', 'A new page: the designer puts a mockup on it before it is built'],
  'type:feature': ['a2eeef', ''], 'type:bug': ['d73a4a', ''], 'type:decision': ['c2e0c6', ''], 'type:dependency': ['0366d6', ''],
  retrospective: ['cccccc', 'Work finished before tickets existed'],
  sonarqube: ['4e9bcd', 'Older SonarQube findings; at most three open (sonar-tickets.mjs)'],
  P0: ['b60205', 'Most urgent'], P1: ['d93f0b', ''], P2: ['fbca04', ''], P3: ['c5def5', 'Least urgent'],
  ...Object.fromEntries(['backend-developer', 'frontend-developer', 'solver-engineer', 'architect', 'test-writer', 'docs-keeper', 'debugger', 'thesis-writer']
    .map((r) => [`role:${r}`, ['5319e7', '']])),
};

export function ticketBody(ticket, numbers) {
  const x = DETAILS[ticket.key];
  const refs = x.refs.map((ref) => {
    const path = refPath(ref);
    const title = readFileSync(path, 'utf8').match(/^# (.+)$/m)?.[1] ?? path;
    return `[${/^(\d|Q)/.test(ref) ? `${ref}: ` : ''}${title}](${HOME}/blob/main/${path})`;
  });
  return [
    `## Goal\n${ticket.goal}`,
    `## Why\n${x.why}`,
    `## Current state\n${x.now}`,
    `## In scope\n${list(x.scope)}`,
    `## Out of scope\n${list(x.out)}`,
    `## Suggested steps\n${x.steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`,
    `## Acceptance criteria\n${list(ticket.criteria, '- [ ]')}`,
    `## Tests\n${list(x.tests)}`,
    `## Where to look\n${list(x.files.map((f) => (existsSync(fullPath(f)) ? link(fullPath(f)) : `\`${fullPath(f)}\` (created by an earlier ticket)`)))}`,
    ticket.docs && `## Docs to update\n- ${link(`docs/${ticket.docs.replace(/\/$/, '')}`)}`,
    `## References\n${list(refs)}`,
    ticket.deps.length && `## Dependencies\nDepends on: ${ticket.deps.map((d) => `#${numbers.get(d)}`).join(', ')}`,
  ].filter(Boolean).join('\n\n');
}

export function historyBody(item, index) {
  return [
    `## Summary\n${item.summary}`,
    `## What was done\n${list(HISTORY_DETAILS[index])}`,
    `## Commits\n${list(item.commits.map((c) => `[\`${c}\`](${HOME}/commit/${c})`))}`,
    '## Note\nWritten afterwards as a record. The work was done on 2026-12-13, before tickets were used.',
  ].join('\n\n');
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

async function rewriteTexts() {
  const issues = new Map((await all('/{repo}/issues?state=all')).filter((i) => !i.pull_request).map((i) => [i.title, i]));
  const numbers = new Map(TICKETS.map((x) => [x.key, issues.get(x.title)?.number]));
  const texts = [
    ...HISTORY.map((x, i) => [issues.get(x.title), historyBody(x, i), true]),
    ...TICKETS.map((x) => [issues.get(x.title), ticketBody(x, numbers), false]),
  ];
  for (const [issue, body, history] of texts) {
    if (!issue || issue.body === body) continue;
    if ((!history && issue.state === 'closed') || /- \[x\]/i.test(issue.body ?? '')) {
      console.log(`#${issue.number} skipped: work on it has progressed`);
      continue;
    }
    await api(`/{repo}/issues/${issue.number}`, { method: 'PATCH', body: { body } });
    console.log(`#${issue.number} updated (${body.length} characters)`);
    await new Promise((resolve) => setTimeout(resolve, 700)); // GitHub limits rapid changes
  }
}

async function main() {
  if (dryRun) {
    const numbers = new Map(ordered(TICKETS).map((x, i) => [x.key, i + 1]));
    for (const x of ordered(TICKETS)) console.log(`#${numbers.get(x.key)} [${MILESTONES[x.milestone][0]}] P${x.priority} ${x.title}`);
    console.log(`${TICKETS.length} tickets, ${HISTORY.length} closed history tickets`);
    return;
  }
  if (updateText) return rewriteTexts();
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
    const issue = await createIssue(body);
    await new Promise((resolve) => setTimeout(resolve, 1100)); // GitHub limits rapid creation
    console.log(`#${issue.number} ${issue.title}`);
    return issue.number;
  };

  for (const [index, x] of HISTORY.entries()) {
    const known = existing.has(x.title);
    const number = await create({
      title: x.title, labels: ['retrospective'], milestone: milestones.get('History'),
      body: historyBody(x, index),
    });
    if (!known) await api(`/{repo}/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
  }
  const numbers = new Map();
  for (const x of ordered(TICKETS)) {
    numbers.set(x.key, await create({
      title: x.title, body: ticketBody(x, numbers), milestone: milestone(x.milestone),
      labels: x.role ? ['type:feature', `role:${x.role}`, `P${x.priority}`, 'agent:ready'] : ['needs-owner', `P${x.priority}`],
      assignees: x.role ? [] : [process.env.GITHUB_REPOSITORY.split('/')[0]],
    }));
  }
  await api('/{repo}', { method: 'PATCH', body: { allow_auto_merge: true, delete_branch_on_merge: true, allow_merge_commit: false, allow_rebase_merge: false } });
  await api('/{repo}/environments/pulse', { method: 'PUT', body: { wait_timer: 15 } }); // the clock, see pulse.yml
  await api('/{repo}/automated-security-fixes', { method: 'PUT' }); // Dependabot PRs for known vulnerabilities at once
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
