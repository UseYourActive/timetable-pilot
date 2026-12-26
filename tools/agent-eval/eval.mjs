// Runs the example tasks with one set of roles and judges every result. Needs a full clone (the tasks start
// at old commits), the command line of the agent, and its plan token or API key in the environment.
//
//   node tools/agent-eval/eval.mjs plan --mode small                          which tasks, within the limits of budget.mjs
//   node tools/agent-eval/eval.mjs plan --mode change --changed changed.txt
//   node tools/agent-eval/eval.mjs run --roles agents/roles --tasks a,b --out runs.json
//   node tools/agent-eval/eval.mjs report --mode small --runs runs.json       table against the stored results of main
//   node tools/agent-eval/eval.mjs store --mode small --runs runs.json        keeps the results on the data branch
import { spawnSync, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildPrompt, modeOf, SCHEMAS } from '../orchestrator/run-result.mjs';
import { judgeBuild, judgeReview, judgeTickets, readTickets } from './judge.mjs';
import { loadRecords, saveFile } from '../orchestrator/run-store.mjs';
import { baseline, choose, MODES, PER_RUN_USD } from './budget.mjs';
import { changedRoles, formatComparison, tasksFor, worseTasks } from './report.mjs';
import { loadTasks } from './tasks.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(here, '..', '..');
const thisRun = process.env.GITHUB_RUN_ID;
/** The stored results of main for the tasks in these runs. */
const storedFor = (runs) => {
  const known = baseline(loadRecords({ dir: 'evals' }), thisRun);
  return [...new Set(runs.map((r) => r.task))].flatMap((id) => known.get(id) ?? []);
};
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const TICKET_NOTE = 'This is an evaluation without GitHub access. Instead of creating issues, write each ticket to '
  + '`.agent/tickets/<n>.md`: first line `# <title>`, second line `Labels: <label>, <label>`, then the body. Change no other files.';
const REASON = { build: 'start', review: 'review-needed', tickets: 'idea' };
const SCHEMA = { ...SCHEMAS, tickets: SCHEMAS.tickets };

/** The ticket, the scope of the task and, for builders, the names the hidden tests use. */
export function contextOf(task) {
  const read = (f) => readFileSync(join(task.dir, f), 'utf8').trim();
  if (task.kind === 'tickets') return `# Idea\n\n${read(task.idea)}${task.improvement ? '\n\nLabels of the idea: idea, improvement' : ''}`;
  const parts = [read(task.ticket)];
  if (task.kind === 'build') {
    parts.push('## Comment by the owner', `Scope of this run: ${task.scope}`, 'Interface that the checks use:', ...task.interface.map((l) => `- ${l}`));
  } else {
    parts.push(`# PR #${task.pr}`, `Closes #${task.source.match(/#(\d+)/)[1]}`);
  }
  return parts.join('\n\n');
}

/**
 * A fresh repository with only the history up to the task's commit, and the roles under test where the prompt expects
 * them. Nothing newer than the task reaches the agent: no remote to fetch from, no other branch or tag, and `origin/main`
 * is the start commit (the base for reviews), so the merged solution, its tests and these tasks cannot be looked up.
 */
export function prepare(task, roles, source = repo) {
  const dir = mkdtempSync(join(tmpdir(), `eval-${task.id}-`));
  git(dir, 'init', '-q');
  const start = task.kind === 'review' ? task.base : task.commit;
  git(dir, 'fetch', '-q', '--no-tags', source, ...(task.kind === 'review' ? [task.base, task.head] : [task.commit]));
  rmSync(join(dir, '.git', 'FETCH_HEAD'), { force: true });
  if (task.kind === 'review') {
    git(dir, 'checkout', '-q', '-B', 'pr', task.head);
    if (task.defect) {
      git(dir, 'apply', join(task.dir, task.defect));
      git(dir, '-c', 'user.name=eval', '-c', 'user.email=eval@example.invalid', 'commit', '-qam', 'fix: address review comments');
    }
  } else {
    git(dir, 'checkout', '-q', '-B', `feature/eval-${task.id}`, task.commit);
  }
  git(dir, 'update-ref', 'refs/remotes/origin/main', start);
  git(dir, 'config', 'user.name', 'eval');
  git(dir, 'config', 'user.email', 'eval@example.invalid');
  cpSync(roles, join(dir, '.control', 'agents', 'roles'), { recursive: true });
  mkdirSync(join(dir, '.agent'), { recursive: true });
  writeFileSync(join(dir, '.agent', 'context.md'), contextOf(task));
  writeFileSync(join(dir, '.agent', 'progress.md'), '');
  return dir;
}

function model(dir, task, { perRunUsd, modelName, timeoutMs }) {
  const mode = modeOf(task.role);
  const prompt = [buildPrompt({ role: task.role, reason: REASON[task.kind], pr: task.pr }), ...(mode === 'tickets' ? [TICKET_NOTE] : [])].join('\n');
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  for (const k of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) if (process.env[k]) env[k] = process.env[k];
  const run = spawnSync('claude', [
    '-p', prompt, '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA[mode]),
    '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Grep,Glob,Edit,Write',
    '--max-budget-usd', String(perRunUsd), '--no-session-persistence', ...(modelName ? ['--model', modelName] : []),
  ], { cwd: dir, env, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  let out = {};
  try { out = JSON.parse(run.stdout); } catch { /* crashed or timed out: no answer, the judge decides */ }
  let result = out.structured_output ?? null;
  if (!result && typeof out.result === 'string') { try { result = JSON.parse(out.result); } catch { result = null; } }
  return { result, costUsd: Number.isFinite(out.total_cost_usd) ? out.total_cost_usd : null, turns: out.num_turns ?? null, error: run.error?.code ?? (run.status ? `exit ${run.status}` : null) };
}

function judge(task, dir, result) {
  if (task.kind === 'build') return judgeBuild({ dir, taskDir: task.dir, task });
  if (task.kind === 'review') return judgeReview({ result, task });
  const files = new Set(git(dir, 'ls-tree', '-r', '--name-only', task.commit).split('\n'));
  const folders = new Set([...files].flatMap((f) => f.split('/').slice(0, -1).map((_, i, p) => p.slice(0, i + 1).join('/'))));
  return judgeTickets({ tickets: readTickets(dir), task, exists: (p) => files.has(p) || folders.has(p.replace(/\/$/, '')) });
}

async function run(opts) {
  const all = loadTasks(join(here, 'tasks'));
  const ids = opts.tasks ? opts.tasks.split(',').filter(Boolean) : all.map((t) => t.id);
  const runs = [];
  for (const task of all.filter((t) => ids.includes(t.id))) {
    for (let attempt = 1; attempt <= Number(opts.repeat); attempt++) {
      const dir = prepare(task, resolve(opts.roles));
      try {
        const answer = model(dir, task, { perRunUsd: Number(opts['per-run-usd']), modelName: opts.model, timeoutMs: Number(opts['timeout-min']) * 60_000 });
        // No answer after at most one turn: the limit of the plan or a login problem, which says nothing about the role.
        // The other tasks would end the same way.
        if (!answer.result && (answer.turns ?? 0) <= 1) {
          runs.push({ task: task.id, role: task.role, attempt, score: null, checks: [], costUsd: answer.costUsd, turns: answer.turns, error: answer.error ?? 'no answer' });
          writeFileSync(opts.out, JSON.stringify(runs, null, 2));
          console.log(`::warning::${task.id}: the model gave no answer (${answer.error ?? 'limit or login'}); stopped`);
          return;
        }
        const verdict = judge(task, dir, answer.result);
        runs.push({ task: task.id, role: task.role, attempt, score: verdict.score, checks: verdict.checks, costUsd: answer.costUsd, turns: answer.turns, error: answer.error });
        console.log(`${task.id} #${attempt}: ${Math.round(verdict.score * 100)}% ($${(answer.costUsd ?? 0).toFixed(2)})`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      writeFileSync(opts.out, JSON.stringify(runs, null, 2)); // kept after every run, so a cancelled job still reports
    }
  }
}

const { positionals: [command], values: opts } = parseArgs({
  allowPositionals: true,
  options: {
    roles: { type: 'string', default: join(repo, 'agents', 'roles') }, tasks: { type: 'string', default: '' },
    repeat: { type: 'string', default: '1' }, 'per-run-usd': { type: 'string', default: String(PER_RUN_USD) }, model: { type: 'string', default: '' },
    'timeout-min': { type: 'string', default: '25' }, out: { type: 'string', default: 'eval.json' },
    mode: { type: 'string', default: 'small' }, runs: { type: 'string', default: 'eval.json' }, changed: { type: 'string' },
  },
});
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (command === 'run') await run(opts);
  else if (command === 'plan') {
    const roles = readdirSync(join(repo, 'agents', 'roles')).map((f) => f.replace(/\.md$/, ''));
    const tasks = loadTasks(join(here, 'tasks'));
    const changed = () => readFileSync(opts.changed, 'utf8').split('\n').filter(Boolean);
    const fitting = opts.mode === 'change' ? tasksFor(tasks, changedRoles(changed(), roles)) : tasks;
    const plan = choose({ mode: opts.mode, tasks: fitting, evals: loadRecords({ dir: 'evals' }), now: Date.now(), run: thisRun });
    console.log(JSON.stringify({ ...plan, tasks: plan.tasks.join(',') }));
  } else if (command === 'report') {
    const after = JSON.parse(readFileSync(opts.runs, 'utf8'));
    const before = storedFor(after);
    console.log(formatComparison({ before, after, budgetUsd: MODES[opts.mode].usd }));
    // The weekly test ends red, so that unstick.mjs repeats it once and then writes a ticket.
    if (opts.mode === 'small' && worseTasks(before, after).length) process.exitCode = 3;
  } else if (command === 'store') {
    const at = new Date().toISOString();
    const runs = JSON.parse(readFileSync(opts.runs, 'utf8'));
    const path = `evals/${at.slice(0, 10)}/${thisRun}-${process.env.GITHUB_RUN_ATTEMPT}.json`;
    console.log(await saveFile(path, { mode: opts.mode, at, run: thisRun, worse: worseTasks(storedFor(runs), runs), runs }, `chore(evals): ${opts.mode} test of the agents`));
  } else {
    console.error('usage: eval.mjs run|plan|report|store (see the head of the file)');
    process.exit(2);
  }
}
