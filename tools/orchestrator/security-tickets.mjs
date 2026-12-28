// Turns open code scanning alerts of GitHub (CodeQL, "Security and quality") on main into tickets: one per rule and
// builder. Critical, high and medium alerts have no limit, because a security problem does not wait behind others.
// Low ones (from the security-extended rules: low, note, recommendation) get P3, and at most LOW_OPEN of them are open at
// once, so that they never flood the queue. plan() is a pure function (tested).
// Usage: ALERTS_TOKEN=... GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/security-tickets.mjs [--dry-run]
import { all, api } from './gh.mjs';
import { createIssue } from './fields.mjs';

export const LABEL = 'security';
const DAY = 86_400_000;
const MARK = /<!-- code-scanning:([^>]*) -->/;
const PRIORITY = { critical: 'P0', high: 'P1', error: 'P1', medium: 'P2', warning: 'P2' };
const ORDER = ['P0', 'P1', 'P2', 'P3'];
const priorityOf = (alert) => PRIORITY[alert.severity] ?? 'P3';
/** Open tickets of priority P3 at most at the same time. */
export const LOW_OPEN = 3;

/** Numbers of the alerts a ticket was written for, from the marker in its body. */
export const alertsOf = (body) => (body?.match(MARK)?.[1] ?? '').split(',').filter(Boolean).map(Number);

/** Only what the ticket needs. */
export function fromGitHub(alert) {
  const { location, message } = alert.most_recent_instance;
  return {
    number: alert.number, rule: alert.rule.id, name: alert.rule.description ?? alert.rule.id,
    severity: alert.rule.security_severity_level ?? alert.rule.severity,
    file: location.path, line: location.start_line, message: message.text.replace(/\s+/g, ' ').slice(0, 300), url: alert.html_url,
  };
}

/**
 * @param {object} input now, alerts (open on main), tickets (earlier ones: { state, body, closedAt, labels }).
 *   An alert that is still open a day after its ticket was closed gets a new ticket: the repair did not work.
 * @returns {object[]} tickets to open now ({ title, body, labels }), the most serious first; P3 ones only up to LOW_OPEN open
 */
export function plan({ now, alerts, tickets }) {
  const covered = new Set(tickets.filter((t) => t.state === 'open' || now - t.closedAt < DAY).flatMap((t) => alertsOf(t.body)));
  const groups = new Map();
  for (const alert of alerts) {
    if (covered.has(alert.number)) continue;
    const key = `${alert.rule} ${alert.file.startsWith('frontend/')}`;
    groups.set(key, [...(groups.get(key) ?? []), alert]);
  }
  const planned = [...groups.values()].map(toTicket).sort((a, b) => ORDER.indexOf(a.labels[2]) - ORDER.indexOf(b.labels[2]));
  let room = LOW_OPEN - tickets.filter((t) => t.state === 'open' && t.labels?.includes('P3')).length;
  return planned.filter((t) => t.labels[2] !== 'P3' || room-- > 0);
}

function toTicket(group) {
  const [first] = group;
  const role = first.file.startsWith('frontend/') ? 'frontend-developer' : 'backend-developer';
  const priority = ORDER.find((p) => group.some((a) => priorityOf(a) === p));
  return {
    title: `Security: ${first.name} (${first.rule})`.slice(0, 120),
    labels: [LABEL, 'type:bug', priority, `role:${role}`, 'agent:ready'],
    body: [
      '## Goal',
      `CodeQL reports ${group.length} open alert(s) of rule \`${first.rule}\` on \`main\`. Repair the cause in the code.`,
      '',
      '## Alerts',
      ...group.map((a) => `- [#${a.number}](${a.url}) \`${a.file}:${a.line}\` (${a.severity}): ${a.message}`),
      '',
      '## Suggested steps',
      `1. Read the explanation: https://codeql.github.com/codeql-query-help/ (search for \`${first.rule}\`).`,
      '2. Write a test with an input that shows the problem.',
      '3. Repair it, and look for the same pattern in other files.',
      '',
      '## Acceptance criteria',
      '- [ ] Every alert above is repaired in the code; none is dismissed or excluded from the analysis',
      '- [ ] A test uses an input that failed before',
      '- [ ] The same pattern is nowhere else in the repository',
      '',
      '## References',
      'The check "CodeQL" on the PR shows new alerts. The alerts above close by themselves after the merge.',
      '',
      `<!-- code-scanning:${group.map((a) => a.number).join(',')} -->`,
    ].join('\n'),
  };
}

/** The App may not read alerts, so this uses the token of the workflow. */
async function openAlerts() {
  const found = [];
  for (let page = 1; ; page++) {
    const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/code-scanning/alerts?state=open&ref=refs/heads/main&per_page=100&page=${page}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.ALERTS_TOKEN}` },
    });
    if (!response.ok) throw new Error(`Code scanning alerts: ${response.status} ${await response.text()}`);
    const chunk = await response.json();
    found.push(...chunk.map(fromGitHub));
    if (chunk.length < 100) return found;
  }
}

if (process.argv[1]?.endsWith('security-tickets.mjs')) {
  const [alerts, tickets] = await Promise.all([openAlerts(), all(`/{repo}/issues?state=all&labels=${LABEL}`)]);
  const planned = plan({
    now: Date.now(), alerts,
    tickets: tickets.filter((t) => !t.pull_request).map((t) => ({ state: t.state, body: t.body, closedAt: Date.parse(t.closed_at), labels: t.labels.map((l) => l.name ?? l) })),
  });
  console.log(`${alerts.length} open alerts, ${planned.length} new tickets`);
  for (const ticket of planned) {
    console.log(ticket.title);
    if (!process.argv.includes('--dry-run')) await createIssue(ticket);
  }
}
