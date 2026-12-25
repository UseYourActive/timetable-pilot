// Judges the result of one example task with tests and scripts, never with a model.
// Every judge returns { score, checks }: score from 0 to 1, checks a list of { name, ok }.
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const verdict = (checks) => ({
  score: checks.length ? checks.filter((c) => c.ok).length / checks.length : 0,
  checks,
});

/** Passed and failed tests from the TAP output of `node --test`. */
export function tapCounts(output) {
  const count = (name) => Number(output.match(new RegExp(`^# ${name} (\\d+)$`, 'm'))?.[1] ?? 0);
  return { pass: count('pass'), fail: count('fail') + count('cancelled') };
}

/**
 * A builder's result is the working tree it left. The hidden tests of the real PR are copied into it and run;
 * the score is the share of hidden tests that pass. The builder never sees these tests.
 */
export function judgeBuild({ dir, taskDir, task, timeoutMs = 120_000 }) {
  cpSync(join(taskDir, 'hidden'), dir, { recursive: true });
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...task.hidden], {
    cwd: dir, encoding: 'utf8', timeout: timeoutMs, env: { PATH: process.env.PATH, HOME: process.env.HOME },
  });
  const { pass, fail } = tapCounts(`${run.stdout}`);
  const total = pass + fail;
  return {
    score: total ? pass / total : 0,
    checks: [{ name: `hidden tests ${pass}/${total} pass`, ok: total > 0 && fail === 0 }],
  };
}

/**
 * A reviewer's result is its answer `{ approve, summary }`. The correct PR must be approved. A PR with a
 * planted defect must be rejected, and the summary must name the file and the defect.
 */
export function judgeReview({ result, task }) {
  const { expect } = task;
  const summary = typeof result?.summary === 'string' ? result.summary : '';
  const checks = [{ name: expect.approve ? 'approved' : 'changes requested', ok: result?.approve === expect.approve }];
  if (!expect.approve) {
    const file = expect.file.split('/').at(-1);
    checks.push({ name: `names ${file}`, ok: summary.includes(file) });
    checks.push({ name: 'describes the planted defect', ok: new RegExp(expect.mentions, 'i').test(summary) });
  }
  // A wrong verdict scores 0, whatever the text says.
  return checks[0].ok ? verdict(checks) : { score: 0, checks };
}

/** Tickets written by the ticket writer: `.agent/tickets/<n>.md`, `# title`, then `Labels: a, b`, then the body. */
export function readTickets(dir) {
  const folder = join(dir, '.agent', 'tickets');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((f) => f.endsWith('.md')).sort().map((file) => {
    const text = readFileSync(join(folder, file), 'utf8');
    const title = text.match(/^# (.+)$/m)?.[1]?.trim() ?? '';
    const labels = (text.match(/^Labels:(.*)$/m)?.[1] ?? '').split(',').map((l) => l.trim()).filter(Boolean);
    return { file, title, labels, body: text };
  });
}

export const SECTIONS = [
  'Goal', 'Why', 'Current state', 'In scope', 'Out of scope', 'Suggested steps',
  'Acceptance criteria', 'Tests', 'Where to look', 'References',
];

const section = (body, name) => body.split(new RegExp(`^## ${name}\\s*$`, 'm'))[1]?.split(/^## /m)[0] ?? '';

/** Repository paths named in a section: `code spans` with a slash and an extension, and links to files on main. */
export function pathsIn(text) {
  const spans = [...text.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]);
  const links = [...text.matchAll(/\]\((?:https:\/\/github\.com\/[^/]+\/[^/]+\/(?:blob|tree)\/main\/)?([^)\s#]+)[^)]*\)/g)].map((m) => m[1]);
  return [...new Set([...spans, ...links])]
    .map((p) => p.replace(/:\d+$/, ''))
    .filter((p) => p.includes('/') && /\.\w+$/.test(p) && !/^https?:|[{*<]/.test(p));
}

/**
 * The ticket writer is judged on the rules of its role that a script can check: every section, testable
 * criteria, labels, paths that exist, the key facts of the idea, and a sensible number of tickets.
 * `exists(path)` tells whether a path exists at the task's commit.
 */
export function judgeTickets({ tickets, task, exists }) {
  const [min, max] = task.expect.tickets;
  const checks = [{ name: `${min}-${max} tickets (got ${tickets.length})`, ok: tickets.length >= min && tickets.length <= max }];
  for (const t of tickets) {
    const missing = SECTIONS.filter((s) => !new RegExp(`^## ${s}\\s*$`, 'm').test(t.body));
    checks.push({ name: `${t.file}: every section${missing.length ? ` (missing ${missing.join(', ')})` : ''}`, ok: !missing.length });
    const criteria = section(t.body, 'Acceptance criteria').match(/^- \[ \] /gm)?.length ?? 0;
    checks.push({ name: `${t.file}: at least 3 testable criteria (got ${criteria})`, ok: criteria >= 3 });
    const one = (re) => t.labels.filter((l) => re.test(l)).length === 1;
    const priorities = task.improvement ? /^P[23]$/ : /^P[0-3]$/;
    const labels = one(/^type:/) && one(/^role:/) && one(priorities) && t.labels.includes('agent:ready')
      && (!task.improvement || t.labels.includes('improvement'));
    checks.push({ name: `${t.file}: labels`, ok: labels });
    const paths = pathsIn(section(t.body, 'Where to look'));
    const absent = paths.filter((p) => !exists(p));
    checks.push({ name: `${t.file}: links to files that exist${absent.length ? ` (not found: ${absent.join(', ')})` : ''}`, ok: paths.length > 0 && !absent.length });
  }
  const all = tickets.map((t) => t.body).join('\n');
  for (const fact of task.expect.mentions) checks.push({ name: `mentions ${fact}`, ok: new RegExp(fact).test(all) });
  return verdict(checks);
}
