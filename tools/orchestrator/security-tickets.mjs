// Turns open code scanning alerts of GitHub (CodeQL, "Security and quality", and the weekly OpenSSF Scorecard of
// scorecard.yml, #332) on main into tickets: one per rule and builder. Scorecard checks that we decided against are
// left out (SCORECARD_ACCEPTED, each with its reason), so they do not come back as tickets every week. Critical, high and medium alerts have no limit, because a security problem does not wait behind others.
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

/** The tool name of Scorecard in its code scanning alerts. */
export const SCORECARD = 'Scorecard';

/**
 * Scorecard checks we decided against, with the reason; their alerts never become tickets. Every other Scorecard
 * check (pinned dependencies, token permissions, dangerous workflows, security policy, ...) is repaired like CodeQL.
 */
export const SCORECARD_ACCEPTED = {
  CodeReviewID: 'Agents merge their own PRs after an agent review and a green ci-ok; human approvals are not required (ADR 0011, docs/agents/README.md).',
  BranchProtectionID: 'Its points need required approvals and an admin token; main is protected by the checks ci-ok and gate-guard instead.',
  MaintainedID: 'Counts the age and activity of the repository over 90 days; nothing a ticket could repair.',
  CIIBestPracticesID: 'The OpenSSF Best Practices badge is a self-assessment on an outside site that only the owner can fill in.',
  FuzzingID: 'Not planned for a thesis project; property-based tests (jqwik) and mutation tests cover the planning rules instead.',
  SignedReleasesID: 'Releases are container images; their proof of origin is an attestation checked with gh attestation verify (#333), not a signature file Scorecard looks for.',
  ContributorsID: 'Counts the organisations of the contributors; a single-author thesis cannot change it.',
};

/** Numbers of the alerts a ticket was written for, from the marker in its body. */
export const alertsOf = (body) => (body?.match(MARK)?.[1] ?? '').split(',').filter(Boolean).map(Number);

/** Only what the ticket needs. */
export function fromGitHub(alert) {
  const { location, message } = alert.most_recent_instance;
  return {
    tool: alert.tool?.name ?? 'CodeQL', number: alert.number, rule: alert.rule.id, name: alert.rule.description ?? alert.rule.id,
    severity: alert.rule.security_severity_level ?? alert.rule.severity,
    file: location.path, line: location.start_line, message: message.text.replace(/\s+/g, ' ').slice(0, 300), url: alert.html_url,
  };
}

/**
 * @param {object} input now, alerts (open on main), tickets (earlier ones: { state, body, closedAt, labels }).
 *   scannedAt: when Scorecard last looked at main.
 *   An alert that is still open a day after its ticket was closed gets a new ticket: the repair did not work. An alert
 *   of the weekly Scorecard also waits for a scan after the closing; before that it only shows the old state (#839).
 * @returns {object[]} tickets to open now ({ title, body, labels }), the most serious first; P3 ones only up to LOW_OPEN open
 */
export function plan({ now, alerts, tickets, scannedAt = now }) {
  const numbers = (which) => new Set(tickets.filter((t) => t.state === 'open' || which(t)).flatMap((t) => alertsOf(t.body)));
  const covered = numbers((t) => now - t.closedAt < DAY);
  const notScannedAgain = numbers((t) => t.closedAt >= scannedAt);
  const groups = new Map();
  for (const alert of alerts) {
    if (covered.has(alert.number) || (alert.tool === SCORECARD && notScannedAgain.has(alert.number))) continue;
    if (alert.tool === SCORECARD && Object.hasOwn(SCORECARD_ACCEPTED, alert.rule)) continue;
    const key = `${alert.rule} ${alert.file.startsWith('frontend/')}`;
    groups.set(key, [...(groups.get(key) ?? []), alert]);
  }
  const planned = [...groups.values()].map(toTicket).sort((a, b) => ORDER.indexOf(a.labels[2]) - ORDER.indexOf(b.labels[2]));
  let room = LOW_OPEN - tickets.filter((t) => t.state === 'open' && t.labels?.includes('P3')).length;
  return planned.filter((t) => t.labels[2] !== 'P3' || room-- > 0);
}

function toTicket(group) {
  const [first] = group;
  const scorecard = first.tool === SCORECARD;
  const tool = scorecard ? 'OpenSSF Scorecard' : 'CodeQL';
  const role = first.file.startsWith('frontend/') ? 'frontend-developer' : 'backend-developer';
  const priority = ORDER.find((p) => group.some((a) => priorityOf(a) === p));
  return {
    title: `Security: ${first.name} (${first.rule})`.slice(0, 120),
    labels: [LABEL, 'type:bug', priority, `role:${role}`, 'agent:ready'],
    body: [
      '## Goal',
      `${tool} reports ${group.length} open alert(s) of rule \`${first.rule}\` on \`main\`. Repair the cause in the code.`,
      '',
      '## Alerts',
      ...group.map((a) => `- [#${a.number}](${a.url}) \`${a.file}:${a.line}\` (${a.severity}): ${a.message}`),
      '',
      '## Suggested steps',
      scorecard
        ? `1. Read the explanation: https://github.com/ossf/scorecard/blob/main/docs/checks.md (the check \`${first.rule.replace(/ID$/, '')}\`).`
        : `1. Read the explanation: https://codeql.github.com/codeql-query-help/ (search for \`${first.rule}\`).`,
      '2. Write a test with an input that shows the problem.',
      '3. Repair it, and look for the same pattern in other files.',
      '',
      '## Acceptance criteria',
      '- [ ] Every alert above is repaired in the code; none is dismissed or excluded from the analysis',
      '- [ ] A test uses an input that failed before',
      '- [ ] The same pattern is nowhere else in the repository',
      '',
      '## References',
      scorecard
        ? 'Scorecard runs weekly on `main` (scorecard.yml); the alerts above close at its next run after the merge. A check we decide against goes into `SCORECARD_ACCEPTED` of `tools/orchestrator/security-tickets.mjs` with its reason.'
        : 'The check "CodeQL" on the PR shows new alerts. The alerts above close by themselves after the merge.',
      '',
      `<!-- code-scanning:${group.map((a) => a.number).join(',')} -->`,
    ].join('\n'),
  };
}

/** The App may not read code scanning, so this uses the token of the workflow. */
async function codeScanning(query) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/code-scanning/${query}`, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.ALERTS_TOKEN}` },
  });
  if (!response.ok) throw new Error(`Code scanning ${query}: ${response.status} ${await response.text()}`);
  return response.json();
}

async function openAlerts() {
  const found = [];
  for (let page = 1; ; page++) {
    const chunk = await codeScanning(`alerts?state=open&ref=refs/heads/main&per_page=100&page=${page}`);
    found.push(...chunk.map(fromGitHub));
    if (chunk.length < 100) return found;
  }
}

/** When Scorecard last looked at main; undefined when it never did. GitHub lists the newest analysis first. */
async function lastScorecardScan() {
  const [newest] = await codeScanning(`analyses?tool_name=${SCORECARD}&ref=refs/heads/main&per_page=1`);
  return newest && Date.parse(newest.created_at);
}

if (process.argv[1]?.endsWith('security-tickets.mjs')) {
  const [alerts, scannedAt, tickets] = await Promise.all([openAlerts(), lastScorecardScan(), all(`/{repo}/issues?state=all&labels=${LABEL}`)]);
  const planned = plan({
    now: Date.now(), alerts, scannedAt,
    tickets: tickets.filter((t) => !t.pull_request).map((t) => ({ state: t.state, body: t.body, closedAt: Date.parse(t.closed_at), labels: t.labels.map((l) => l.name ?? l) })),
  });
  console.log(`${alerts.length} open alerts, ${planned.length} new tickets`);
  for (const ticket of planned) {
    console.log(ticket.title);
    if (!process.argv.includes('--dry-run')) await createIssue(ticket);
  }
}
