// The common state of a reached plan limit: since when the plan has no capacity and when the next run tries it.
// finish.mjs writes it to `limit.json` on the data branch when a run met the limit or was served again, decide.mjs
// holds back every agent run but one while it lasts, and the status page shows it. Pure functions; times in ms go in,
// ISO strings are stored.
import { events } from './run-record.mjs';

/** The file on the data branch `agent-runs`. */
export const LIMIT_PATH = 'limit.json';
/** From a run that met the limit to the next try, or sooner when the plan is reset before. */
export const RETRY_MINUTES = 30;
/** A run that meets the limit says so within three minutes. One that is still at work after this long is being served. */
export const PROBE_MINUTES = 15;
/** The orchestrator wakes up every 15 minutes, so a next try that is this long past was never made: the state is out of date. */
export const STALE_MINUTES = 30;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const iso = (ms) => new Date(ms).toISOString();

/** What the model step says when the plan is used up. Login problems and an overloaded service are not the limit. */
const PLAN_LIMIT = /\b(?:usage|session|weekly|daily|5-hour) limit\b|\b(?:hit|reached) your\b.{0,40}\blimit\b|\bout of (?:extra )?usage\b/i;
const RATE_LIMIT = /rate.?limit|\b429\b/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const RESETS = /\bresets?(?: at| on)? (?:([a-z]{3})[a-z]* (\d{1,2})(?:,| at|, at)? )?(\d{1,2})(?::(\d{2}))? ?(am|pm)(?: \(([^)]{1,40})\))?/i;

/**
 * The time of the reset in ms from a text such as "resets 3:45pm (UTC)", "resets Dec 28, 9pm (UTC)" or
 * "limit reached|1766880000", or null. The runners use UTC; a time in another zone is not read.
 */
export function resetIn(text, now) {
  const epoch = /\|(\d{10})\b/.exec(text);
  if (epoch) return Number(epoch[1]) * 1000;
  const match = RESETS.exec(text);
  if (!match) return null;
  const [, month, day, hour, minute = '0', half, zone = 'UTC'] = match;
  if (!/^(?:UTC|GMT|Etc\/UTC)$/i.test(zone) || Number(hour) < 1 || Number(hour) > 12 || Number(minute) > 59) return null;
  const hours = (Number(hour) % 12) + (half.toLowerCase() === 'pm' ? 12 : 0);
  const today = new Date(now);
  if (!month) {
    const at = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hours, Number(minute));
    return at > now ? at : at + DAY;
  }
  const index = MONTHS.indexOf(month.toLowerCase());
  if (index < 0) return null;
  const at = (year) => Date.UTC(year, index, Number(day), hours, Number(minute));
  const year = today.getUTCFullYear();
  return at(year) < now - DAY ? at(year + 1) : at(year); // in December "Jan 2" is next year
}

/**
 * Whether a run without an answer was stopped by the plan's limit, from the logs of its model steps.
 * Only the last `result` message counts, and only when it is an error: a number or a word elsewhere proves nothing.
 * @returns {{ reset: number | null } | null} the time of the reset in ms, when the log names one that is still to come
 */
export function limitOf(logs, now) {
  for (const log of logs.filter(Boolean)) {
    const list = events(log).filter((e) => e && typeof e === 'object');
    const last = list.findLast((e) => e.type === 'result');
    if (last?.is_error !== true || /^error_max/.test(last.subtype ?? '')) continue;
    const text = [last.result, ...(Array.isArray(last.errors) ? last.errors : [])].filter((x) => typeof x === 'string').join('\n');
    const info = list.findLast((e) => e.type === 'rate_limit_event')?.rate_limit_info;
    const rejected = info?.status === 'rejected';
    if (!PLAN_LIMIT.test(text) && !(rejected && RATE_LIMIT.test(text))) continue;
    const reset = rejected && Number.isFinite(info.resetsAt) ? info.resetsAt * 1000 : resetIn(text, now);
    return { reset: reset > now && reset < now + 8 * DAY ? reset : null }; // the longest window is a week
  }
  return null;
}

/**
 * What the state means now:
 * - `holding`: no run starts before the next try
 * - `trying`: one run is trying the plan, the others wait for it
 * - `due`: the next try is now, with one run
 * - `over`: nothing is held back: no limit, it ended, or the state is older than its next try
 */
export function phaseOf(limit, now) {
  const next = Date.parse(limit?.nextTry);
  if (!Number.isFinite(next) || limit.endedAt) return 'over';
  if (now < next) return limit.trying ? 'trying' : 'holding';
  // The try has not met the limit in its time, so the plan serves again, also before that run ends
  if (limit.trying) return 'over';
  return now < next + STALE_MINUTES * MINUTE ? 'due' : 'over';
}

/** From when on the plan served again, in ms: a ticket that went to rest before need not rest any longer. */
export function servedSince(limit, now) {
  if (phaseOf(limit, now) !== 'over') return null;
  return Date.parse(limit?.endedAt ?? limit?.trying?.at) || null;
}

/** The state after a run met the limit. */
export function afterLimit(limit, { now, reset = null }) {
  const retry = now + RETRY_MINUTES * MINUTE;
  return {
    since: phaseOf(limit, now) === 'over' ? iso(now) : limit.since,
    seenAt: iso(now),
    // Tries go on before the reset too: a wrongly read time, or a limit lifted early, costs half an hour at most
    nextTry: iso(reset ? Math.min(retry, reset + MINUTE) : retry),
    reset: reset ? iso(reset) : null,
    trying: null,
    endedAt: null,
  };
}

/** The state after a run got its answer. A model that started before the limit was last met proves nothing. */
export function afterSuccess(limit, { now, modelStartedAt }) {
  if (!limit || limit.endedAt || !(modelStartedAt > Date.parse(limit.seenAt))) return limit;
  return { ...limit, trying: null, endedAt: iso(now) };
}

/** The state once a run was chosen for the try; unchanged when no try is due any more. */
export function startTry(limit, { role, issue, pr }, now) {
  if (phaseOf(limit, now) !== 'due') return limit;
  return { ...limit, nextTry: iso(now + PROBE_MINUTES * MINUTE), trying: { role, issue, pr, at: iso(now) } };
}

/** What the try works on, in words. */
export const workName = ({ role, issue, pr }) => (issue ? `ticket #${issue}` : pr ? `PR #${pr}` : role);

const clock = (time) => `${time.slice(0, 16).replace('T', ' ')} UTC`;

/** The notice for the status page and the summary of the orchestrator, or null when nothing is held back. */
export function limitText(limit, now) {
  const phase = phaseOf(limit, now);
  if (phase === 'over') return null;
  const { trying } = limit;
  const next = {
    holding: () => `Next try: about ${clock(limit.nextTry)}, with one run.`,
    due: () => 'Next try: now, with one run.',
    trying: () => `Next try: running since ${clock(trying.at)} with ${workName(trying)}; unless it meets the limit, all work starts again by about ${clock(limit.nextTry)}.`,
  }[phase]();
  return `The plan has no capacity since ${clock(limit.since)}. ${next}${limit.reset ? ` The plan names ${clock(limit.reset)} as its reset.` : ''}`;
}
