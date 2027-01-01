// The orchestrator's brain: a pure function from GitHub state to the next actions.
// No network and no LLM here, so every rule is unit-tested (decide.test.mjs).

import { phaseOf, servedSince } from './limit.mjs';
import { filesOfTicket, overlap, sharedFile } from './overlap.mjs';
import { decideLanding } from './train.mjs';

export const LABEL = {
  idea: 'idea',
  proposed: 'idea:proposed',
  ready: 'agent:ready',
  working: 'agent:working',
  waiting: 'agent:waiting',
  blocked: 'agent:blocked',
  owner: 'needs-owner',
  sonar: 'sonarqube',
  security: 'security',
  /** A ticket for a new page: the designer draws its mockup before the builder starts (agents/roles/designer.md). */
  mockup: 'design:mockup',
};

const RETRY_WAITING_MINUTES = 30;
const SAME_FAILURE_BEFORE_DEBUGGER = 2;
const HARD_PR_AFTER_HOURS = 24;
const HARD_PR_PAUSE_HOURS = 3;
const REWORK = new Set(['merge-conflict', 'checks-failed', 'changes-requested']);

/** The jobs that ci-ok waits for (.github/workflows/ci.yml). */
export const CI_JOBS = ['changes', 'alerts', 'backend', 'backend-services', 'container', 'monitoring', 'frontend', 'client-tests-1', 'client-tests-2', 'client-tests-3', 'tools', 'thesis', 'docs', 'security', 'mutation', 'ui-speed', 'client-pages', 'e2e', 'design', 'sonar-github'];
/** The job of codeql.yml that chooses the languages of a PR (#622). When it fails, nothing is analysed. */
export const CODEQL_LANGUAGES = 'codeql (languages)';
/** The ticket that unstick.mjs opens when CI fails on main. While main is red nothing lands, so everything waits for it. */
export const MAIN_REPAIR = 'Fix the workflow "CI" on main';
/** Besides the agents at work, so many PRs may wait for their checks before no new ticket is started. */
const WAITING_PRS = 2;

/**
 * How many commits in a row, before the newest, failed the same checks. The repair starts at the first failure, so the
 * newest commit may show fewer failures than the ones before it.
 * @param {string[]} current failed checks of the newest commit
 * @param {string[][]} earlier the same for the commits before it, newest first; empty for commits without results
 */
export function sameFailures(current, earlier) {
  let count = 0;
  for (const names of earlier) {
    if (!names.length) continue;
    if (!current.length || !current.every((n) => names.includes(n))) break;
    count++;
  }
  return count;
}

/**
 * The state of the checks of a PR, from check runs and commit statuses. CI, the gate guard and CodeQL must be green;
 * CodeQL reports its result only when all chosen languages are analysed, and PRs without code have none, so the job that
 * chooses them is waited for like an analysis and must not fail. The first failed job makes the PR fail, also while others
 * are still running.
 */
export function gateState(runs, statuses) {
  const newest = (match) => runs.filter(match).sort((a, b) => b.id - a.id)[0];
  const ci = newest((r) => r.name === 'ci-ok');
  const alerts = newest((r) => r.name === 'CodeQL');
  const languages = newest((r) => r.name === CODEQL_LANGUAGES);
  const guard = statuses.find((s) => s.context === 'gate-guard')?.state; // newest first
  const failed = (r) => r?.status === 'completed' && !['success', 'neutral', 'skipped'].includes(r.conclusion);
  const broken = CI_JOBS.some((name) => ['failure', 'timed_out'].includes(newest((r) => r.name === name)?.conclusion));
  if (guard === 'failure' || broken || (ci?.status === 'completed' && ci.conclusion !== 'success') || failed(alerts) || failed(languages)) return 'failure';
  const analysing = runs.some((r) => r.name.startsWith('codeql (') && r.status !== 'completed') || (alerts && alerts.status !== 'completed');
  return guard === 'success' && ci?.conclusion === 'success' && !analysing ? 'success' : 'pending';
}

/** The reviews a PR needs, from the files it changes. */
export function requiredReviews(files) {
  const touches = (re) => files.some((f) => re.test(f));
  // The text of the thesis has its own examiner; anything else in the PR still needs the code reviewer.
  const text = /^thesis\/.*\.(md|puml|mmd|svg|png|json)$/;
  const reviews = files.length > 0 && files.every((f) => text.test(f)) ? [] : ['code-reviewer'];
  if (touches(text)) reviews.push('thesis-reviewer');
  if (touches(/^(\.github|agents|tools)\/|auth|security|pom\.xml$|package(-lock)?\.json$|Dockerfile|compose/i)) {
    reviews.push('security-reviewer');
  }
  if (touches(/^frontend\/src\/.*(?<!\.test)\.tsx?$/)) reviews.push('ui-tester');
  if (touches(VISIBLE)) reviews.push('designer');
  return reviews;
}

/**
 * The missing reviews that may start now. The thesis reviewer goes first and alone: it rejected about half of the
 * versions it saw, and each correction is a new commit, for which all the other reviews had to be repeated.
 */
export function reviewsNow(needed, reviews) {
  const missing = needed.filter((role) => reviews[role] !== 'success');
  return missing.includes('thesis-reviewer') ? ['thesis-reviewer'] : missing;
}

/**
 * Files whose change can be seen in the client: components and pages, styles, the theme, the HTML page and its
 * assets. Tests, the generated client and plain logic (`*.ts`) cannot be seen, so they need no design review.
 */
export const VISIBLE = /^frontend\/(index\.html|public\/.+|src\/(?!api\/).*(?<!\.test|\.spec)\.(tsx|css)|src\/theme\.ts)$/;

/** The run that starts or resumes a ticket: a ticket for a new page first goes to the designer for its mockup. */
function firstRun(issue, reason) {
  if (issue.labels.includes(LABEL.mockup)) return { type: 'run', role: 'designer', issue: issue.number, pr: null, reason: 'mockup' };
  return { type: 'run', role: roleOf(issue), issue: issue.number, pr: null, reason };
}

/** Who works on a ticket: ideas have their own roles, others a `role:*` label (default: backend developer). */
export function roleOf(issue) {
  if (issue.labels.includes(LABEL.proposed)) return 'idea-judge';
  if (issue.labels.includes(LABEL.idea)) return 'ticket-writer';
  const label = issue.labels.find((l) => l.startsWith('role:'));
  return label ? label.slice('role:'.length) : 'backend-developer';
}

export function issueOfBranch(branch) {
  const match = /^feature\/(\d+)-/.exec(branch);
  return match ? Number(match[1]) : null;
}

/** Issue numbers from "Depends on: #1, #2" lines. */
export function dependencies(body) {
  return [...(body ?? '').matchAll(/^depends on:(.*)$/gim)].flatMap((line) =>
    [...line[1].matchAll(/#(\d+)/g)].map((m) => Number(m[1])),
  );
}

const NOT_BEFORE = /^not before:(.*)$/gim;
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/i;
/** Anybody can open an issue: a longer text is no date and is not searched, and a warning quotes no more than this. */
const LONGEST_LINE = 100;
/** Unreadable lines reported per ticket; the next ones show when these are corrected. */
const REPORTED_LINES = 3;

/** The time in ms of one date or date-time of a `Not before:` line, or null. A date alone is 00:00 UTC, a time without zone UTC. */
function instant(text) {
  const trimmed = text.trim();
  if (trimmed.length > LONGEST_LINE) return null; // before the replace, whose time grows with the square of the length
  const value = trimmed.replace(/^[`*_]+|[`*_]+$/g, '').trim();
  if (!ISO.test(value)) return null;
  const day = Date.parse(value.slice(0, 10)); // Date.parse makes 3 March of 31 February
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  const zoned = value.length > 10 && !/(Z|[+-]\d{2}:\d{2})$/i.test(value) ? `${value}Z` : value;
  const ms = Date.parse(zoned);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * When the ticket may start, from its lines "Not before: 2027-01-01T00:00Z" (or a date: 00:00 UTC): the latest of
 * them in ms, or null without a readable one.
 */
export function notBefore(body) {
  const times = [...(body ?? '').matchAll(NOT_BEFORE)].map((line) => instant(line[1])).filter((ms) => ms !== null);
  return times.length ? Math.max(...times) : null;
}

/** The first `Not before:` lines that cannot be read, shortened; they hold nothing and are reported in the summary of the run. */
export function unreadableNotBefore(body) {
  return [...(body ?? '').matchAll(NOT_BEFORE)]
    .filter((line) => instant(line[1]) === null)
    .slice(0, REPORTED_LINES)
    .map((line) => line[0].trim())
    .map((line) => (line.length > LONGEST_LINE ? `${line.slice(0, LONGEST_LINE)}…` : line));
}

function priority(issue) {
  const label = issue.labels.find((l) => /^P\d$/.test(l));
  return label ? Number(label[1]) : 2;
}

/** Tickets for older SonarQube findings come after all other work, whatever their priority. */
const later = (issue) => (issue.labels.includes(LABEL.sonar) ? 1 : 0);

function byUrgency(a, b) {
  return (
    later(a) - later(b) ||
    priority(a) - priority(b) ||
    (a.milestone ?? 0) - (b.milestone ?? 0) || // without one: fixes and security updates
    a.number - b.number
  );
}

/**
 * The next steps of one PR. `mine` are the agents working on it now. `approved`: it can land (train.mjs decides how);
 * `testing`: it is approved and its checks run, so it is being tested on top of the newest main.
 */
/** Whether a builder is at work on the PR, so that nothing else happens to it. */
export function beingChanged(pr, running) {
  const issue = issueOfBranch(pr.branch);
  const needed = requiredReviews(pr.files);
  return running.some((r) => (r.pr === pr.number || (issue !== null && r.issue === issue)) && !needed.includes(r.role));
}

/** How many of the tickets wait for a file that the PR changes. `tickets`: those that could start otherwise. */
export const heldBy = (pr, tickets) => tickets.filter((t) => overlap(filesOfTicket(t), pr.files)).length;

/** A PR that needs no agent any more: it only waits for its turn to be merged. */
const finished = (pr) => !pr.conflicting && pr.checks === 'success' && requiredReviews(pr.files).every((role) => pr.reviews[role] === 'success');

/** Only the gate guard rejects the PR and a builder has looked at the commit (guard-owner.mjs). A conflict is still solved. */
const withOwner = (pr) => Boolean(pr.guard?.held) && !pr.conflicting;

function decidePr(pr, issue, mine) {
  const run = (role, reason) => ({ type: 'run', role, issue: issue?.number ?? null, pr: pr.number, reason });
  const builder = issue ? roleOf(issue) : 'backend-developer';
  const needed = requiredReviews(pr.files);
  const approved = needed.every((role) => pr.reviews[role] === 'success');
  const rework = (role, reason) => ({ actions: mine.length ? [] : [run(role, reason)] });
  if (mine.some((r) => !needed.includes(r.role))) return { actions: [] }; // a builder is changing it
  if (pr.conflicting) return rework(builder, 'merge-conflict');
  if (withOwner(pr)) return { actions: [], held: true };
  if (pr.checks === 'pending') return { actions: [], testing: approved };
  if (pr.checks === 'failure') {
    const stuck = pr.sameFailureCount >= SAME_FAILURE_BEFORE_DEBUGGER;
    return rework(stuck ? 'debugger' : builder, 'checks-failed');
  }
  if (needed.some((role) => pr.reviews[role] === 'failure')) return rework(builder, 'changes-requested');
  if (!approved) {
    const missing = reviewsNow(needed, pr.reviews).filter((role) => !mine.some((r) => r.role === role));
    return { actions: missing.map((role) => run(role, 'review-needed')) };
  }
  return { actions: [], approved: true };
}

const CRASHED = ['failure', 'timed_out', 'startup_failure'];
const CRASH_PAUSE_MINUTES = 10;
const LONGEST_CRASH_PAUSE_MINUTES = 60;
const workOf = ({ role, issue, pr }) => (issue || pr ? `${issue ?? '-'}/${pr ?? '-'}` : role);

/**
 * Work whose newest runs crashed, for example before the model started. Such a run cannot put its ticket to rest itself.
 * @param {object[]} runs finished agent runs as GitHub lists them, newest first
 * @returns {Map<string, { role, issue, pr, count: number, started: number, last: number }>} crashes in a row, and when the newest began and ended
 */
export function crashesOf(runs) {
  const crashes = new Map();
  const recovered = new Set();
  for (const r of runs) {
    const work = parseRun(r.display_title);
    const key = workOf(work);
    if (r.conclusion === 'success') recovered.add(key);
    if (!work.role || recovered.has(key) || !CRASHED.includes(r.conclusion)) continue;
    const known = crashes.get(key);
    if (known) known.count++;
    else crashes.set(key, { ...work, count: 1, started: Date.parse(r.created_at), last: Date.parse(r.updated_at) });
  }
  return crashes;
}

/** After a crash the same work pauses for 10 minutes, then 20, 40 and at most 60, so a fault cannot become a loop. */
function pausedByCrash(crash, now) {
  if (!crash) return false;
  const pause = Math.min(CRASH_PAUSE_MINUTES * 2 ** (crash.count - 1), LONGEST_CRASH_PAUSE_MINUTES);
  return now - crash.last < pause * 60_000;
}

/**
 * @param {object} state enabled, now (ms), issues, prs, closedIssues (Set), running (agents at work:
 *   { role, issue, pr }), slots (how many agents may work at the same time), crashes (from crashesOf), train (train.mjs),
 *   mainRed (the newest finished run of CI on main failed: nothing lands but its repair),
 *   limit (the state of a reached plan limit, limit.mjs: while it lasts, at most one run starts, marked `probe`)
 * @returns {object[]} everything that can happen now, most important first
 */
export const decideAll = (state) => decideWithReasons(state).actions;

/**
 * The decision and why each open ticket is or is not being worked on (waiting.mjs words it). The reasons are noted
 * where the decision is made, so they cannot differ from it.
 * @returns {{ actions: object[], reasons: { issue: number, reasons: object[] }[], warnings: string[] }} reasons: one
 *   entry per open ticket that is not an epic; its first reason is the one that counts, the others hold as well.
 *   warnings: lines of tickets that cannot be read, for the summary of the run (missing when switched off)
 */
export function decideWithReasons(state) {
  if (!state.enabled) return { actions: [], reasons: [] };
  const running = state.running ?? [];
  const slots = state.slots ?? 1;
  const actions = [];
  const started = [];
  const phase = phaseOf(state.limit, state.now);
  const limited = phase !== 'over';
  const served = servedSince(state.limit, state.now);
  const notes = new Map();
  const note = (number, reason) => {
    if (number === null || number === undefined) return;
    notes.set(number, [...(notes.get(number) ?? []), reason]);
  };
  /** Adds the action and says whether it was added, or why not: 'limit' (the plan has no capacity), 'full' (no free place) or 'crash' (pauses). */
  const add = (action) => {
    if (action.type === 'run') {
      if (limited && (phase !== 'due' || started.length)) return 'limit';
      if (running.length + started.length >= slots) return 'full';
      if (pausedByCrash(state.crashes?.get(workOf(action)), state.now)) return 'crash';
      if (limited) action.probe = true; // the one try of the plan
      started.push(action);
    }
    actions.push(action);
    return 'added';
  };
  const crashUntil = (action) => {
    const crash = state.crashes.get(workOf(action));
    return crash.last + Math.min(CRASH_PAUSE_MINUTES * 2 ** (crash.count - 1), LONGEST_CRASH_PAUSE_MINUTES) * 60_000;
  };
  const noteMissed = (action, result) => {
    if (result === 'full') note(action.issue, { kind: 'no-free-place', slots, work: action.reason, pr: action.pr });
    if (result === 'limit') note(action.issue, { kind: 'limit', trying: state.limit.trying ?? started[0] ?? null, until: Date.parse(state.limit.nextTry) });
    if (result === 'crash') note(action.issue, { kind: 'resting', cause: 'crash', until: crashUntil(action) });
  };
  const busy = (issue) => [...running, ...started].some((r) => r.issue === issue.number);
  // While the plan has no capacity the common state decides who tries when, not the rest of each ticket; and once the
  // plan serves again, a ticket that went to rest before starts at once.
  const released = (issue) => issue.labels.includes(LABEL.waiting) && (limited || issue.updatedAt < served);
  const resting = (issue) =>
    issue.labels.includes(LABEL.waiting) && !released(issue) &&
    state.now - issue.updatedAt < RETRY_WAITING_MINUTES * 60_000;
  const issues = new Map(state.issues.map((i) => [i.number, i]));
  // A blocked ticket waits for the ticket writer's decision (step 3); a ticket whose new dependency is open waits for it.
  const blocked = (issue) => issue.labels.includes(LABEL.blocked);
  const waitsFor = (issue) => !dependencies(issue.body).every((d) => state.closedIssues.has(d));
  // A ticket that waits for a date: nothing but the ticket writer of a blocked ticket starts before it (to correct it).
  const early = (issue) => (notBefore(issue.body) ?? -Infinity) > state.now;
  // A PR that is still not done after a day is a hard one. It is never given up, but between two attempts
  // it pauses, and it no longer keeps other tickets from starting.
  const isHard = (pr) => state.now - pr.createdAt > HARD_PR_AFTER_HOURS * 3_600_000;
  const ownPrs = state.prs.filter((p) => issueOfBranch(p.branch) !== null || p.branch.startsWith('maintenance/'));
  const withPr = new Set(ownPrs.map((p) => issueOfBranch(p.branch) ?? p.branch));
  const interrupted = (issue) => issue.labels.includes(LABEL.working) || issue.labels.includes(LABEL.waiting);
  // A new ticket that only a missing place or a file in use can keep from starting.
  const startable = (issue) =>
    issue.labels.includes(LABEL.ready) && issue.epic !== false && // without an epic an agent would not see the bigger picture
    !withPr.has(issue.number) && !interrupted(issue) && !busy(issue) && !blocked(issue) && !waitsFor(issue) && !early(issue);

  // 1. Finish what is started: PRs first. The order decides who lands and who gets a free place: the repair of a red
  // main, then hard PRs, so that none waits for ever, then the PR that holds the most tickets, then the oldest.
  const waitingTickets = state.issues.filter(startable);
  const ranked = ownPrs.map((pr) => ({
    pr,
    repair: Boolean(state.mainRed) && issues.get(issueOfBranch(pr.branch))?.title === MAIN_REPAIR,
    hard: isHard(pr),
    holds: isHard(pr) ? 0 : heldBy(pr, waitingTickets),
  })).sort((a, b) => b.repair - a.repair || b.hard - a.hard || b.holds - a.holds || a.pr.number - b.pr.number);
  let inProgress = 0; // work that needs an agent now or soon
  let waiting = 0; // PRs that only wait for their checks
  let toMerge = 0; // PRs that only wait for their turn to be merged
  const approved = [];
  let testing = false;
  for (const { pr, hard, holds } of ranked) {
    const number = issueOfBranch(pr.branch);
    const issue = issues.get(number);
    if (issue && (blocked(issue) || waitsFor(issue) || early(issue))) continue; // its PR stays open, with all its work, until then
    const held = withOwner(pr);
    if (held) waiting += !hard && pr.guard.rest === 'pending' ? 1 : 0; // no agent can do anything for it
    else if (!hard && finished(pr)) toMerge++;
    else if (!hard && pr.checks === 'pending') waiting++;
    else if (!hard) inProgress++;
    if (issue && !held && resting(issue)) {
      note(issue.number, { kind: 'resting', cause: 'limit', until: issue.updatedAt + RETRY_WAITING_MINUTES * 60_000 });
      continue;
    }
    const mine = running.filter((r) => r.pr === pr.number || (number !== null && r.issue === number));
    const next = decidePr(pr, issue, mine);
    if (next.approved) approved.push({ number: pr.number, sha: pr.sha, behind: pr.behind, issue: issue?.number ?? null, repairs: issue?.title === MAIN_REPAIR });
    testing ||= Boolean(next.testing);
    const lastTouched = Math.max(pr.updatedAt, issue?.updatedAt ?? 0);
    if (hard && !(issue && released(issue)) && REWORK.has(next.actions[0]?.reason) && state.now - lastTouched < HARD_PR_PAUSE_HOURS * 3_600_000) {
      note(number, { kind: 'pr', pr: pr.number, state: 'pauses', until: lastTouched + HARD_PR_PAUSE_HOURS * 3_600_000 });
      continue;
    }
    for (const action of next.actions) noteMissed(action, add(action));
    if (next.approved) note(number, { kind: 'pr', pr: pr.number, state: 'approved', holds });
    else if (next.held) note(number, { kind: 'guard', pr: pr.number, state: pr.guard.rest === 'pending' ? 'checks' : 'owner' });
    else if (!next.actions.length) note(number, { kind: 'pr', pr: pr.number, state: pr.checks === 'pending' ? 'checks' : 'working' });
  }

  // Landing comes first: it needs no agent, and it frees the files that other tickets wait for.
  actions.unshift(...decideLanding(approved, state.train ?? null, testing, Boolean(state.mainRed)));

  // 2. Resume tickets that were interrupted before they had a PR.
  const open = [...state.issues].sort(byUrgency);
  const isIdea = (i) => i.labels.includes(LABEL.idea) || i.labels.includes(LABEL.proposed);
  const unfinished = open.filter(
    (i) => !withPr.has(i.number) && !blocked(i) && !waitsFor(i) && !early(i) && interrupted(i),
  );
  inProgress += unfinished.filter((i) => !isIdea(i)).length;
  for (const issue of unfinished) {
    if (busy(issue)) continue;
    if (resting(issue)) {
      note(issue.number, { kind: 'resting', cause: 'limit', until: issue.updatedAt + RETRY_WAITING_MINUTES * 60_000 });
      continue;
    }
    const role = roleOf(issue);
    const reason = { 'idea-judge': 'judge', 'ticket-writer': 'idea' }[role];
    const action = reason ? { type: 'run', role, issue: issue.number, pr: null, reason } : firstRun(issue, 'resume');
    noteMissed(action, add(action));
  }

  // 3. Judge proposed ideas, and turn accepted or human ones into tickets. One at a time, so that the ticket
  // writer sees the tickets of the idea before.
  // A blocked ticket goes to the ticket writer first, once: its run removes the label when it has decided.
  let thinking = [...running, ...started].some((r) => r.role === 'idea-judge' || r.role === 'ticket-writer');
  // Only a trusted one: prepare.mjs refuses the others, and their failing runs would hold up the rest.
  const stuck = open.find((i) => blocked(i) && i.trusted && !busy(i) && !resting(i));
  if (stuck && !thinking) {
    const action = { type: 'run', role: 'ticket-writer', issue: stuck.number, pr: null, reason: 'blocked' };
    noteMissed(action, add(action));
    thinking = started.some((r) => r.role === 'ticket-writer');
  }
  const idea = open.find((i) => i.labels.includes(LABEL.proposed) && i.trusted) ?? open.find((i) => i.labels.includes(LABEL.idea) && i.trusted);
  if (idea && !thinking && !busy(idea) && !resting(idea)) {
    const judge = idea.labels.includes(LABEL.proposed);
    const action = { type: 'run', role: judge ? 'idea-judge' : 'ticket-writer', issue: idea.number, pr: null, reason: judge ? 'judge' : 'idea' };
    noteMissed(action, add(action));
  }

  // 4. Start new tickets while there is room. Tickets that rest (out of tokens) keep their place, so a reached
  // limit does not start one ticket after another. Different kinds of work first: they rarely touch the same files.
  const candidates = open.filter(startable);
  // One security ticket does not wait for a free kind of agent. Only one, because their repairs often touch the same files.
  const isSecurity = (i) => i.labels.includes(LABEL.security);
  let repairing = open.some((i) => isSecurity(i) && (withPr.has(i.number) || unfinished.includes(i) || busy(i)));
  // Files that somebody is changing. A PR that is stuck for more than a day does not hold them any longer.
  const held = [
    ...state.prs.filter((p) => !isHard(p)).map((p) => ({ files: p.files, pr: p.number })),
    ...open.filter((i) => !withPr.has(i.number) && !isIdea(i) && (unfinished.includes(i) || busy(i))).map((i) => ({ files: filesOfTicket(i), issue: i.number })),
  ];
  const taken = held.map((h) => h.files);
  const inWork = open.filter((i) => !isIdea(i) && (withPr.has(i.number) || unfinished.includes(i) || busy(i)));
  const postponed = [];
  // A postponed ticket also holds its files against less urgent ones, so that they cannot pass it again and again.
  const free = (i) => {
    const files = filesOfTicket(i);
    // Without named files nobody knows what it will touch, so it only runs next to other kinds of work
    if (!files.length && inWork.some((x) => roleOf(x) === roleOf(i))) return false;
    return !taken.some((t) => overlap(files, t)) && !postponed.some((p) => priority(p) < priority(i) && overlap(files, filesOfTicket(p)));
  };
  // The repair of a red main waits for no limit and no file: the PRs that hold them can only land after it.
  const repair = state.mainRed ? candidates.findIndex((i) => i.title === MAIN_REPAIR) : -1;
  if (repair >= 0) {
    const [first] = candidates.splice(repair, 1);
    taken.push(filesOfTicket(first));
    held.push({ files: filesOfTicket(first), issue: first.number });
    inWork.push(first);
    inProgress++;
    const action = firstRun(first, 'start');
    noteMissed(action, add(action));
  }
  // When as many PRs wait to be merged as agents may work, more would only become conflicts.
  while (candidates.length && toMerge < slots && inProgress < slots && inProgress + waiting < slots + WAITING_PRS && running.length + started.length < slots) {
    if (!free(candidates[0])) {
      note(candidates[0].number, whyNotFree(candidates[0]));
      postponed.push(candidates.shift());
      continue;
    }
    const roles = new Set([...running, ...started].map((r) => r.role));
    const urgent = candidates.filter((i) => later(i) === later(candidates[0]) && priority(i) === priority(candidates[0]) && free(i));
    const next = (repairing ? undefined : urgent.find(isSecurity)) ?? urgent.find((i) => !roles.has(roleOf(i))) ?? candidates[0];
    if (isSecurity(next)) repairing = true;
    taken.push(filesOfTicket(next));
    held.push({ files: filesOfTicket(next), issue: next.number });
    inWork.push(next);
    candidates.splice(candidates.indexOf(next), 1);
    inProgress++;
    const action = firstRun(next, 'start');
    noteMissed(action, add(action));
  }

  // Why the free candidates that are left did not start: the first limit of the loop above that holds.
  const limit = toMerge >= slots ? { limit: 'to-merge', count: toMerge }
    : inProgress >= slots ? { limit: 'in-progress', count: inProgress }
      : inProgress + waiting >= slots + WAITING_PRS ? { limit: 'waiting-prs', count: waiting }
        : { limit: 'agents', count: running.length + started.length };
  for (const i of candidates) {
    if (!free(i)) note(i.number, whyNotFree(i));
    else if (limited) noteMissed({ issue: i.number }, 'limit');
    else note(i.number, { kind: 'no-free-place', slots, ...limit });
  }
  const warnings = state.issues.flatMap((i) => unreadableNotBefore(i.body).map((line) => `#${i.number}: "${line}" is no date (2027-01-01 or 2027-01-01T00:00Z), so it does not hold the ticket`));
  return { actions, reasons: reasonsOf(), warnings };

  /** Which file and which PR or ticket keep a postponed ticket from starting. */
  function whyNotFree(i) {
    const files = filesOfTicket(i);
    if (!files.length) return { kind: 'same-kind', role: roleOf(i) };
    for (const h of held) {
      const file = sharedFile(files, h.files);
      if (file) return { kind: 'same-file', file, ...(h.pr ? { pr: h.pr } : { issue: h.issue }) };
    }
    const before = postponed.find((p) => priority(p) < priority(i) && overlap(files, filesOfTicket(p)));
    return before ? { kind: 'same-file', file: sharedFile(files, filesOfTicket(before)), issue: before.number, earlier: true } : { kind: 'same-kind', role: roleOf(i) };
  }

  function reasonsOf() {
    return state.issues.filter((i) => !i.labels.includes('epic')).sort((a, b) => a.number - b.number).map((i) => {
      const reasons = [];
      const agent = running.find((r) => r.issue === i.number);
      if (agent) reasons.push({ kind: 'running', role: agent.role, pr: agent.pr });
      const action = actions.find((a) => a.issue === i.number || a.members?.some((m) => m.issue === i.number));
      if (action) reasons.push({ kind: 'next', action: action.type, role: action.role ?? null, work: action.reason ?? null, pr: action.pr ?? null });
      if (blocked(i)) reasons.push({ kind: 'blocked' });
      const open = dependencies(i.body).filter((d) => !state.closedIssues.has(d));
      if (open.length) reasons.push({ kind: 'waits-for', issues: open });
      if (early(i)) reasons.push({ kind: 'not-before', until: notBefore(i.body) });
      const noted = notes.get(i.number) ?? [];
      if (i.labels.includes(LABEL.owner) && !noted.some((r) => r.kind === 'guard')) reasons.push({ kind: 'needs-owner' });
      reasons.push(...noted);
      if (i.labels.includes(LABEL.ready) && i.epic === false) reasons.push({ kind: 'no-epic' });
      if (!reasons.length) reasons.push(isIdea(i) ? { kind: 'idea' } : { kind: 'not-ready' });
      return { issue: i.number, reasons };
    });
  }
}

/** The most important next step, or null when there is nothing to do. */
export const decide = (state) => decideAll(state)[0] ?? null;

/** Role, ticket and PR of an agent run, from its name: "role · issue 7 · PR 50 · reason". */
export function parseRun(name) {
  const match = /^([\w-]+) · issue (\d+|-) · PR (\d+|-) · /.exec(name);
  if (!match) return { role: null, issue: null, pr: null };
  const number = (x) => (x === '-' ? null : Number(x));
  return { role: match[1], issue: number(match[2]), pr: number(match[3]) };
}
