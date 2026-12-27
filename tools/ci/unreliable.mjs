// Unreliable tests (#327): a test that failed in one run of CI and passed in another run of the same commit.
// Runs from main after each CI run (.github/workflows/unreliable-tests.yml) with the `test-results-*` artifacts
// that tools/ci/test-report.mjs wrote. Failures are kept on the data branch (`tests/<commit>/...`), passes are not:
// a later run of the same commit that passes a kept failure opens one ticket with both runs as proof.
// The artifacts come from pull requests, so they are only data: the commit, run and attempt come from the event.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const LABEL = 'unreliable-test';
const MARKER = (id) => `<!-- unreliable:${id.replaceAll('--', '- -')} -->`;
const clip = (text, length) => (String(text ?? '').length > length ? `${String(text).slice(0, length - 3)}...` : String(text ?? ''));
const code = (text) => `\`${clip(text, 300).replaceAll('`', "'").replaceAll('\n', ' ')}\``;

/** Every test-results.json below a folder; broken or foreign files are left out. */
export function readResults(folder) {
  const found = [];
  const walk = (path) => {
    if (!existsSync(path)) return;
    if (statSync(path).isDirectory()) for (const entry of readdirSync(path).sort()) walk(join(path, entry));
    else if (path.endsWith('test-results.json')) {
      try {
        const r = JSON.parse(readFileSync(path, 'utf8'));
        if (typeof r?.job === 'string' && Array.isArray(r.passed) && Array.isArray(r.failed)) found.push(r);
      } catch { /* a broken file is no result */ }
    }
  };
  walk(folder);
  return found;
}

/**
 * The records of one CI run, with the commit, run and attempt of the event instead of those in the files.
 * @param {object[]} results contents of the test-results.json files
 * @param {{sha: string, runId: string|number, attempt: number}} run
 */
export function ofRun(results, { sha, runId, attempt }) {
  return results.map((r) => ({
    job: String(r.job), sha, runId: String(runId), attempt: Number(attempt),
    passed: r.passed.filter((id) => typeof id === 'string'),
    failed: r.failed.filter((f) => typeof f?.id === 'string')
      .map(({ id, name, file, line, message }) => ({ id, name: String(name ?? id), file: String(file ?? ''), line: Number(line) || null, message: String(message ?? '') })),
  }));
}

/** The record kept on the data branch for one job: only its failures, none when it had none. */
export const failurePath = (r) => `tests/${r.sha}/${r.runId}-${r.attempt}-${r.job.replace(/[^\w.-]/g, '_')}.json`;

/**
 * Tests that failed in an earlier run of the commit and passed in this one; each test once.
 * @param {object[]} current records of this run (ofRun)
 * @param {object[]} earlier failure records of the same commit from the data branch
 * @returns {{id, name, file, line, message, failed: object, passed: object}[]}
 */
export function findUnreliable(current, earlier) {
  const passedIn = new Map();
  for (const r of current) for (const id of r.passed) if (!passedIn.has(id)) passedIn.set(id, r);
  const found = new Map();
  for (const r of earlier) {
    for (const f of r.failed ?? []) {
      const pass = passedIn.get(f.id);
      if (!pass || found.has(f.id) || r.sha !== pass.sha) continue;
      if (String(r.runId) === pass.runId && Number(r.attempt) === pass.attempt) continue;
      found.set(f.id, { ...f, failed: { job: r.job, runId: String(r.runId), attempt: Number(r.attempt) }, passed: { job: pass.job, runId: pass.runId, attempt: pass.attempt } });
    }
  }
  return [...found.values()];
}

const runLink = (repo, { runId, attempt, job }) => `[run ${runId}, attempt ${attempt}, job \`${job}\`](https://github.com/${repo}/actions/runs/${runId}/attempts/${attempt})`;

/** The ticket for one unreliable test, in the form of tools/orchestrator/sonar-tickets.mjs. */
export function ticket(finding, { repo, sha }) {
  return {
    title: clip(`Unreliable test: ${finding.name}`, 120),
    labels: [LABEL, 'type:bug', 'P2', 'role:test-writer', 'agent:ready'],
    body: [
      '## Goal',
      `The test ${code(finding.name)} in ${code(`${finding.file}${finding.line ? `:${finding.line}` : ''}`)} failed and passed on the same commit \`${sha}\`. Find the cause (time, order, shared state, randomness) and remove it.`,
      '',
      '## Proof',
      `- Failed: ${runLink(repo, finding.failed)} with ${code(finding.message || 'no message')}`,
      `- Passed: ${runLink(repo, finding.passed)}`,
      '',
      '## Acceptance criteria',
      '- [ ] The cause is named in the PR and removed; the test is neither skipped nor repeated until it passes',
      '- [ ] No sleep, retry or wider timeout hides it, and no assertion is weakened',
      '- [ ] The test passes in CI and when it runs three times in a row locally',
      '',
      '## Where to look',
      '- [`agents/playbooks/failed-ci.md`](agents/playbooks/failed-ci.md), step 4',
      '- [`agents/roles/test-writer.md`](agents/roles/test-writer.md)',
      '',
      MARKER(finding.id),
    ].join('\n'),
  };
}

/** The tickets to open: one per test that has no open ticket yet. */
export function plan(findings, openTickets, where) {
  const known = (f) => openTickets.some((t) => (t.body ?? '').includes(MARKER(f.id)));
  return findings.filter((f) => !known(f)).map((f) => ticket(f, where));
}

async function run() {
  const { api, all } = await import('../orchestrator/gh.mjs');
  const { loadRecords, saveFile } = await import('../orchestrator/run-store.mjs');
  const where = { repo: process.env.GITHUB_REPOSITORY, sha: process.env.HEAD_SHA };
  const current = ofRun(readResults(process.argv[2] ?? 'test-results'), { sha: where.sha, runId: process.env.RUN_ID, attempt: Number(process.env.RUN_ATTEMPT ?? 1) });
  if (!/^[\da-f]{40}$/.test(where.sha ?? '')) throw new Error('HEAD_SHA is no commit');
  const earlier = loadRecords({ dir: `tests/${where.sha}` });
  const findings = findUnreliable(current, earlier);
  for (const r of current.filter((x) => x.failed.length)) {
    const { passed, ...failures } = r;
    await saveFile(failurePath(r), failures, `chore(tests): ${r.failed.length} failure(s) of ${r.job} in run ${r.runId}`);
  }
  console.log(`${current.length} job(s), ${current.reduce((n, r) => n + r.failed.length, 0)} failure(s) kept, ${findings.length} unreliable test(s)`);
  if (!findings.length) return;
  const open = (await all(`/{repo}/issues?state=open&labels=${LABEL}`)).filter((t) => !t.pull_request);
  const tickets = plan(findings, open, where);
  if (tickets.length) await api('/{repo}/labels', { method: 'POST', body: { name: LABEL, color: 'd93f0b' }, allow: [422] }); // 422: exists
  for (const t of tickets) {
    console.log(t.title);
    await api('/{repo}/issues', { method: 'POST', body: t });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await run();
