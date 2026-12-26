// Runs next to an agent that repairs a PR: keeps .agent/checks.md up to date, because the agent starts at the first
// failed check while others are still running. The file .agent/checks-running exists as long as some are (checkpoint.sh).
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/name PR=12 node tools/orchestrator/checks-watch.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { all, api } from './gh.mjs';

const MINUTE = 60_000;
const RUNNING = '.agent/checks-running';

/** The newest run of every check, as text for the agent. */
export function report(sha, runs, now = new Date()) {
  const newest = new Map();
  for (const r of [...runs].sort((a, b) => a.id - b.id)) newest.set(r.name, r);
  const checks = [...newest.values()];
  const names = (match) => checks.filter(match).map((r) => r.name).sort();
  const failed = checks.filter((r) => ['failure', 'timed_out'].includes(r.conclusion)).sort((a, b) => a.name.localeCompare(b.name));
  // ci-ok only sums up the others
  const running = names((r) => r.status !== 'completed' && r.name !== 'ci-ok');
  const text = [
    `# Checks of commit ${sha.slice(0, 7)}, seen at ${now.toISOString().slice(11, 16)} UTC`,
    '## Failed', ...(failed.length ? failed.map((r) => `- ${r.name}: ${r.html_url}`) : ['- none']),
    '## Still running', ...(running.length ? running.map((n) => `- ${n}`) : ['- none']),
    '## Passed', names((r) => ['success', 'neutral', 'skipped'].includes(r.conclusion)).join(', ') || '- none',
  ].join('\n');
  return { text: `${text}\n`, running: running.length > 0 };
}

if (process.argv[1]?.endsWith('checks-watch.mjs')) {
  mkdirSync('.agent', { recursive: true });
  for (let i = 0; i < 55; i++) {
    try {
      const { head } = await api(`/{repo}/pulls/${process.env.PR}`);
      const { text, running } = report(head.sha, await all(`/{repo}/commits/${head.sha}/check-runs`, 'check_runs'));
      writeFileSync('.agent/checks.md', text);
      if (running) writeFileSync(RUNNING, '');
      else rmSync(RUNNING, { force: true });
    } catch (error) { // a short fault of the network must not end the watching
      console.log(error.message);
    }
    await new Promise((resolve) => setTimeout(resolve, MINUTE));
  }
}
