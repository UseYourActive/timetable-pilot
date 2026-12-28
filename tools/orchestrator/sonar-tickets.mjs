// Turns findings that SonarQube already reported on main into tickets: the most serious first, at most
// three open at a time, no finding twice. plan() is a pure function (tested); the rest reads SonarQube
// Cloud and GitHub and opens the tickets.
// Usage: SONAR_TOKEN=... SONAR_PROJECT_KEY=... GH_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/sonar-tickets.mjs [--dry-run]
import { all, api } from './gh.mjs';
import { createIssue } from './fields.mjs';

export const LABEL = 'sonarqube';
export const MAX_OPEN = 3;
/** A ticket stays small enough for one run. */
export const MAX_PER_TICKET = 15;
const MARK = /<!-- sonar:([^>]*) -->/;
/** Higher is more serious. Covers both the new impact severities and the older issue severities. */
const RANK = { BLOCKER: 5, HIGH: 4, CRITICAL: 4, MEDIUM: 3, MAJOR: 3, LOW: 2, MINOR: 2, INFO: 1 };
const PRIORITY = { 5: 'P1', 4: 'P1', 3: 'P2' }; // among sonarqube tickets only: decide.mjs starts them after all other work

export const rankOf = (finding) => RANK[finding.severity] ?? 0;
/** Keys of the findings a ticket was written for, from the marker in its body. */
export const keysOf = (body) => (body?.match(MARK)?.[1] ?? '').split(',').filter(Boolean);

/**
 * @param {object} input findings ({ key, rule, severity, file, line, message }), tickets (earlier tickets of this
 *   script: { state, body }), limit (most open at a time)
 * @returns {object[]} tickets to open now ({ title, body, labels }), the most serious first
 */
export function plan({ findings, tickets, limit = MAX_OPEN }) {
  const slots = limit - tickets.filter((t) => t.state === 'open').length;
  if (slots <= 0) return [];
  const done = new Set(tickets.flatMap((t) => keysOf(t.body))); // open or closed: never the same finding twice
  const byRule = new Map();
  for (const f of findings) {
    if (done.has(f.key)) continue;
    // Client and server go to different builders
    const group = `${f.rule} ${f.file.startsWith('frontend/') ? 'frontend' : 'backend'}`;
    byRule.set(group, [...(byRule.get(group) ?? []), f]);
  }
  const groups = [];
  for (const list of byRule.values()) {
    list.sort((a, b) => rankOf(b) - rankOf(a) || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
    for (let i = 0; i < list.length; i += MAX_PER_TICKET) groups.push(list.slice(i, i + MAX_PER_TICKET));
  }
  const rank = (g) => Math.max(...g.map(rankOf));
  groups.sort((a, b) => rank(b) - rank(a) || b.length - a.length || a[0].rule.localeCompare(b[0].rule) || a[0].file.localeCompare(b[0].file));
  return groups.slice(0, slots).map(toTicket);
}

function toTicket(group) {
  const [first] = group;
  const frontend = first.file.startsWith('frontend/');
  const where = group.map((f) => `- [ ] \`${f.file}${f.line ? `:${f.line}` : ''}\` (${f.severity}): ${f.message}`);
  return {
    title: `Fix SonarQube rule ${first.rule}${frontend ? ' in the client' : ''}: ${first.message}`.slice(0, 120),
    labels: [LABEL, 'type:bug', PRIORITY[Math.max(...group.map(rankOf))] ?? 'P3', `role:${frontend ? 'frontend' : 'backend'}-developer`, 'agent:ready'],
    body: [
      '## Goal',
      `SonarQube reports ${group.length} older finding(s) of rule \`${first.rule}\` on \`main\`. Fix them in the code.`,
      '',
      '## Findings',
      ...where,
      '',
      '## Acceptance criteria',
      '- [ ] Every finding above is fixed in the code; none is marked "won\'t fix" or "false positive"',
      '- [ ] No test, threshold or quality gate is weakened',
      '- [ ] The SonarQube tools (`search_sonar_issues_in_projects` with `pullRequest` set to the number of the PR for this ticket) show none of them on the PR',
      '',
      '## Where to look',
      `Rule: \`${first.rule}\` (\`show_rule\` in the SonarQube tools explains it).`,
      '',
      `<!-- sonar:${group.map((f) => f.key).join(',')} -->`,
    ].join('\n'),
  };
}

/** The impact severity where SonarQube Cloud has one, else the older severity. */
export function fromSonar(issue, projectKey) {
  const impacts = issue.impacts ?? [];
  const severity = impacts.map((i) => i.severity).sort((a, b) => (RANK[b] ?? 0) - (RANK[a] ?? 0))[0] ?? issue.severity;
  return {
    key: issue.key, rule: issue.rule, severity, line: issue.line,
    file: issue.component.startsWith(`${projectKey}:`) ? issue.component.slice(projectKey.length + 1) : issue.component,
    message: issue.message,
  };
}

async function sonarFindings(projectKey) {
  const found = [];
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ componentKeys: projectKey, branch: 'main', issueStatuses: 'OPEN,CONFIRMED', ps: '500', p: String(page) });
    const response = await fetch(`https://sonarcloud.io/api/issues/search?${query}`, { headers: { authorization: `Bearer ${process.env.SONAR_TOKEN}` } });
    if (!response.ok) throw new Error(`SonarQube issues: ${response.status} ${await response.text()}`);
    const data = await response.json();
    found.push(...data.issues.map((i) => fromSonar(i, projectKey)));
    if (data.issues.length < 500 || found.length >= 10_000) return found; // the API stops at 10 000
  }
}

if (process.argv[1]?.endsWith('sonar-tickets.mjs')) {
  const [findings, tickets] = await Promise.all([
    sonarFindings(process.env.SONAR_PROJECT_KEY),
    all(`/{repo}/issues?state=all&labels=${LABEL}`),
  ]);
  const planned = plan({ findings, tickets: tickets.filter((t) => !t.pull_request) });
  if (planned.length && !process.argv.includes('--dry-run')) {
    await api('/{repo}/labels', { method: 'POST', body: { name: LABEL, color: '4e9bcd' }, allow: [422] }); // 422: exists already
  }
  if (!planned.length) console.log(`Nothing to open (${findings.length} findings on main)`);
  for (const ticket of planned) {
    console.log(ticket.title);
    if (!process.argv.includes('--dry-run')) await createIssue(ticket);
  }
}
