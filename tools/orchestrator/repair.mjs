// The button "Repair" (.github/workflows/repair.yml), for the owner's phone: says what is wrong, starts the automation
// again, checks that it runs, and sends an agent after the cause when it does not or when the owner describes a problem.
// Usage: READ_TOKEN=... APP_TOKEN=... GITHUB_REPOSITORY=owner/name node tools/orchestrator/repair.mjs [wait]
import { appendFileSync } from 'node:fs';
import { createIssue } from './fields.mjs';
import { all, api } from './gh.mjs';
import { hanging, healthOf, SOURCES } from './health.mjs';

const MINUTE = 60_000;
const ENOUGH_REQUESTS = 500;
export const TITLE = 'The automation does not work';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Reading uses the job token: it has a limit of its own, so the button also works when the App has no requests left. */
async function as(token, call) {
  process.env.GH_TOKEN = token;
  return call();
}
const read = (path) => as(process.env.READ_TOKEN, () => api(path));
const write = (path, body) => as(process.env.APP_TOKEN, () => api(path, { method: 'POST', body }));
const start = (file, inputs = {}) => write(`/{repo}/actions/workflows/${file}/dispatches`, { ref: 'main', inputs });

const readRuns = async () => Object.fromEntries(await Promise.all(
  Object.entries(SOURCES).map(async ([name, path]) => [name, (await read(`/{repo}${path}`)).workflow_runs]),
));

/** Whether an agent has to look for the cause: the owner says what is wrong, or starting again did not help. */
export const needsAgent = ({ problem, works, before }) => Boolean(problem) || !works || before.findings.some((f) => f.id === 'agents-crash');

export function ticketBody({ problem, before, after, run }) {
  const list = (health) => health.findings.map((f) => `- ${f.text}`).join('\n') || '- Nothing found';
  return `## Goal
Find the cause and repair it, so that the automation works again and this does not happen a second time.

## What the owner saw
${problem ? problem.split('\n').map((l) => `> ${l}`).join('\n') : 'The button "Repair" was pressed and starting again did not help.'}

## What the button found before it did anything
${list(before)}

## What was left afterwards
${list(after)}

Details: ${run}

## Acceptance criteria
- [ ] The cause is written on this ticket, with the log line or number that proves it
- [ ] The cause is repaired; no check is weakened or removed
- [ ] A test would catch the same cause earlier, where that is possible, and \`docs/lessons/\` has a lesson about it`;
}

export function summary({ before, after, done, works, ticket, on }) {
  const lines = [`# ${!on ? 'The agents are switched off' : works && after.level !== 'stopped' ? 'It works again' : 'Not repaired yet'}`, ''];
  if (!on) return [...lines, 'The variable `AGENTS_ENABLED` is not `true`. Nobody but the owner switches them on: Settings → Secrets and variables → Actions → Variables.'].join('\n');
  lines.push('## What was wrong', ...(before.findings.length ? before.findings.map((f) => `- ${f.text}`) : ['- Nothing: everything was running.']), '');
  lines.push('## What was done', ...done.map((d) => `- ${d}`), '');
  const left = after.findings.filter((f) => f.level === 'warning');
  if (left.length) lines.push('## Still to watch', ...left.map((f) => `- ${f.text}`), '');
  if (ticket) lines.push('## An agent looks for the cause', `Ticket #${ticket}. Its pull request is tested and merged like any other.`, '');
  return lines.join('\n');
}

/** Waits until the App may ask GitHub again. Its limit is renewed every hour; asking for the limit costs nothing. */
async function waitForRequests() {
  for (let i = 0; i < 3; i++) {
    const { remaining, reset } = (await as(process.env.APP_TOKEN, () => api('/rate_limit'))).resources.core;
    console.log(`Requests to GitHub left this hour: ${remaining}`);
    if (remaining >= ENOUGH_REQUESTS) return;
    const ms = Math.max(0, reset * 1000 - Date.now()) + 15_000;
    console.log(`::notice::No requests to GitHub are left. Waiting ${Math.ceil(ms / MINUTE)} minutes until the limit is renewed; nothing needs to be done.`);
    await pause(ms);
  }
}

/** Whether a run of the orchestrator that began after `since` succeeds within ten minutes. */
async function orchestratorWorks(since) {
  for (let i = 0; i < 30; i++) {
    await pause(20_000);
    const { workflow_runs: runs } = await read(`/{repo}${SOURCES.orchestrator}`);
    const own = runs.filter((r) => Date.parse(r.created_at) >= since && r.status === 'completed');
    if (own.some((r) => r.conclusion === 'success')) return true;
    if (own.filter((r) => r.conclusion === 'failure').length >= 2) return false;
  }
  return false;
}

async function sendAgent(text) {
  const open = (await as(process.env.APP_TOKEN, () => all('/{repo}/issues?state=open'))).find((i) => i.title === TITLE);
  if (open) await write(`/{repo}/issues/${open.number}/comments`, { body: text });
  const { number } = open ?? await as(process.env.APP_TOKEN, () => createIssue({
    title: TITLE, labels: ['type:bug', 'P0', 'role:debugger', 'agent:ready'], body: text,
  }));
  // Started here, because the orchestrator may be what is broken
  await start('agent.yml', { role: 'debugger', issue: String(number), reason: 'start' });
  return number;
}

async function main() {
  const now = Date.now();
  const problem = (process.env.PROBLEM ?? '').trim().slice(0, 2000);
  const runs = await readRuns();
  const before = healthOf(runs, now);
  const done = [];
  const on = process.env.AGENTS_ENABLED === 'true';
  const attempt = async (text, action) => {
    try {
      await action();
      done.push(text);
    } catch (error) { // the other steps can still help
      console.log(`::error::${text}: ${error.message}`);
      done.push(`**Did not work:** ${text}`);
    }
  };
  let works = false;
  let ticket = null;
  let after = before;
  if (on) {
    const hung = hanging(runs, now);
    for (const r of hung) await attempt(`Cancelled a run that hung: ${r.name}`, () => write(`/{repo}/actions/runs/${r.id}/cancel`));
    if (!runs.pulse.some((r) => r.status !== 'completed' && !hung.includes(r))) await attempt('Started the clock (Pulse)', () => start('pulse.yml'));
    await attempt('Started the search for stuck work (Unstick)', () => start('unstick.yml'));
    await attempt('Started the orchestrator', () => start('orchestrator.yml'));
    works = await orchestratorWorks(now);
    done.push(works ? 'Checked: the orchestrator decides again' : '**The orchestrator still does not work**');
    after = healthOf(await readRuns(), Date.now());
    // Earlier failures stay in the list for a while; what counts is that it has just worked.
    if (works) {
      after.findings = after.findings.filter((f) => !f.id.startsWith('orchestrator-'));
      if (after.level === 'stopped' && !after.findings.some((f) => f.level === 'stopped')) after.level = after.findings.length ? 'warning' : 'ok';
    }
    if (needsAgent({ problem, works, before })) {
      const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id } = process.env;
      await attempt('Sent an agent after the cause', async () => {
        ticket = await sendAgent(ticketBody({ problem, before, after, run: `${server}/${repo}/actions/runs/${id}` }));
      });
    }
  }
  const text = summary({ before, after, done, works, ticket, on });
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  if (!works || after.level === 'stopped') process.exitCode = 1; // red on the phone
}

if (process.argv[1]?.endsWith('repair.mjs')) await (process.argv[2] === 'wait' ? waitForRequests() : main());
