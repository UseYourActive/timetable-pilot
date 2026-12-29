// Pure helpers for the record that every agent run leaves on the data branch, and their summary.
import { NO_CAPACITY } from './run-result.mjs';
import { PHASES, PHASE_LABEL, timelineNumbers, timelineOf } from './timeline.mjs';

export const DATA_BRANCH = 'agent-runs';
/** Reasons that repeat work an earlier run began; every other reason is a first attempt. */
export const FOLLOW_UPS = ['resume', 'checks-failed', 'changes-requested', 'merge-conflict'];
/** Results that mean the run did its job. */
export const FINISHED = ['done', 'approved', 'changes-requested'];

const number = (x) => (Number.isFinite(x) ? x : null);

/** The messages of an execution file: a JSON list, or one message per line. */
export function events(log) {
  try {
    const parsed = JSON.parse(log);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return log.split('\n').flatMap((line) => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  }
}

/**
 * Turns, tokens and model time from one `execution_file` (the model step's list of messages; its
 * last `result` message carries the totals). A missing or broken log gives nulls, never an error.
 */
export function usageOf(log) {
  const none = { turns: null, modelMs: null, tokens: null, costUsd: null, model: null, noCapacity: false };
  if (!log || typeof log !== 'string') return none;
  const list = events(log).filter((e) => e && typeof e === 'object');
  const result = list.findLast((e) => e.type === 'result');
  const init = list.find((e) => e.type === 'system' && e.subtype === 'init');
  const u = result?.usage;
  const tokens = u && typeof u === 'object'
    ? {
      input: number(u.input_tokens) ?? 0,
      output: number(u.output_tokens) ?? 0,
      cacheRead: number(u.cache_read_input_tokens) ?? 0,
      cacheWrite: number(u.cache_creation_input_tokens) ?? 0,
    }
    : null;
  return {
    turns: number(result?.num_turns),
    modelMs: number(result?.duration_ms),
    tokens: tokens && { ...tokens, total: tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite },
    costUsd: number(result?.total_cost_usd),
    model: typeof init?.model === 'string' ? init.model : null,
    noCapacity: NO_CAPACITY.test(JSON.stringify(list.at(-1) ?? log.slice(-4000))),
  };
}

const sum = (a, b) => (a === null ? b : b === null ? a : a + b);
function combine(a, b) {
  const tokens = a.tokens && b.tokens
    ? Object.fromEntries(Object.keys(a.tokens).map((k) => [k, a.tokens[k] + b.tokens[k]]))
    : a.tokens ?? b.tokens;
  return {
    turns: sum(a.turns, b.turns), modelMs: sum(a.modelMs, b.modelMs), tokens,
    costUsd: sum(a.costUsd, b.costUsd), model: b.model ?? a.model, noCapacity: b.noCapacity,
  };
}

/** How the run ended, from the step outcomes, the model's answer and whether commits were pushed. */
export function outcomeOf({ mode, result, changed, planOutcome, backupOutcome, usage, rehearsal }) {
  if (rehearsal) return 'rehearsal';
  if (result) {
    if (mode === 'review') return result.approve ? 'approved' : 'changes-requested';
    if (mode !== 'build' || result.done) return 'done';
    return changed ? 'unfinished' : 'no-change';
  }
  const failed = [planOutcome, backupOutcome].some((o) => o === 'failure' || o === 'cancelled');
  if (failed && usage.noCapacity) return 'out-of-tokens';
  return 'crashed';
}

/**
 * The record of one run. Values that cannot be known (no log, broken log, no start time) are null.
 * `logs` are the texts of the plan's and the backup key's execution files, either may be empty.
 */
export function recordOf({
  role, issue, pr, reason, mode, runId, attempt, startedAt, modelStartedAt, finishedAt,
  result, changed, planOutcome, backupOutcome, logs = [], rehearsal = false, key,
}) {
  const used = logs.filter(Boolean).map(usageOf);
  const usage = used.length ? used.reduce(combine) : usageOf('');
  const start = Date.parse(startedAt);
  const end = Date.parse(finishedAt);
  const { noCapacity, ...measured } = usage;
  const outcome = outcomeOf({ mode, result, changed, planOutcome, backupOutcome, usage: { noCapacity }, rehearsal });
  return {
    role: role || null,
    issue: Number(issue) || null,
    pr: Number(pr) || null,
    reason: reason || null,
    mode: mode || null,
    runId: Number(runId) || null,
    attempt: Number(attempt) || 1,
    key: key ?? (backupOutcome && backupOutcome !== 'skipped' ? 'backup' : 'plan'),
    startedAt: Number.isFinite(start) ? new Date(start).toISOString() : null,
    finishedAt: Number.isFinite(end) ? new Date(end).toISOString() : null,
    durationMs: Number.isFinite(start) && Number.isFinite(end) ? end - start : measured.modelMs,
    ...measured,
    // Time per phase, failed and repeated commands (timeline.mjs)
    ...timelineNumbers(timelineOf({ logs: logs.filter(Boolean), startedAt, modelStartedAt, finishedAt, result: outcome })),
    result: outcome,
  };
}

/** Where a record lives on the data branch: one file per run attempt, so parallel runs never conflict. */
export const recordPath = (r) => `runs/${(r.finishedAt ?? new Date().toISOString()).slice(0, 10)}/${r.runId ?? 'unknown'}-${r.attempt}.json`;

export function median(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The last `days` days per role: runs, median duration, share of first attempts that finished,
 * rework after review (runs for `changes-requested`), and how the runs ended.
 */
export function summarise(records, { now = new Date(), days = 7 } = {}) {
  const since = now.getTime() - days * 86_400_000;
  const roles = new Map();
  for (const r of records) {
    const time = Date.parse(r?.finishedAt ?? r?.startedAt);
    if (!r || !Number.isFinite(time) || time < since || time > now.getTime() || r.result === 'rehearsal') continue;
    const role = r.role ?? 'unknown';
    if (!roles.has(role)) roles.set(role, []);
    roles.get(role).push(r);
  }
  return [...roles].sort(([a], [b]) => a.localeCompare(b)).map(([role, runs]) => {
    const first = runs.filter((r) => !FOLLOW_UPS.includes(r.reason));
    const results = {};
    for (const r of runs) results[r.result] = (results[r.result] ?? 0) + 1;
    const tokens = runs.map((r) => r.tokens?.total).filter(Number.isFinite);
    const phases = Object.fromEntries(PHASES.map((p) => [p, runs.reduce((s, r) => s + (Number.isFinite(r.phasesMs?.[p]) ? r.phasesMs[p] : 0), 0)]));
    const slowest = PHASES.reduce((best, p) => (phases[p] > (phases[best] ?? 0) ? p : best), null);
    const counted = (field) => {
      const values = runs.map((r) => r[field]).filter(Number.isFinite);
      return values.length ? values.reduce((a, b) => a + b, 0) : null;
    };
    return {
      role,
      runs: runs.length,
      medianDurationMs: median(runs.map((r) => r.durationMs)),
      firstAttempts: first.length,
      firstAttemptFinished: first.length ? first.filter((r) => FINISHED.includes(r.result)).length / first.length : null,
      rework: runs.filter((r) => r.reason === 'changes-requested').length,
      tokens: tokens.length ? tokens.reduce((a, b) => a + b, 0) : null,
      results,
      phasesMs: slowest ? phases : null,
      slowestPhase: slowest,
      failedCommands: counted('failedCommands'),
      repeatedCommands: counted('repeatedCommands'),
    };
  });
}

const minutes = (ms) => (ms === null ? '?' : `${(ms / 60_000).toFixed(1)} min`);
const share = (x) => (x === null ? '-' : `${Math.round(x * 100)} %`);

const slowestOf = (r) => {
  if (!r.slowestPhase) return '?';
  const total = Object.values(r.phasesMs).reduce((a, b) => a + b, 0);
  return `${PHASE_LABEL[r.slowestPhase]} (${share(r.phasesMs[r.slowestPhase] / total)})`;
};

/** The summary as a Markdown table, ready for a PR. */
export function formatSummary(rows, { days = 7 } = {}) {
  if (!rows.length) return `No agent runs recorded in the last ${days} days.`;
  const lines = [
    `Agent runs, last ${days} days`,
    '',
    '| Role | Runs | Median duration | Finished at first attempt | Rework after review | Tokens | Results | Most time in | Failed commands | Repeated commands |',
    '| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |',
  ];
  for (const r of rows) {
    const results = Object.entries(r.results).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${v}`).join(', ');
    lines.push(`| ${r.role} | ${r.runs} | ${minutes(r.medianDurationMs)} | ${share(r.firstAttemptFinished)} (${r.firstAttempts}) | ${r.rework} | ${r.tokens ?? '?'} | ${results} | ${slowestOf(r)} | ${r.failedCommands ?? '?'} | ${r.repeatedCommands ?? '?'} |`);
  }
  return lines.join('\n');
}
