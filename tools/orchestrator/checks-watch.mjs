// Runs next to an agent that repairs a PR: keeps .agent/checks.md up to date, because the agent starts at the first
// failed check while others are still running. The file .agent/checks-running exists as long as some are (checkpoint.sh).
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name PR=12 node tools/orchestrator/checks-watch.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { all, api } from './gh.mjs';

const MINUTE = 60_000;
const RUNNING = '.agent/checks-running';

/**
 * The newest run of every check, as text for the agent. The gate guard is a commit status, not a check run; the other
 * statuses are the reviews, which are no checks. Only check runs count as running.
 * @param {object[]} statuses of the commit, newest first
 */
export function report(sha, runs, statuses = [], now = new Date()) {
  const newest = new Map();
  for (const r of [...runs].sort((a, b) => a.id - b.id)) newest.set(r.name, r);
  const checks = [...newest.values()];
  const names = (match) => checks.filter(match).map((r) => r.name).sort();
  const guard = statuses.find((s) => s.context === 'gate-guard');
  const failed = checks.filter((r) => ['failure', 'timed_out'].includes(r.conclusion)).map((r) => `- ${r.name}: ${r.html_url}`);
  if (guard?.state === 'failure') failed.push(`- gate-guard: ${(guard.description ?? '').replace(/\s+/g, ' ')} ${guard.target_url ?? ''}`.trimEnd());
  const passed = names((r) => ['success', 'neutral', 'skipped'].includes(r.conclusion));
  if (guard?.state === 'success') passed.push('gate-guard');
  // ci-ok only sums up the others
  const running = names((r) => r.status !== 'completed' && r.name !== 'ci-ok');
  const text = [
    `# Checks of commit ${sha.slice(0, 7)}, seen at ${now.toISOString().slice(11, 16)} UTC`,
    '## Failed', ...(failed.length ? failed.sort() : ['- none']),
    '## Still running', ...(running.length ? running.map((n) => `- ${n}`) : ['- none']),
    '## Passed', passed.sort().join(', ') || '- none',
  ].join('\n');
  return { text: `${text}\n`, running: running.length > 0 };
}

if (process.argv[1]?.endsWith('checks-watch.mjs')) {
  mkdirSync('.agent', { recursive: true });
  for (let i = 0; i < 55; i++) {
    try {
      const { head } = await api(`/{repo}/pulls/${process.env.PR}`);
      const [runs, statuses] = await Promise.all([all(`/{repo}/commits/${head.sha}/check-runs`, 'check_runs'), all(`/{repo}/commits/${head.sha}/statuses`)]);
      const { text, running } = report(head.sha, runs, statuses);
      writeFileSync('.agent/checks.md', text);
      if (running) writeFileSync(RUNNING, '');
      else rmSync(RUNNING, { force: true });
    } catch (error) { // a short fault of the network must not end the watching
      console.log(error.message);
    }
    await new Promise((resolve) => setTimeout(resolve, MINUTE));
  }
}
