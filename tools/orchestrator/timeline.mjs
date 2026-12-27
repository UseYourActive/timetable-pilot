// The timeline of one agent run, from the model step's `execution_file`: what the agent did in which phase,
// where its time went, which commands failed and which files it read or changed most. Pure functions, apart from
// `writeTimeline`, which puts it into the summary of the job (finish.mjs).
//
// Only fields from an allowed list are taken: the type of each message, the kind of each step, the file path of a
// read or change, the shape of a command (program and subcommands, see `commandShape`), whether a step failed, the time stamps and the totals of the last
// `result` message. Contents of messages, results of commands and anything that looks like a secret never leave it.

import { appendFileSync } from 'node:fs';

export const PHASES = ['preparation', 'reading', 'changing', 'checking', 'handingIn'];
export const PHASE_LABEL = {
  preparation: 'preparation', reading: 'reading', changing: 'changing', checking: 'checking', handingIn: 'handing in',
};

/** Names of coding tools, vendors and models; the summary never carries them (docs/agents/README.md). */
const NAMES = /claude|anthropic|opus|sonnet|haiku|fable|openai|gpt-?\d*|gemini|copilot|codex|cursor/gi;
/** Tokens that look like a secret: known prefixes, JWTs, URLs with a user, long random strings and secret words. */
const SECRET = [
  /\b(gh[pousr]_|github_pat_|sk-|xox[abprs]-|AKIA|ASIA|AIza|glpat-|npm_)[A-Za-z0-9_-]{6,}/,
  /\beyJ[A-Za-z0-9_-]{8,}/,
  /:\/\/[^/\s]*@/,
];
const SECRET_WORD = [
  ...SECRET,
  /(?=[A-Za-z0-9+_-]*\d)(?=[A-Za-z0-9+_-]*[a-z])(?=[A-Za-z0-9+_-]*[A-Z])[A-Za-z0-9+_-]{20,}/,
  /[A-Fa-f0-9]{32,}/,
  /(token|secret|passw|pwd|apikey|api[_-]key|bearer|authorization|credential)/i,
];
const SAFE_WORD = /^[A-Za-z0-9_.\/:@+,-]+$/;
const MAX_WORDS = 4;

const looksSecret = (word, patterns = SECRET_WORD) => patterns.some((pattern) => pattern.test(word));
/** Removes names of tools and models from a text that is already known to be free of secrets. */
export const withoutNames = (text) => text.replace(NAMES, '…');

/** Programs whose subcommands and script are shown; of any other program only its name is shown. */
const WITH_SUBCOMMANDS = new Set([
  'git', 'gh', 'npm', 'npx', 'pnpm', 'yarn', 'node', 'mvn', 'mvnw', 'docker', 'pwsh', 'java', 'python', 'python3',
]);
/** Other programs whose name is shown; any other first word, even a plain one, becomes `…`. */
const PROGRAMS = new Set([...WITH_SUBCOMMANDS,
  'bash', 'sh', 'curl', 'wget', 'ls', 'cat', 'head', 'tail', 'grep', 'rg', 'find', 'sed', 'awk', 'echo', 'printf', 'jq',
  'psql', 'mysql', 'ssh', 'sshpass', 'scp', 'cp', 'mv', 'rm', 'mkdir', 'touch', 'chmod', 'diff', 'wc', 'sort', 'uniq',
  'tee', 'test', 'sleep', 'date', 'env', 'export', 'which', 'kill', 'ps', 'tar', 'unzip', 'timeout', 'xargs', 'cut',
  'tr', 'pip', 'pip3', 'make', 'patch', 'lsof', 'netstat', 'ss', 'pgrep', 'pkill', 'true', 'false', 'stat', 'file',
]);
const PROGRAM = /^(\.{0,2}\/)?[A-Za-z0-9_.\/-]+$/;
/** A subcommand: lower-case words joined by hyphens, never digits, so a value such as `hunter2` is not one. */
const SUBCOMMAND = /^[a-z]+(-[a-z]+)*$/;
/** A script in the repository, such as `tools/workspace/check.mjs`. */
const SCRIPT = /^(\.{1,2}\/)?[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*\.(mjs|cjs|js|ts|ps1|sh|py)$/;

/**
 * The shape of a command, from an allowed list: the program, and only for the programs in WITH_SUBCOMMANDS the
 * subcommands and script that follow it. It stops at the first other word (a flag, a value, a URL, a user, a
 * number), so arguments with values, such as `-u admin:pw`, `-p pw` or `-ppw`, never pass.
 */
export function commandShape(command) {
  if (typeof command !== 'string') return null;
  const first = command.split('\n')[0].split(/\s*(?:&&|\|\||;|\|)\s*/).map((s) => s.trim())
    .find((part) => part && !/^cd\s/.test(part));
  if (!first) return null;
  const all = first.split(/\s+/);
  const [program] = all;
  const name = program.split('/').pop();
  if (!PROGRAM.test(program) || looksSecret(program) || !(PROGRAMS.has(name) || SCRIPT.test(program))) return '…';
  const words = [program];
  const rest = all.slice(1);
  if (WITH_SUBCOMMANDS.has(name)) {
    for (const word of rest) {
      if (words.length === MAX_WORDS || !(SUBCOMMAND.test(word) || SCRIPT.test(word)) || looksSecret(word)) break;
      words.push(word);
    }
  }
  if (words.length <= rest.length) words.push('…');
  return withoutNames(words.join(' '));
}

/** A repository path from a tool's input, relative to the working directory; null when it is not plainly a path. */
export function safePath(path, cwd) {
  if (typeof path !== 'string' || path.length > 200) return null;
  let p = path;
  if (cwd && p.startsWith(`${cwd}/`)) p = p.slice(cwd.length + 1);
  if (!SAFE_WORD.test(p) || p.includes(':') || looksSecret(p, SECRET)) return null;
  return withoutNames(p);
}

const CHECK = /(^|[\s/])(check\.mjs|setup\.mjs --wait|mvnw?|npm (run )?test|npx (vitest|playwright|tsc|eslint)|node --test|test\.ps1|smoke\.ps1|vitest|tsc|eslint|pytest|gradlew?)\b/;
const CHANGE = /^(git (commit|add|mv|rm|restore|stash|checkout -b|switch -c)|mv|cp|rm|mkdir|touch|sed -i|patch|npm (install|i)\b)|\btee\b/;

/** The phase of one step: by its kind, for a command by its first words. */
export function phaseOf(name, input) {
  if (name === 'StructuredOutput') return 'handingIn';
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name)) return 'changing';
  if (/^mcp__(timetable|playwright|sonarqube)/.test(name)) return 'checking';
  if (name === 'Bash') {
    const command = typeof input?.command === 'string' ? input.command.replace(/^\s*cd\s+\S+\s*&&\s*/, '') : '';
    if (CHECK.test(command)) return 'checking';
    if (CHANGE.test(command)) return 'changing';
  }
  return 'reading';
}

function eventsOf(log) {
  if (!log || typeof log !== 'string') return [];
  let list;
  try {
    const parsed = JSON.parse(log);
    list = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    list = log.split('\n').flatMap((line) => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  }
  return list.filter((e) => e && typeof e === 'object');
}

const time = (e) => {
  const t = typeof e?.timestamp === 'string' || typeof e?.timestamp === 'number' ? Date.parse(new Date(e.timestamp).toISOString()) : NaN;
  return Number.isFinite(t) ? t : null;
};
const contentOf = (e) => (Array.isArray(e?.message?.content) ? e.message.content : []);
const number = (x) => (Number.isFinite(x) ? x : null);
const at = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/** The steps of one log: kind, phase, safe command or file, failed or not, and their time stamps where the log has them. */
function stepsOf(list) {
  const cwd = list.find((e) => e.type === 'system' && e.subtype === 'init')?.cwd;
  const steps = [];
  const byId = new Map();
  let last = null;
  for (const e of list) {
    const t = time(e);
    if (e.type === 'assistant') {
      for (const c of contentOf(e)) {
        if (c?.type !== 'tool_use' || typeof c.name !== 'string') continue;
        const input = c.input && typeof c.input === 'object' ? c.input : {};
        const step = {
          phase: phaseOf(c.name, input),
          command: c.name === 'Bash' ? commandShape(input.command) : null,
          // Identical commands repeat; only a fingerprint is kept, never the text.
          repeatKey: c.name === 'Bash' && typeof input.command === 'string' ? `${c.name}:${input.command}` : null,
          file: safePath(input.file_path ?? input.notebook_path ?? null, cwd),
          failed: false,
          start: last ?? t,
          end: t,
        };
        steps.push(step);
        if (typeof c.id === 'string') byId.set(c.id, step);
      }
    } else if (e.type === 'user') {
      for (const c of contentOf(e)) {
        const step = c?.type === 'tool_result' ? byId.get(c.tool_use_id) : null;
        if (!step) continue;
        if (c.is_error === true) step.failed = true;
        if (t !== null) step.end = t;
      }
    }
    if (t !== null) last = t;
  }
  return steps;
}

/**
 * The timeline of one run. `logs` are the execution files of the plan and the backup key (either may be empty or broken);
 * `startedAt` is when the branch was checked out, `modelStartedAt` when the first model step began, `finishedAt` the end.
 * Without time stamps in the log the model time is shared evenly over its steps, and `estimated` is true.
 * Never throws: a missing or broken log gives a timeline with only the times that are known.
 */
export function timelineOf({ logs = [], startedAt, modelStartedAt, finishedAt, result = null } = {}) {
  const lists = logs.map(eventsOf);
  const results = lists.map((l) => l.findLast((e) => e.type === 'result')).filter(Boolean);
  const modelMs = results.reduce((s, r) => s + (number(r.duration_ms) ?? 0), 0) || null;
  const steps = lists.flatMap(stepsOf);
  const start = at(startedAt);
  const modelStart = at(modelStartedAt) ?? start;
  const end = at(finishedAt);

  const timed = steps.length > 0 && steps.every((s) => s.start !== null && s.end !== null);
  let modelEnd = null;
  if (timed) {
    modelEnd = Math.max(...steps.map((s) => s.end));
  } else if (modelStart !== null && modelMs !== null) {
    modelEnd = modelStart + modelMs;
    const share = steps.length ? modelMs / steps.length : 0;
    steps.forEach((s, i) => { s.start = modelStart + i * share; s.end = modelStart + (i + 1) * share; });
  }
  const phases = Object.fromEntries(PHASES.map((p) => [p, steps.length || modelMs ? 0 : null]));
  if (start !== null && modelStart !== null) phases.preparation = Math.max(0, modelStart - start);
  for (const s of steps) if (s.start !== null && s.end !== null) phases[s.phase] = (phases[s.phase] ?? 0) + Math.max(0, s.end - s.start);
  if (modelEnd !== null && end !== null) phases.handingIn = (phases.handingIn ?? 0) + Math.max(0, end - modelEnd);
  for (const p of PHASES) if (phases[p] !== null) phases[p] = Math.round(phases[p]);

  // Consecutive steps of the same phase form one segment of the timeline.
  const segments = [];
  if (start !== null && modelStart !== null) segments.push({ phase: 'preparation', from: start, to: modelStart, steps: 0 });
  for (const s of steps) {
    const prev = segments.at(-1);
    if (prev && prev.phase === s.phase && prev.steps > 0) { prev.to = s.end ?? prev.to; prev.steps += 1; prev.failed += s.failed ? 1 : 0; } else {
      segments.push({ phase: s.phase, from: s.start, to: s.end, steps: 1, failed: s.failed ? 1 : 0 });
    }
  }
  if (modelEnd !== null && end !== null) segments.push({ phase: 'handingIn', from: modelEnd, to: end, steps: 0 });
  const offset = start ?? modelStart;

  const count = (values) => {
    const map = new Map();
    for (const v of values) if (v) map.set(v, (map.get(v) ?? 0) + 1);
    return [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, times]) => ({ name, times }));
  };
  const repeats = new Map();
  for (const s of steps) if (s.repeatKey) repeats.set(s.repeatKey, (repeats.get(s.repeatKey) ?? 0) + 1);
  const failedSteps = steps.filter((s) => s.failed);
  const stop = results.at(-1);

  return {
    estimated: !timed,
    steps: steps.length,
    phases,
    segments: segments.map((g) => ({
      phase: g.phase,
      steps: g.steps,
      failed: g.failed ?? 0,
      fromMs: offset !== null && g.from !== null ? Math.round(g.from - offset) : null,
      durationMs: g.from !== null && g.to !== null ? Math.round(Math.max(0, g.to - g.from)) : null,
    })),
    failedCommands: count(failedSteps.map((s) => s.command)),
    failedSteps: failedSteps.length,
    repeatedCommands: [...repeats.values()].reduce((s, n) => s + n - 1, 0),
    readFiles: count(steps.filter((s) => s.phase === 'reading').map((s) => s.file)).slice(0, 5),
    changedFiles: count(steps.filter((s) => s.phase === 'changing').map((s) => s.file)).slice(0, 5),
    stop: {
      result: typeof result === 'string' && /^[a-z-]+$/.test(result) ? result : null,
      // Only the fixed kind of the last result message (success, error_max_turns, ...), never its text.
      ended: typeof stop?.subtype === 'string' && /^[a-z_]+$/.test(stop.subtype) ? stop.subtype : (lists.some((l) => l.length) ? 'no result message' : 'no log'),
      error: stop?.is_error === true,
    },
  };
}

/** The numbers of the timeline that go into the run record (run-record.mjs). */
export const timelineNumbers = (t) => ({
  phasesMs: t.phases, failedCommands: t.failedSteps, repeatedCommands: t.repeatedCommands, timelineEstimated: t.estimated,
});

const clock = (ms) => {
  if (ms === null || ms === undefined) return '?';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const span = (ms) => (ms === null || ms === undefined ? '?' : `${(ms / 60_000).toFixed(1)} min`);

/** The timeline as Markdown for the summary of the run; free of secrets and of names of tools and models. */
export function formatTimeline(t) {
  const lines = ['## Timeline of the run', ''];
  const why = [t.stop.result && `result \`${t.stop.result}\``, `model step: ${t.stop.ended}${t.stop.error ? ' (error)' : ''}`].filter(Boolean).join(', ');
  lines.push(`Stopped with ${why}. ${t.steps} steps, ${t.failedSteps} failed, ${t.repeatedCommands} repeated commands.`);
  if (t.estimated && t.steps) lines.push('', '_The log has no time stamps: the model time is shared evenly over its steps._');
  lines.push('', '| Phase | Time |', '| --- | ---: |');
  for (const p of PHASES) lines.push(`| ${PHASE_LABEL[p]} | ${span(t.phases[p])} |`);
  if (t.segments.length) {
    lines.push('', '| From | Phase | Duration | Steps | Failed |', '| ---: | --- | ---: | ---: | ---: |');
    for (const g of t.segments) lines.push(`| ${clock(g.fromMs)} | ${PHASE_LABEL[g.phase]} | ${span(g.durationMs)} | ${g.steps} | ${g.failed} |`);
  }
  const list = (title, items) => {
    if (!items.length) return;
    lines.push('', `**${title}**`, '', ...items.map((i) => `- \`${i.name}\` (${i.times}×)`));
  };
  list('Commands that failed', t.failedCommands);
  list('Files read most often', t.readFiles);
  list('Files changed most often', t.changedFiles);
  return withoutNames(lines.join('\n'));
}

/**
 * Writes the timeline into the summary of the job (`GITHUB_STEP_SUMMARY`), or prints it without one. Never throws:
 * a missing or broken log, or a summary that cannot be written, gives a warning and the run goes on.
 */
export function writeTimeline({ file, append = appendFileSync, print = console.log, ...run } = {}) {
  try {
    const text = formatTimeline(timelineOf(run));
    if (file) append(file, `${text}\n`);
    else print(text);
    return true;
  } catch (error) {
    print(`::warning::Timeline not written: ${error?.message}`);
    return false;
  }
}
