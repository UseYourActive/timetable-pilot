// A PR that only the gate guard rejects, and that a builder has looked at without finding anything to change, goes to
// the owner once (docs/agents/README.md, "A PR that only the gate guard rejects"). Everything that talks to GitHub comes
// in as an argument, so it is tested without network in guard-owner.test.mjs; run.mjs passes the real functions.
import { gateState, issueOfBranch, LABEL, parseRun, requiredReviews, roleOf } from './decide.mjs';
import { recordPath } from './run-record.mjs';

const GUARD = 'gate-guard';
/** Results of a run in which the model answered; after `out-of-tokens`, `crashed` or `rehearsal` nobody has looked. */
const LOOKED = new Set(['done', 'no-change']);
const DAY = 86_400_000;
const MARK = /^<!-- guard-to-owner: ([0-9a-f]+) -->/;
const markOf = (sha) => `<!-- guard-to-owner: ${sha} -->`;

/**
 * What the guard says about the newest commit. `rest` is the state of all other checks (gateState); the guard is
 * `alone` when it is red and none of them failed.
 */
export function guardOf(runs, statuses) {
  const guard = statuses.find((s) => s.context === GUARD); // newest first
  const red = guard?.state === 'failure';
  const rest = gateState(runs, [{ context: GUARD, state: 'success' }]);
  return { red, alone: red && rest !== 'failure', rest, at: guard?.created_at ?? null, description: guard?.description ?? '' };
}

/** The finished runs that were started for this PR because of the guard's status: candidates for a look at the commit. */
export const runsAfter = (guard, pr, finished) => finished.filter((r) => r.status === 'completed' && parseRun(r.display_title).pr === pr
  && r.display_title.split(' · ')[3] === 'checks-failed' && Date.parse(r.created_at) > Date.parse(guard.at));

/** Where the record of a run can be: under the day it finished, which can be a day after the one it was created on. */
export function recordPaths(run) {
  const created = Date.parse(run.created_at);
  const days = [Date.parse(run.updated_at ?? run.created_at), created, created + DAY];
  return [...new Set(days.map((ms) => recordPath({ finishedAt: new Date(ms).toISOString(), runId: run.id, attempt: run.run_attempt ?? 1 })))];
}

/** The commits handed over already. Everybody can comment, so only comments of the bot count, and only a mark at their start. */
export const handedCommits = (comments, bot) => new Set(comments.filter((c) => bot && c.user?.login === bot)
  .map((c) => MARK.exec(c.body ?? '')?.[1]).filter(Boolean));

/** The first of the runs whose record shows that the model looked at the commit, or null. */
async function lookOf(runs, readFile) {
  for (const run of runs) {
    for (const path of recordPaths(run)) {
      const result = (await readFile(path))?.record?.result;
      if (LOOKED.has(result)) return { id: run.id, url: run.html_url };
      if (result) break;
    }
  }
  return null;
}

/**
 * The guard of one PR for the decision: `held` stops the repair of the failed checks. Comments and records are read only
 * when the guard is alone red or the ticket has `needs-owner`, so a quiet day costs no request. `target` is where the
 * hand-over goes: the open ticket, or the PR itself when it has none.
 * @param {{ pr: object, issue: object | undefined, labels: string[], runs: object[], statuses: object[], finished: object[], bot: string }} what
 *   `labels` are those of the PR, `finished` the newest finished agent runs as GitHub lists them
 * @param {{ comments: (number: number) => Promise<object[]>, readFile: (path: string) => Promise<object | null>, log: (line: string) => void }} github
 */
export async function readGuard({ pr, issue, labels, runs, statuses, finished, bot }, { comments, readFile, log }) {
  const guard = { ...guardOf(runs, statuses), target: issue?.number ?? pr.number, held: false, commits: new Set(), look: null, unread: false };
  guard.labelled = (issue?.labels ?? labels).includes(LABEL.owner);
  if (!guard.alone && !guard.labelled) return guard;
  try {
    guard.commits = handedCommits(await comments(guard.target), bot);
    if (!guard.alone) return guard;
    if (!guard.commits.has(pr.sha)) guard.look = await lookOf(runsAfter(guard, pr.number, finished), readFile);
    guard.held = guard.commits.has(pr.sha) || guard.look !== null;
  } catch (error) {
    // Unknown whether somebody has looked: better wait for the next decision than start one builder too many
    log(`::warning::The gate guard of PR #${pr.number} not checked: ${error.message}`);
    Object.assign(guard, { unread: true, held: guard.alone });
  }
  return guard;
}

/**
 * What goes to the owner now, and what comes back from them because the PR has a new commit or its guard is not red.
 * @returns {{ handOvers: { target: number, pr: number, comment: string }[], takeBacks: { target: number, pr: number }[] }}
 */
export function planOwner(state) {
  const issues = new Map(state.issues.map((i) => [i.number, i]));
  const prs = state.prs.filter((p) => p.guard && !p.guard.unread);
  // A blocked ticket is with the ticket writer; what it decides may change the PR.
  const handOvers = prs.filter((p) => p.guard.look && p.guard.held && p.guard.rest === 'success' && !p.conflicting
    && !issues.get(p.guard.target)?.labels.includes(LABEL.blocked))
    .map((p) => ({ target: p.guard.target, pr: p.number, comment: ownerComment(p, issues.get(p.guard.target)) }));
  // The owner may have opened a second PR of the same ticket: it stays with them while one of its PRs still waits.
  const waits = new Set([
    ...handOvers.map((h) => h.target),
    ...prs.filter((p) => p.guard.red && p.guard.commits.has(p.sha)).map((p) => p.guard.target),
    ...state.prs.filter((p) => p.guard?.unread).map((p) => p.guard.target),
  ]);
  const takeBacks = new Map(prs.filter((p) => p.guard.labelled && p.guard.commits.size && !waits.has(p.guard.target))
    .map((p) => [p.guard.target, { target: p.guard.target, pr: p.number }]));
  return { handOvers, takeBacks: [...takeBacks.values()] };
}

/** Text of others as a block of code, in which `@name` and Markdown have no effect; it cannot end the block itself. */
function asCode(text) {
  const line = text.replace(/\s+/g, ' ').trim() || '(no message)';
  const fence = '`'.repeat(Math.max(3, ...[...line.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${fence}text\n${line}\n${fence}`;
}

/** The comment that hands a PR to the owner. */
export function ownerComment(pr, issue) {
  const missing = requiredReviews(pr.files).filter((role) => pr.reviews?.[role] !== 'success');
  const inputs = [`role \`${issue ? roleOf(issue) : 'backend-developer'}\``, ...(issue ? [`ticket \`${issue.number}\``] : []), `PR \`${pr.number}\``, 'the reason `changes-requested`'];
  return [
    `${markOf(pr.sha)}\n**Only the gate guard rejects PR #${pr.number}, and a builder found nothing to change. The owner decides.** Until the PR changes, no builder starts for the failed check.`,
    `The guard says about commit ${pr.sha}:\n\n${asCode(pr.guard.description)}`,
    `- Run that changed nothing: ${pr.guard.look.url}\n- Required reviews missing on this commit: ${missing.join(', ') || 'none'}`,
    `**Accept:** close the PR and open one from the same branch (\`${pr.branch}\`) with the owner's own account. The guard allows it, the reviewers start, and the orchestrator merges it.`,
    `**Send it back:** write on ${issue ? 'this ticket' : 'this PR'} what to change and start the workflow "Agent" by hand with ${inputs.slice(0, -1).join(', ')} and ${inputs.at(-1)}.`,
  ].join('\n\n');
}

/**
 * Carries out planOwner. The comment comes last, and the label goes last when something is taken back: each is what the
 * next run looks at, so a failure in between is repeated. One that fails does not stop the others.
 * @returns {Promise<{ handed: number[], taken: number[] }>} the tickets and PRs whose change is complete
 */
export async function carryOutOwner({ handOvers, takeBacks }, { api, setLabels, owner, dryRun, log }) {
  const handed = [];
  const taken = [];
  const assignees = (target, method) => api(`/{repo}/issues/${target}/assignees`, { method, body: { assignees: [owner] } });
  const each = async (list, done, words, change) => {
    for (const x of list) {
      log(`${words}: #${x.target} (PR #${x.pr})`);
      try {
        if (!dryRun) await change(x);
        done.push(x.target);
      } catch (error) {
        log(`::warning::${words}: #${x.target} failed: ${error.message}`);
      }
    }
  };
  await each(handOvers, handed, 'To the owner', async ({ target, comment }) => {
    await setLabels(target, { add: [LABEL.owner], remove: [LABEL.working, LABEL.waiting] });
    await assignees(target, 'POST');
    await api(`/{repo}/issues/${target}/comments`, { method: 'POST', body: { body: comment } });
  });
  await each(takeBacks, taken, 'Back from the owner', async ({ target }) => {
    await assignees(target, 'DELETE');
    await setLabels(target, { remove: [LABEL.owner] });
  });
  return { handed, taken };
}

/** The state after that, so that the reasons of the same run show it. */
export const withOwner = (state, { handed, taken }) => ({
  ...state,
  issues: state.issues.map((i) => {
    if (handed.includes(i.number)) return { ...i, labels: [...i.labels.filter((l) => ![LABEL.working, LABEL.waiting, LABEL.owner].includes(l)), LABEL.owner] };
    return taken.includes(i.number) ? { ...i, labels: i.labels.filter((l) => l !== LABEL.owner) } : i;
  }),
});

/** Whether the orchestrator works on the PR at all (decide.mjs, ownPrs); others, such as those of the owner, are left alone. */
export const isAgentPr = (branch) => issueOfBranch(branch) !== null || branch.startsWith('maintenance/');
