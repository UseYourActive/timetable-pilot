// Why each open ticket is or is not being worked on, in words: from the reasons of decideWithReasons (decide.mjs).
// The orchestrator writes the result to the summary of its run and to `waiting.json` on the data branch, where the
// status page reads it (tools/docs/status.mjs and site/.vitepress/theme/WaitingTickets.vue).

import { limitText, workName } from './limit.mjs';

/** The file on the data branch `agent-runs`. */
export const WAITING_PATH = 'waiting.json';
/** The record is written again after so many minutes even when nothing changed, so its age shows that the pulse runs. */
export const REWRITE_MINUTES = 10;
/** Older than this, the status page says that the record is old: the pulse comes every 15 minutes. */
export const FRESH_MINUTES = 30;

const clock = (ms) => `${new Date(ms).toISOString().slice(11, 16)} UTC`;
const ref = (n) => `#${n}`;
const WORK = {
  start: 'to start', resume: 'to continue', mockup: 'for its mockup', 'merge-conflict': 'to solve a merge conflict',
  'checks-failed': 'to repair failed checks', 'changes-requested': 'for requested changes', 'review-needed': 'for a review',
  blocked: 'for the ticket writer', judge: 'for the idea judge', idea: 'for the ticket writer',
};
const LIMITS = {
  agents: (r) => `all ${r.slots} places for agents are taken`,
  'to-merge': (r) => `${r.count} PRs wait to be merged, as many as agents may work`,
  'in-progress': (r) => `${r.count} tickets are in work, as many as agents may work`,
  'waiting-prs': (r) => `${r.count} PRs wait for their checks`,
};

const holding = (n) => (n ? `${n} ${n === 1 ? 'ticket waits' : 'tickets wait'} for its files` : 'no ticket waits for its files');

/** One reason in words. */
export function describe(r) {
  switch (r.kind) {
    case 'running': return `running: ${r.role}${r.pr ? ` on PR ${ref(r.pr)}` : ''}`;
    case 'next': return r.action === 'run' ? `next: ${r.role} starts ${WORK[r.work] ?? r.work}` : `next: ${r.action}${r.pr ? ` of PR ${ref(r.pr)}` : ''}`;
    case 'blocked': return 'blocked: waits for the ticket writer to correct it';
    case 'waits-for': return `waits for ticket ${r.issues.map(ref).join(', ')}`;
    case 'not-before': return `waits until ${new Date(r.until).toISOString().slice(0, 16).replace('T', ' ')} UTC (line \`Not before:\`)`;
    case 'needs-owner': return 'needs the owner';
    case 'guard': return r.state === 'checks' ? `PR ${ref(r.pr)} waits for its other checks; \`gate-guard\` rejects it, and a builder found nothing to change`
      : `needs the owner: only \`gate-guard\` rejects PR ${ref(r.pr)}, and a builder found nothing to change`;
    case 'same-file': return `same file as ${r.pr ? `PR ${ref(r.pr)}` : `ticket ${ref(r.issue)}`}: \`${r.file}\``;
    case 'same-kind': return `no files named, and a ${r.role} is already at work`;
    case 'no-free-place': return r.limit ? `no free place: ${LIMITS[r.limit](r)}` : `no free place for its next run ${WORK[r.work] ?? r.work}`;
    case 'resting': return r.cause === 'crash' ? `pauses after a crashed run until about ${clock(r.until)}` : `plan limit or a stop: rests until about ${clock(r.until)}`;
    case 'limit': return `the plan has no capacity: ${r.trying ? `waits for the try with ${workName(r.trying)}` : `the next try is about ${clock(r.until)}, with one run`}`;
    case 'pr': return r.state === 'pauses' ? `PR ${ref(r.pr)} is older than a day and pauses until about ${clock(r.until)}` : {
      checks: `PR ${ref(r.pr)} waits for its checks`, approved: `PR ${ref(r.pr)} is approved and waits to be merged; ${holding(r.holds)}`,
      working: `PR ${ref(r.pr)} is being changed`,
    }[r.state];
    case 'no-epic': return 'no epic yet: ticket upkeep gives it one';
    case 'idea': return 'idea: waits for its turn, one idea at a time';
    case 'not-ready': return 'not ready: no `agent:ready` label';
    default: return r.kind;
  }
}

/** What makes two reasons the same state: the kind and what it waits for, not the times. */
const stateOf = (r) => JSON.stringify([r.kind, r.state, r.file, r.pr, r.issue, r.issues, r.limit, r.role, r.action]);

/**
 * The record of one decision. A ticket keeps the `since` of the record before while its first reason stays the same.
 * @param {{ issue: number, reasons: object[] }[]} reasons from decideWithReasons
 * @param {Map<number, string>} titles of the tickets
 * @param {object | null} previous the record before
 * @param {object | null} limit the state of the plan's limit (limit.mjs); the record keeps it only while it holds work back
 */
export function waitingRecord(reasons, { now, titles = new Map(), previous = null, limit = null }) {
  const before = new Map((previous?.tickets ?? []).map((t) => [t.issue, t]));
  const at = new Date(now).toISOString();
  const text = limitText(limit, now);
  return {
    at,
    limit: text ? { since: limit.since, nextTry: limit.nextTry, text } : null,
    tickets: reasons.map(({ issue, reasons: [first, ...others] }) => {
      const old = before.get(issue);
      return {
        issue, title: titles.get(issue) ?? '', kind: first.kind, reason: describe(first), also: others.map(describe),
        state: stateOf(first), since: old && old.state === stateOf(first) ? old.since : at,
      };
    }),
  };
}

/** Whether the record must be written: something changed, or the one on the branch is getting old. */
export function worthWriting(record, previous) {
  if (!previous?.at) return true;
  const strip = (r) => JSON.stringify([r.limit ?? null, r.tickets.map(({ issue, state, since, also }) => [issue, state, since, also])]);
  return strip(record) !== strip(previous) || Date.parse(record.at) - Date.parse(previous.at) >= REWRITE_MINUTES * 60_000;
}

const age = (ms) => {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} d`;
};

/** `|`, `<`, `>`, `&`, braces and backslashes as text, for a table in Markdown that VitePress also reads. */
const cell = (s) => String(s).replace(/[\\|<>&{}]/g, (c) => ({ '\\': '\\\\', '|': '\\|', '<': '&lt;', '>': '&gt;', '&': '&amp;', '{': '&#123;', '}': '&#125;' })[c]);

/** The table of the record in Markdown, for the summary of a run and the status page. */
export function waitingTable(record, { now = Date.parse(record.at), url = (n) => `https://github.com/UseYourActive/timetable-pilot/issues/${n}` } = {}) {
  if (!record.tickets.length) return '_No open ticket._';
  const rows = record.tickets.map((t) => {
    const also = t.also.length ? ` (also: ${t.also.join('; ')})` : '';
    return `| [#${t.issue}](${url(t.issue)}) ${cell(t.title)} | ${cell(t.reason + also)} | ${age(now - Date.parse(t.since))} |`;
  });
  return ['| Ticket | Why | For |', '| --- | --- | --- |', ...rows].join('\n');
}

/** The notice of a reached plan limit in Markdown, or nothing. */
export const limitNotice = (record) => (record.limit ? `::: warning The agents wait for the plan\n${cell(record.limit.text)}\n:::\n\n` : '');

/** How old the record is, and a warning when it is older than FRESH_MINUTES. */
export function freshness(record, now) {
  const old = now - Date.parse(record.at);
  const line = `_Decided at ${record.at.slice(0, 16).replace('T', ' ')} UTC._`;
  return old > FRESH_MINUTES * 60_000
    ? `::: warning This is ${age(old)} old\nThe orchestrator decides at least every 15 minutes while the pulse runs, so the pulse or the orchestrator has stopped.\n:::\n\n${line}`
    : line;
}
