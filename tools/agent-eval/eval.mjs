// Runs the example tasks with one set of roles and judges every result. Needs a full clone (the tasks start
// at old commits), the `claude` command and ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN.
//
//   node tools/agent-eval/eval.mjs run --roles agents/roles --tasks a,b --repeat 2 --per-run-usd 2 --out main.json
//   node tools/agent-eval/eval.mjs report --before main.json --after branch.json --budget 40
//   node tools/agent-eval/eval.mjs plan --changed changed.txt --repeat 2 --budget 40 --per-run-usd 2
import { spawnSync, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildPrompt, modeOf, SCHEMAS } from '../orchestrator/run-result.mjs';
import { judgeBuild, judgeReview, judgeTickets, readTickets } from './judge.mjs';
import { changedRoles, formatComparison, planRuns, tasksFor } from './report.mjs';
import { loadTasks } from './tasks.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(here, '..', '..');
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
    repeat: { type: 'string', default: '2' }, 'per-run-usd': { type: 'string', default: '2' }, model: { type: 'string', default: '' },
    'timeout-min': { type: 'string', default: '25' }, out: { type: 'string', default: 'eval.json' },
    before: { type: 'string' }, after: { type: 'string' }, budget: { type: 'string', default: '40' }, changed: { type: 'string' },
  },
});
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (command === 'run') await run(opts);
  else if (command === 'plan') {
    const roles = readdirSync(join(repo, 'agents', 'roles')).map((f) => f.replace(/\.md$/, ''));
    const changed = readFileSync(opts.changed, 'utf8').split('\n').filter(Boolean);
    const plan = planRuns({
      tasks: tasksFor(loadTasks(join(here, 'tasks')), changedRoles(changed, roles)),
      repeat: Number(opts.repeat), budgetUsd: Number(opts.budget), perRunUsd: Number(opts['per-run-usd']),
    });
    console.log(JSON.stringify({ tasks: plan.tasks.map((t) => t.id).join(','), repeat: plan.repeat, maxCostUsd: plan.maxCostUsd, dropped: plan.dropped }));
  } else if (command === 'report') {
    const load = (f) => JSON.parse(readFileSync(f, 'utf8'));
    console.log(formatComparison({ before: load(opts.before), after: load(opts.after), budgetUsd: Number(opts.budget) }));
  } else {
    console.error('usage: eval.mjs run|plan|report (see the head of the file)');
    process.exit(2);
  }
}
