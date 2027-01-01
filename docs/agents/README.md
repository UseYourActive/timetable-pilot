# How the agents work

You write an idea; the rest happens on GitHub. Decision record: [ADR 0011](../decisions/0011-autonomous-agents.md).

```mermaid
flowchart TD
  Innovator[Idea agent, only by hand] --> Judge{Judge}
  Judge -- rejected --> Reasons[Closed with reasons]
  Reasons -.-> Innovator
  Judge -- accepted --> Writer
  Idea[Your issue labelled idea] --> Writer[Ticket writer]
  Writer --> Ready[Ticket: agent:ready]
  Ready -- new page: design:mockup --> Mockup[Designer: mockup on the ticket]
  Mockup --> Build
  Ready --> Build[Builder commits to feature branch]
  Build --> PR[Pull request]
  PR --> CI{CI and gate guard}
  CI -- failed --> Build
  CI -- same failure again --> Debug[Debugger]
  Debug --> PR
  CI -- green --> Review{Reviewers}
  Review -- changes requested --> Build
  Review -- approved --> Merge[Merge and close ticket]
  Merge --> Ready
```

## Labels

| Label | Meaning |
| --- | --- |
| `idea` | Raw idea; the ticket writer splits it into tickets |
| `idea:proposed` | Idea of the idea agent; waits for the judge |
| `epic` | A bigger goal; its tickets are sub-issues (see Epics) |
| `improvement` | Comes from the idea loop. At 10 open ones the idea agent pauses |
| `needs-owner` | Only the owner can do this. The orchestrator sets and removes it for a [PR that only the gate guard rejects](#a-pr-that-only-the-gate-guard-rejects) |
| `agent:ready` | Complete ticket; starts when its dependencies are closed |
| `agent:working` | An agent has started it |
| `agent:waiting` | Out of tokens or stuck; retried after 30 minutes, without limit. While the plan has no capacity, one run tries for all (see Running out of tokens) |
| `agent:blocked` | Cannot be finished as written; the ticket writer decides (see Blocked tickets) |
| `role:*` | Which builder does it |
| `design:mockup` | A ticket for a new page: the designer puts a mockup on it before the builder starts (see Design) |
| `type:*` | Kind of ticket: `feature`, `bug`, `decision` or `dependency` |
| `P0`–`P3` | Priority; lower goes first |
| `sonarqube` | Older SonarQube finding; starts only after every other ready ticket |
| `security` | CodeQL alert on `main` (see Security alerts) |
| `retrospective` | Work finished before tickets existed |

## Working in parallel
Several agents work at the same time (variable `AGENTS_PARALLEL`), each on its own ticket and branch. A ticket starts only when nobody else is changing its files: `overlap.mjs` compares the files named in its section "Where to look" with those of the open PRs and of the tickets in work. Chapters of the thesis are written one after the other. The API contract, the settings file, the list of checks (`ci.yml`) and documents are shared, because tickets change different places in them; so are two test files that rarely conflict (see below). So a ticket must name the files it will change; one that names none does not run next to work of the same role. The files are a forecast: when two PRs still meet, the second one is brought up to date, tested again and repaired before it is merged. GitHub allows 5,000 requests an hour, shared by the orchestrator and all agents. The orchestrator therefore reads little about PRs that an agent is changing, and pauses when fewer than 700 are left. The reviews of a PR run together, except that the thesis reviewer goes first: the others start when it has approved the newest commit (`reviewsNow` in `decide.mjs`), because each of its rejections made all of them run again. All of them stay required.

Whether waiting is right is measured, not guessed: `node tools/orchestrator/conflicts.mjs 175` takes the newest merged PRs, finds every two that were open at the same time and changed a common file, and merges their last commits with `git merge-tree`, which changes no branch and no file. On 2026-12-28, 316 of 864 pairs had a common file and 125 of them conflict. Of the 80 pairs with a file that made tickets wait, 41 conflict in it, small changes as often as big ones, so code files stay exclusive. A test file is shared when at least 5 pairs had it in common and at most 30 % of them conflict: `tools/ci/ci.test.mjs` (2 of 11) and `tools/github/workflows.test.mjs` (2 of 7). The list `SHARED` in `overlap.mjs` never changes by itself; the command measures and a PR decides. The numbers are an estimate, because the last commit of a PR often already contains `main` with the other PR.

The repair of a PR starts with its first failed check, also while others are still running. No machine waits for that failure: the orchestrator finds it at its next start, and it is started after every run of CI, the gate guard, CodeQL and an agent, by labels and by the pulse (see [From a failed check to its repair](#from-a-failed-check-to-its-repair)). Checks that fail later are written to `.agent/checks.md` every minute, which the agent reads before each commit. PRs that only wait for their checks take no place: up to two more tickets start meanwhile. Approved PRs that wait for their turn to be merged take no place either, until as many of them wait as agents may work.

Every test job writes a summary at the top of its run: the number of tests, each failure with name, message and file, and the slowest tests (`tools/ci/test-report.mjs`, which reads the JUnit reports of Surefire, Vitest and `node --test`). After each CI run, `unreliable-tests.yml` keeps the failures on the data branch `agent-runs` (`tests/<commit>/`) and opens one ticket with the label `unreliable-test` for a test that failed in one run and passed in another of the same commit (`tools/ci/unreliable.mjs`). It runs from `main` with its own token, so CI keeps its read-only rights. It skips runs of pull requests from forks, and the ticket carries no text of the artifacts (which the pull request writes): only the file of the test if it exists on `main`, a fingerprint of the test id, the known job and the links to both runs. Our own script was chosen over `dorny/test-reporter` and `EnricoMi/publish-unit-test-result-action`, which both need `checks: write` (the second also `pull-requests: write`); the step summary needs no right.

The order of the PRs decides who lands first and who gets a free place for its repair or review (`decideWithReasons` in `decide.mjs`): the repair of a red `main`, then PRs older than 24 hours (oldest first, so none waits for ever), then the PR that holds the most tickets, then the oldest. A PR holds a ticket that could start otherwise (`agent:ready`, with an epic, no PR of its own, not blocked, dependencies closed) and shares a file with it (`heldBy`). A PR older than 24 hours holds no files, so it counts none. The number counts, not the priority of the tickets, and it is in the reason of an approved PR (#618).

Approved PRs land together (`train.mjs`). The orchestrator merges the first eight of them into a branch `landing/*` and opens a draft PR for it, so all checks test them together on the newest `main`, once. When they are green, each PR is merged on its own, in the same order, and the draft is closed. Only the tested commits are merged: when `main` or one of the PRs gets another commit, the train is given up and a new one starts. A PR that conflicts with an earlier one stays out. When the train fails, its first PR gets the newest `main` and is tested alone, so it is merged or goes back to its builder, and the others start again together. A single approved PR needs no train: it gets the newest `main`, is tested again, and is merged. A red `main` (the newest finished run of CI on `main` failed) stops all landing until it is green: no train starts or lands, and a failed train blames nobody. Only the repair lands, a PR that already contains the newest `main` and is green on top of it. The ticket `Fix the workflow "CI" on main` starts before all others and waits for no limit; its PR lands first and gets the newest `main` when it has moved. `node tools/orchestrator/merge-times.mjs [count] [--until ISO]` prints the minutes from the last approving review to the merge of the newest PRs and their median (on 2026-12-28: 15 minutes over the 20 PRs before the train, 11 over the 20 after it). Reviews stay valid, because nothing in the PR itself has changed ([after a merge of `main`](#reviews-after-a-merge-of-main)). When the plan's limit is reached, one run tries it for all, and the waiting tickets keep their places.

A higher number finishes sooner and reaches the limit of the plan sooner.

#### Reviews after a merge of main
A merge of `main` made by GitHub ("Update branch") keeps the verdicts of the commit before it. So does one that a builder made with `git merge`, when it added nothing of its own (`merge-reviews.mjs`, #816). The orchestrator compares path, mode and content of every file in four commits: the merge base, the reviewed commit, the merged commit of `main`, and the merge.

| File | Reviews count only if the merge has |
| --- | --- |
| The PR left it alone | exactly the version of `main` (also when `main` removed it) |
| Only the PR changed it | exactly the reviewed version |
| Both changed it | what git merges without a conflict (`git merge-file` decides, with the algorithm of `git merge`). When git reports a conflict in a `.md` file: git's text, with every conflict solved by keeping both additions, in either order and each in one piece |

In every other case all reviewers are asked again, for example when:
- a conflict in code was solved, however small;
- a conflict in a `.md` file is about a line that one side changed or removed, not only about additions;
- a file changed on both sides is binary, a symbolic link, missing in one of the four commits, or did not come back complete;
- GitHub cut a list of files (`truncated`, or 300 files changed on `main` since the merge base);
- the second parent is not on `main`;
- a request or git failed. The run then prints a warning with the commit and goes on with the other PRs.

A rejection is kept like an approval, and a verdict on the merge itself replaces the older one of that role. At most 10 merges in a row are followed. GitHub is asked only when the commit before the merge has a verdict of a role that has not judged the merge itself.

### What an agent is given
Before a run `prepare.mjs` reads the ticket, its epic and the PR from GitHub and writes two files; `context.mjs` builds the text. What is over is linked, not copied, because every further step of a run counts again what the agent has read.

| File | Content |
| --- | --- |
| `.agent/context.md` | The ticket and all trusted comments in full |
| | Of its epic: "The whole picture", "Goal", "Not part of it", "Done when", a link, and the list of its tickets with their state. An epic without one of these sections is copied in full |
| | Of its PR: the description, the newest review of each role in full, and one line with verdict, commit and link for each older one. A review that no role wrote, for example by the owner, always stays in full |
| `.agent/progress.md` | The progress notes of the earlier runs; `context.md` only names the file |

Reviews, comments and epics of accounts that are not trusted are left out. `node tools/orchestrator/context.mjs <pr>` (with `GH_TOKEN` and `GITHUB_REPOSITORY`) prints the part with the reviews of a PR and its length: for #279, with 38 reviews, 16,255 characters instead of 133,767.

### A later review of the same PR
A reviewer that reviewed the PR before is told the commit it saw: `prepare.mjs` finds the last review of the same role by the agents' bot (`lastReview` in `run-result.mjs`; a review starts with `**<role>:`), and `buildPrompt` names its commit. The code, security and thesis reviewers and the UI tester then work in this order:

1. Check each point of the earlier review.
2. Read what changed since that commit. Merges from `main` are in that range too, so only files that are also in `git diff origin/main...HEAD` belong to the PR.
3. Judge whether the change affects the rest.

An earlier approval is no proof, and any confirmed problem still rejects, also in a file that did not change. The code reviewer still confirms or rejects every criterion. When the commit is no longer in the history, because the branch was rewritten, the whole PR is reviewed as if for the first time. The designer has its own rule for new findings (see [Design](#design)).

## New ideas
The idea agent is stopped since 2026-12-31: the pulse no longer starts it, and it runs only when somebody starts the workflow "Scheduled agents" with the role `innovator`. In such a run it looks at the application from a different side and proposes at most three improvements. A second agent, which did not write them, checks the claims and accepts or rejects each one. Accepted ideas become tickets with low priority, so the annotation comes first. Rejected ideas are closed with the reasons, which the idea agent reads before its next proposal. To overrule the judge, reopen the idea with the label `idea`; to stop an idea, close it.

## The thesis text
A thesis writer drafts one section per ticket in `thesis/`, and an examiner checks every statement against the code, the measurements and the sources. A script builds the Word file from the official template. The author reads and corrects every chapter and writes the personal parts, which are marked `[АВТОР: …]`.

## Epics
Every ticket belongs to an epic, the bigger goal it helps to reach. The orchestrator starts no ticket without one; it asks the upkeep to link it first, and what fits nowhere belongs to "Epic: small improvements". Finished tickets and ideas have an epic too; an open idea gets it from the ticket writer. Epics are parent issues of GitHub with the label `epic`, and their page shows the progress. Each one gives the whole picture in the sections of the [template](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/templates/epic.md); a script checks that none is missing. An epic also stores for which tickets its text was written. When tickets were added or finished since then, the ticket writer brings the text up to date, at most every six hours. The texts of the first epics are in `tools/orchestrator/epics/`. The ticket writer links its tickets; `epics.mjs` links the others by label or milestone every two hours, and closes an epic a day after its last ticket. Only the ticket writer creates tickets directly. Other agents hand in work for another ticket with their result, and it becomes an idea for the ticket writer. A ticket without any label would never start, so every finished run and the regular upkeep look for one and make it an idea. An agent gets the aim of the epic and the list of its tickets together with its own ticket (see [What an agent is given](#what-an-agent-is-given)).

GitHub allows 100 sub-issues for one issue, finished ones included. When the newest part of an epic of `epics.mjs` has 95, the upkeep creates the next one with the same title and the ending `, part 2` (then `, part 3`); its text names the part before it, and its milestone comes from the same rule. A new ticket goes to the first part with a free place, and finished tickets stay where they are. Only epics written by the bot or a maintainer count, because anybody can open an issue with the label and the title of a part. An epic has at most 999 parts. A full part with a later one closes a day after its last ticket, also when the epic never ends. An epic that the ticket writer made has no text file, so at 95 the upkeep only prints a warning, and the ticket writer continues it. When GitHub refuses one link (404, or 422 while the ticket still has no epic), the run prints a warning with the ticket, the epic and the answer, does everything else and ends red, so `unstick.mjs` sees it. Any other error, such as a rate limit, ends the step at once.

## Fields of a ticket
GitHub shows fields beside the text of a ticket, and its filters and lists are only as good as they are. `tools/orchestrator/fields.mjs` fills the empty ones in every run of the upkeep (every two hours, after `epics.mjs`), for open and finished tickets alike. It only fills what is empty: it never changes the text of a ticket, a type or milestone already set, or the state, so no closed ticket is opened and a second run changes nothing. The summary of the run counts how many tickets have each field; a field that stays empty is listed there with its reason.

| Field | Who fills it | When it may stay empty |
| --- | --- | --- |
| Type (Bug, Feature, Task) | Every script that creates tickets (`createIssue` in `fields.mjs`), the ticket writer, else the upkeep. From the label `type:`: `type:bug`, `security` and `sonarqube` are Bug; `type:feature`, `improvement` and ideas are Feature; decisions, updates (`type:dependency`), epics and history are Task, and so is a ticket without any of these labels unless its title starts with "Fix". The labels `type:` stay, since the scripts read them. | Only when GitHub refuses the type: the upkeep app needs the installation permission Issues: Read and write, which only the owner can grant. The run then opens one ticket for the owner (`needs-owner`, `P1`, marker `<!-- fields:type-right -->`, "Grant the upkeep app the right to set the type of tickets") with the HTTP answer, or comments on it when it is open, and tries again next time; the first run that sets a type closes that ticket. |
| Milestone | The ticket writer, else the upkeep: the milestone of the ticket's epic, else the one of the epic's rule in `epics.mjs`, else the one most tickets of the epic have, else `M0 Foundation`. Finished tickets and ideas get one too. | Only when no milestone exists at all. |
| Labels | The ticket writer and the scripts: one `type:`, one `role:`, one priority, as in [Labels](#labels). | Ideas, epics, history and finished updates have no role or priority: nobody works on them any more. |
| Development (the pull request) | The PR of a builder says `Closes #n`, which GitHub shows under Development. For a finished ticket without such a link the upkeep adds one comment: the merged PR found by its branch `feature/<n>-…` or its title `(#n)`, the update a `[deps]` ticket analysed, or the reason there is none: the idea was handed on to the tickets its closing comment names after a hand-over word ("Turned into #89", "a duplicate of #270", or the list after "Split into two tickets:"; tickets mentioned in passing do not count), its comments name none, it became no ticket, it was closed as not planned, or the work was done before tickets existed. GitHub has no interface to add a PR to Development afterwards, so the comment shows it. References from other repositories are left out. | Epics: their tickets have the PRs. |
| Blocked by, blocking (dependencies) | The upkeep (`tools/orchestrator/blocked-by.mjs`, after `fields.mjs`), from the line `Depends on: #1, #2` of each open ticket, read with `dependencies()` of the orchestrator. The line stays the source: the orchestrator waits for the tickets it names and never reads the field. For a ticket with the line the field is made equal to it, so a ticket added to the line is added, one taken out of it is removed, and a second run sends no change. A ticket without the line is left as it is, also when its line was deleted. A line that names the ticket itself, a number that is no ticket (missing, or a pull request) or an epic gives a warning in the summary of the run instead of a relation; name the tickets of the epic instead. | Tickets without the line, and closed tickets. |
| Not before (a date) | Nobody: GitHub has no field for it. The line `Not before: 2027-01-01T00:00Z` (or a date alone, `Not before: 2027-01-01`, which means 00:00 UTC; a time without a zone is UTC) in the text of a ticket, read with `notBefore()` of the orchestrator, case-insensitive like `Depends on:`; of two lines the later date counts. Until that moment the orchestrator starts no builder, reviewer or debugger on the ticket or its PR, and does not start it as new work; only the ticket writer of a blocked ticket still runs, so that a wrong date can be corrected. The status page shows `waits until <date>`. A line that is no date (also a day that does not exist, or a text over 100 characters) holds nothing and gives a warning in the summary of the orchestrator's run that names the ticket and the line, shortened, at most three per ticket. Use it for work that waits for time (a measurement over days, a release), not for another ticket. | Tickets that wait for no date. |
| Assignee | Nobody. | Always: roles, not accounts, do the work, and the label `role:` names it. Only a ticket for the owner (`needs-owner`) is assigned. |
| Projects | Nobody. | Always: a board of a personal account needs a personal key; the [status page](#the-status-page) shows the same. |
| Priority field | Nobody. | Always: the labels P0 to P3 say it. |

## Security alerts
CodeQL checks every PR, in the languages whose files it changes (see [Length of CI](#length-of-ci)), and all of `main` after each merge. The orchestrator waits for the job that chooses the languages and for each analysis; when the choice fails, the PR is not merged. A PR with a new serious alert is not merged; its builder has to repair the cause. Alerts that are already on `main` become tickets within two hours (`security-tickets.mjs`), critical ones with P0, high ones with P1, medium ones with P2 and low ones (from the `security-extended` rules of `.github/codeql/codeql-config.yml`) with P3, of which at most three are open at once. One of them always gets the next free place among tickets of its priority, even when its kind of agent is already at work. An alert that is still open a day after its ticket was closed gets a new one; one of the weekly Scorecard only when a scan after the closing still finds it. SonarQube findings go the same way (`sonar-tickets.mjs`), and Dependabot opens PRs for libraries with known holes.

## Releases
Every day the release manager decides whether the application gets a new release. It says yes when users would notice something, the change is complete, and `main` is green. Then it opens a PR that adds a version to `CHANGELOG.md`. After the merge `release.yml` builds the images and creates the tag and the release. Its notes are that section of `CHANGELOG.md`, written for users, followed by the pull requests merged since the last release, grouped by the type of their title into features (`feat`), fixes (`fix`), updates (scope `deps` or `deps-dev`) and other changes (`tools/release/notes.mjs`; `node tools/release/notes.mjs` shows them for today). GitHub's own generated notes group by labels, which our PRs do not carry. `CHANGELOG.md` stays: its new section starts the release, and it says in a few lines what users gain, which the list of titles does not.

People who want to work along read [CONTRIBUTING.md](https://github.com/UseYourActive/timetable-pilot/blob/main/CONTRIBUTING.md); security problems are reported privately as [SECURITY.md](https://github.com/UseYourActive/timetable-pilot/blob/main/SECURITY.md) describes. CI checks every link of every markdown file in the `docs` job (`tools/docs/markdown-links.mjs`): a missing file or heading fails it, another site only when it answers 404 or 410 twice, ten seconds apart, and its outages are warnings. Version 1.0.0 is the one in which every feature of the annotation works.

## The clock
Nothing important depends on GitHub's schedules, which can be late or not start at all. A *pulse* (`pulse.yml`) wakes the orchestrator every 15 minutes, starts the regular work that is due (`pulse.mjs` lists it) and then starts the next pulse. Between two pulses the wait timer of the environment `pulse` runs, which uses no machine. When no pulse is waiting, the orchestrator starts one, so the two keep each other alive. A daily or weekly role that crashed is tried again after one hour, then two, four and at most a day, instead of waiting for its next turn.

If the agents pause because the limit of the plan is reached, one run tries it every 30 minutes, or right after the reset the plan named, so work normally continues within 45 minutes after the limit is lifted (see [One try for all](#one-try-for-all)).

## When agents crash
A run that crashes before its agent starts cannot put its ticket to rest. The orchestrator therefore pauses that work itself: 10 minutes after the first crash, then 20, 40 and at most 60, until a run succeeds. Other tickets continue. After five crashes in a row for one ticket, or one of a daily or weekly role, the debugger gets a ticket. Once that ticket is closed, only a run that began later and crashed brings a new one. When the last five runs of all agents crashed, no agent can help, so a ticket is assigned to the owner within about half an hour.

## Nothing stays stuck
`unstick.yml` looks every 30 minutes for work that nothing else would move:

| Found | What happens |
| --- | --- |
| Dependency analysis failed, or its merge was lost | Analysed again, up to three times a day; then a ticket for the debugger |
| Safe update whose checks fail | Tested again once; then its ticket goes to a builder |
| Update finished by a ticket | The old Dependabot PR is closed |
| Branch of a closed PR | Deleted; the PR can restore it |
| Failed workflow on `main` | Run again once; then an urgent ticket |
| PR of a scheduled agent that fails for a day | Closed; the next run starts again |
| Nothing merged for two days | A ticket for the owner with the likely causes |

`caches.yml` keeps the caches of GitHub Actions below 8 GB (GitHub removes the oldest above 10 GB, and losing the Maven cache of `main` means HTTP 429 from Maven Central). It runs when a PR closes and at least every hour from the pulse: it removes the caches of closed PRs, copies in open PRs of a cache that `main` has too (same key and version, #396) and, on `main`, older generations that nothing reads any more; the newest cache of each purpose always stays. The total is in the summary of each run, and a failure only warns. After each cleaning, `tools/orchestrator/cache-record.mjs` reads `/actions/cache/usage` and keeps the daily totals in a marked comment (`<!-- cache-usage-record -->`) on #328: one line per day with bytes, GB, count and whether it is below 8 GB (8 589 934 592 bytes); a day run more than once keeps its highest total. Only runs on `main` write it (a dispatch on `main` or a closed PR into `main`), never a local run or `--dry-run`. A failure of the record also only warns (#348). The record is a step of its own with the job token, because it finds its comment by the author `github-actions[bot]`; only the cleaning uses the token of the agent App (#465).

A ticket PR that fails for more than a day is still not given up. It pauses for three hours between attempts, and other tickets go on meanwhile.

### A PR that only the gate guard rejects
Some rejections of the gate guard are decisions: a feature that is removed on purpose takes its tests with it. A builder may neither add filler tests nor change the guard, so only the owner can decide, and further builders would change nothing (PR #1004 got eight on one commit). `guard-owner.mjs` hands such a PR over:

- **When.** `gate-guard` is red and no other check failed, and a builder has looked at the commit: a run on this PR with the reason `checks-failed`, created after the red status, has finished with the result `done` or `no-change` in its [record](#measuring-the-runs). A run that crashed or reached the plan limit is no look, so the next builder starts.
- **Then** no builder or debugger starts for that commit. While other checks run, the PR waits for them. When they are green, the ticket (or a PR without one) gets the label `needs-owner`, the owner as assignee and one comment with the message of the guard, the run and the missing reviews. A hidden mark with the commit in that comment of the bot makes sure that this happens once. A ticket that is `agent:blocked` stays with the ticket writer first.
- **Accept:** the owner closes the PR and opens one from the same branch with their own account; the guard allows it.
- **Send it back:** the owner writes on the ticket what to change and starts the workflow "Agent" by hand with the reason `changes-requested`. When that run ends without a commit, the PR stays with the owner.
- **Back.** With a new commit, or a guard that is no longer red, the orchestrator removes label and assignee, but only after a hand-over of its own. A merge conflict of such a PR is still solved by a builder.

A held PR takes no place of other tickets, but it keeps its files for the first day like any other PR. When GitHub does not answer while this is checked, the PR waits for the next decision.

### The button for the owner
[Is everything running?](../health.md) asks GitHub from the browser and shows whether the clock, the orchestrator, `main` and the agents work; it needs no workflow, so it also works when all stand still. Its button opens the workflow `repair.yml`: `repair.mjs` starts everything again, checks the result, and sends the debugger after the cause when that did not help or the owner describes a problem. Both use the same rules (`health.mjs`). The workflow reads with the job token and waits when the App has no requests left.

## Blocked tickets
Some tickets cannot be finished as they are written: a criterion contradicts another one or a check, needs something no run can do, or waits for something that cannot happen. Started again and again, such a ticket only uses up the plan. So a builder or a reviewer may return `blocked` instead (`SCHEMAS` in `run-result.mjs`) with four parts: the **criterion**, word for word; the **reason** why nobody can meet it as written; the **proof**, a command with its output, a file and line, or a failing test that another agent can repeat; and a **proposal**. The rule in the prompt: say `blocked` only when you know the goal cannot be reached as written; difficult, slow or not yet working means go on trying.

The way of a blocked ticket:

1. `finish.mjs` checks the report with `blockedOf()`. Without a proof (or another part) it is no block: a comment says so and the run counts as unfinished work, as with `done: false`. A reviewer then gives no verdict and its review runs again.
2. With all four parts the report becomes a comment on the ticket, marked `<!-- agent-blocked -->`, and the ticket gets `agent:blocked`. Its commits stay on the branch, an open PR stays open, and the progress notes stay on the ticket.
3. The orchestrator (`decide.mjs`) starts no builder and no reviewer on a blocked ticket, also not on its PR. It starts the ticket writer once, with the task `blocked`; one that ends without an answer lets the ticket rest 30 minutes and tries again.
4. The ticket writer checks the proof and answers in `decision` with one of four answers (`agents/roles/ticket-writer.md`, "Blocked tickets"): **correct** the criterion, **split** the work, add a **dependency** (`Depends on: #n`, or `Not before: <date>` when the ticket waits for a date, not for another ticket), or say why it is **possible** after all. It never weakens a requirement of `docs/annotation.md`, a test or a threshold.
5. `finish.mjs` writes the decision on the ticket, removes `agent:blocked` and sets `agent:working`. The ticket continues on its own branch and PR with its earlier work: `prepare.mjs` takes the branch that already exists for the ticket (`branchOf()`), even when the ticket writer changed the title. A ticket that now depends on an open one waits, branch and PR included, until that is closed; one with a `Not before:` line in the future waits the same way until that moment (see [Fields of a ticket](#fields-of-a-ticket)).

No number of attempts is counted or limited anywhere: whether a goal can be reached is decided from what the agent knows, never from how often it was tried. A difficult ticket that is possible is tried as often as needed (`decide.test.mjs`, "a ticket with many unfinished runs still starts").

### Tickets that wait for each other
An agent sees only its own ticket, so it cannot see that two tickets wait for each other; on 2026-12-27 #196 was rejected eleven times for a time that belonged to #280, while #280 could not start because the PR of #196 changed its files. After each decision, and before it is carried out, the orchestrator (`run.mjs`, `handOverStuck`) therefore looks at all waiting together, with the pure functions of `tools/orchestrator/circles.mjs`. When it hands a ticket over, it decides again with that ticket blocked, so no builder starts on it in the same run:

- **The graph** (`waitGraph`): ticket A waits for ticket B when A says `Depends on: #B`, when A shares a file with the PR of B or with B itself (the reasons of `decideWithReasons`), or when the PR of A is rejected and the rejection names the open ticket B as its reason. The reason is what the reviewer wrote about a rejected criterion; a ticket mentioned elsewhere, such as in a confirmed row, does not count. In a review without a table of criteria only "needs", "depends on", "waits for" or "blocked by" directly before the number counts. A rejection counts only while it is the newest review of its reviewer and that reviewer's status on the newest commit is still a failure: a PR with a new commit or a newer approval is moving on, and the ticket that waits for it is not reported.
- **A circle** (`circlesOf`): two or more tickets that wait, through each other, for themselves. It goes to the ticket writer as a blocked ticket (step 2 above): a comment marked `<!-- agent-blocked -->` with every edge of the circle as proof, on the ticket whose PR was rejected for another one (else the oldest), and the label `agent:blocked`.
- **A repetition** (`repetitionsOf`): the newest rejection of a reviewer rejects a criterion that its rejection before, on an earlier commit, rejected for the same reason. It goes to the ticket writer the same way, with both rejections as proof. The reasons are compared by their words (`likeness`): numbers, run ids, commands in backticks and the words of how it was checked do not count, because they change with every run. Two reasons that share at least 35 % of the rest are the same (`SAME_REASON`, measured on the rejections of PR 279). A rejection for a new reason, or of a criterion that was not rejected before, is progress and no repetition. How many rejections there were does not count.
- **Once:** each hand-over carries its key (`<!-- handed-over: … -->`, the edges of the circle or the rejection); a key that is already in a hand-over comment of the bot on one of its tickets is not handed over again. Marks in comments of others do not count: the repository is public and the keys can be guessed. A circle is handed over again only when its tickets or edges changed; another file of the same PR is the same circle. A ticket that is blocked already gets nothing new until the ticket writer has decided.
- **After a decision** (`sinceDecision`): reviews written before the ticket last went to the ticket writer or came back from it do not count any more, because they judged the ticket as it was. The corrected ticket gets its builder, and only new reviews can hand it over again.
- **Only trusted tickets:** an issue of an untrusted author is never part of the graph, and `decide.mjs` starts the ticket writer only on trusted blocked tickets. Otherwise anybody could open two issues that depend on each other and keep the ticket writer busy.

`circles.test.mjs` rebuilds the recorded case from `fixtures/decision-2026-12-27.json` with the two newest reviews of PR 279.

## SonarQube findings
CI analyses the server modules and the client (`frontend`, with the coverage of `npm run coverage`) in SonarQube Cloud and waits for the quality gate. Builders, the debugger and the test writer get the official SonarQube MCP server (`sonarsource/sonarqube-mcp`, pinned by digest in `agents/mcp/build.json`, read-only mode). When the gate fails on a PR, the task `checks-failed` tells the agent to read the findings with file and line through `search_sonar_issues_in_projects` with `pullRequest`, instead of guessing from the log.

Which analysis a PR gets (#638); there is never more than one, because a second one would replace the first:

| Changed files | Job | What is analysed |
| --- | --- | --- |
| Any that start `backend`, `ci.yml` included | `backend` | Server, client and `.github/`, as on `main` |
| `.github/` without such files | `sonar-github` | The root project alone: `pom.xml` and `.github/`, with the same quality gate |
| Neither | none | SonarQube does not read `tools/`, `docs/` or `scripts/` |

A PR without the token (a fork, Dependabot) is analysed only after its merge.

Findings that are already on `main` become tickets every day (`sonar-tickets.yml`, `tools/orchestrator/sonar-tickets.mjs`):

| Rule | Why |
| --- | --- |
| One ticket per rule and side (client or server), at most 15 findings each | One run can finish it; each side has its own builder |
| The most serious first (blocker, high, medium, low, info), P1 for blocker and high, P2 for medium, P3 below | Orders the findings among themselves |
| The orchestrator starts a `sonarqube` ticket only when no other ticket is ready, whatever its priority or milestone | The annotation's own tickets stay first |
| At most three tickets with the label `sonarqube` open at a time | The older findings never crowd out the real work |
| A finding named in any earlier ticket, open or closed, is never written again | No finding twice; the key list sits in a comment at the end of the ticket |

Nothing is ever marked "won't fix" or "false positive" by the agents; the quality gate is not lowered.

## The timetable tool
Builders, the debugger and the code reviewer get the MCP server `timetable`: it plans the sample for a number of seconds, explains the broken rules and shows one group or teacher as text, through the REST API of the server in the workspace. See [timetable-tool.md](timetable-tool.md).

## The database tool
Builders get the MCP server `database`: it lists the tables of the workspace Postgres (Flyway schema of the branch, filled with the sample) and runs queries as a user that may only read, so migrations, JSONB mappings and queries are tried on real data. See [database-tool.md](database-tool.md).

## The workspace
Before the model starts, `agent.yml` builds the branch and starts the server with the sample in the background. Agents read the result with `node tools/workspace/setup.mjs --wait` and check their changes with `node tools/workspace/check.mjs`, which runs only the checks of the changed files: [workspace](workspace.md).

## Proof for every acceptance criterion
A builder may return `done: true` only with a `criteria` list: every `- [ ]` line under the ticket's
"Acceptance criteria" heading, copied word for word, each with its proof. A good proof is something another
agent can repeat: a test (file and name), a command with its output, or a screenshot.

- `finish.mjs` decides with the pure functions in `tools/orchestrator/criteria.mjs`. The criteria are compared by
  text (case, spaces, `*_` and a final full stop do not count). A criterion without a proof, an entry that is not a
  criterion, or criteria that changed on the ticket during the run (snapshot taken by `prepare.mjs`) make the run
  unfinished: no PR is opened, and a comment on the ticket lists what is missing for the next run.
- The PR text shows the table of criteria and proofs between `<!-- criteria -->` markers; a later run replaces it.
- The `code-reviewer` runs or reads each proof itself and returns `confirmed` or `rejected` with what it did.
  Its approval counts only when every criterion is confirmed; the review shows the table of verdicts.
- When the orchestrator merges the PR it ticks the boxes of the acceptance criteria; nothing else in the ticket changes.
- Tickets without acceptance criteria need no proofs.
- A run without a ticket (improver, release manager, docs-keeper, test-writer) has no criteria: it puts its proofs into
  the summary, and whatever it lists in `criteria` is not compared. The quick check, CI and the reviewers judge its PR as
  any other. When its finished work is refused, by the quick check, the run ends red, because no ticket could show the
  comment: the pulse starts the role again and `unstick.yml` opens a ticket.

## What keeps it safe
- `main` accepts only PRs with green `ci-ok` and `gate-guard`. The orchestrator merges a ticket PR only when its reviewers approved the newest commit too.
- The gate guard runs from `main` and rejects PRs that remove tests, lower thresholds or loosen CI. It catches the common ways, not every possible one. Nothing merges against it: when only the guard rejects a PR, the [owner decides](#a-pr-that-only-the-gate-guard-rejects).
- The model has read-only access to the repository. Tested scripts push, open PRs and merge.
- The model's SonarQube token (`SONAR_READ_TOKEN`) belongs to a user that may only browse the project, and the MCP server runs in read-only mode.
- Only text from people with write access, and from the agents, counts as instructions.

## Length of CI
PRs are merged after a common test on the newest `main`, so the slowest check sets how many tickets can be finished in a day.

**Which jobs run.** The `changes` job (`tools/ci/changes.mjs`) decides from the changed files whether `backend`, `backend-services`, `container`, `monitoring`, `e2e` (the browser tests), `frontend` (types, linter and build of the client), `client-tests-1` to `client-tests-3` (its tests), `ui-speed` and `client-pages` (the browser tests without a server, in two halves, the first with the speed check of [Q005](../quality/Q005-ui-speed.md)) and the mutation tests run. `tools/ci/paths.mjs` lists only the paths that cannot affect a job; any other file runs it, a new or unknown one included. `.nvmrc`, the Node version of CI, therefore runs all of them. A moved file counts with both names, the old and the new one. `backend-services`, `frontend` and the three `client-tests` jobs run exactly when `backend` does (`backend` waits for the coverage of the client tests, so a change of server code alone needs it too), `monitoring` exactly when `container` does, and `client-pages` exactly when `ui-speed` does. `e2e` is left out only for documents, workflows other than `ci.yml`, and tools other than `tools/ci/` and `tools/e2e/`. `ui-speed` is left out for these too, `tools/e2e/` included, and for `scripts/`, `monitoring/`, `keycloak/`, `data/`, `deploy/`, the Compose files, the Maven files in the root and the server modules, except the contracts in their `src/main/openapi/`, from which the client is generated. A document that a test reads, such as `docs/architecture/access.md`, counts as code for the jobs that run this test; `tools/ci/ci.test.mjs` finds these files. `tools/monitoring/` and `docs/architecture/08-concepts.md` count for `container` and `monitoring`, because the smoke checks of the monitoring profile read them. `alerts` runs only for `monitoring/prometheus/` and `ci.yml`, and `design` (the scan of the rendered pages, [Q009](../quality/Q009-design-detector.md)) only for `frontend/`, `tools/design/`, `.nvmrc` and `ci.yml`; a change of server code alone is therefore scanned for the first time on `main`. `sonar-github` runs only when a file in `.github/` changed and `backend` is left out (see [SonarQube findings](#sonarqube-findings)). All other jobs always run. On `main` and manual runs every job is chosen except `sonar-github`, whose files `backend` analyses there. Of the chosen jobs, those that have passed with the same files are left out (see "Reused results").

**CodeQL.** In a PR, `codeql.yml` analyses only the languages whose files changed. Its first job, `codeql (languages)` (`tools/ci/codeql-languages.mjs`), chooses them: `java-kotlin` for `*.java`, `*.kt` and `pom.xml`, `javascript-typescript` for JavaScript, TypeScript, Vue and HTML, `actions` for `.github/workflows/` and every `action.yml`. A PR with none of these, such as one of documents, gets no analysis. All three run when the analysis itself changes (`codeql.yml`, `.github/codeql/`, the script), when the changed files are unknown, on `main`, weekly and in manual runs.

**The gate.** `ci-ok` (`tools/ci/gate.mjs`) accepts a skipped job only when `changes` succeeded and said that it was not needed.

**Reused results.** The mutation tests, `container`, `monitoring`, `e2e` and `design` are not repeated for the same files, also on `main` (`tools/ci/reuse.mjs`). `changes` makes one fingerprint for each of them, of every file it reads, of its own text in `ci.yml`, of the job `changes` and of the lines before all jobs. The last step of a job that passed stores a marker with this fingerprint. When a run of this repository, not of a fork, has stored it in the last seven days, the job is left out: its output is `false`, which the gate accepts. The log of `changes` names the fingerprints. Any doubt runs the job. The fingerprint of `design` covers the server modules too, because the scan shows their data; which pull requests need a scan is decided before, by `DESIGN_FILES`. Its comment on the PR names the scanned commit and the run, so after a scan that was left out it is recognised as the result of an older commit with the same files.

A push that changes only a document after a green run therefore leaves these jobs out, and so does `main` after a merge train with the same files. A push to a PR cancels its running CI, and a cancelled job stores no marker: let the run finish before you push a document. The PR is tested together with the newest `main`, so when `main` got files that count in between, the jobs run again. To see beforehand what a push leaves out, merge `main` in a clone and run `node tools/ci/changes.mjs` there, with `EVENT=pull_request`, `BASE=origin/main`, `GITHUB_REPOSITORY` and `GH_TOKEN` set. `backend` always runs on `main`, because its SonarQube analysis has to see every commit.

A manual run of `ci.yml` runs `container`, `monitoring`, `e2e` and `design` whatever the markers say. The nightly calls `ci.yml` as such a run, so a fault from outside (a new hole in a library, a changed image) is found within a day and makes the nightly red. It passes no SonarQube token, so that analysis is left out there. The nightly also runs all mutation tests in one go.

The server installation test (`server-install.yml`, about 20 minutes) works the same way. Its first job, `files`, makes the fingerprint, and `install` is left out when it has passed with it in the last seven days, in a PR, a merge train or on `main`. The images are built from the source code, so the server modules and the client count as well as `deploy/`, `data/`, `keycloak/`, `monitoring/` and `tools/ci/maven-plugins.sh`, which is part of the key of its Maven cache; documents, the thesis, the site, the agents and other tools do not. The log of `files` names the fingerprint. A PR is tested together with the newest `main`, so a merge that changes files that count gives it another one, and the test runs again. A manual run always runs the test, and so does an error in `files`. A push while `install` is running cancels it, so nothing is remembered: let it finish before you push a document. `node tools/ci/reuse.mjs server-install`, with `GITHUB_REPOSITORY` and `GH_TOKEN` set, says whether the checked out commit has passed. Another check is added to `reuse.mjs` with a description: its name, its workflow and the files it never reads.

**The shards.** The mutation tests run in nine parallel `mutation-shard` jobs, each with a list of classes in `ci.yml`: 5 for planning (`planning-rest` and `planning-constraints-rs` with the teacher rules of the exams), 2 for exams, 1 for datasets (with two classes of the exams), and `others` for every other component and the small classes of datasets. The `*-rest` shards and `others` take what the lists leave, so a new class needs no new line. `tools/github/workflows.test.mjs` checks that every class belongs to exactly one shard. The `mutation` job sums the reports and applies the 80 % of `timetable-app/pom.xml` to the sum (`tools/ci/mutation-score.mjs`). Every shard first builds and measures the coverage of all tests. This fixed cost was 2.7 minutes in the median of 112 shards on 28 and 29 December 2026 (1.4 of them for the coverage), so more shards save less and less. PIT starts its test JVMs with three options in `timetable-app/pom.xml` (#1014, numbers in the [history](ci-history.md)): `prod.mode.tests` keeps the class loader of Quarkus out, which otherwise loads the classes again for every test, and two options keep the compiler and the garbage collector of the JVMs small. A test with `@QuarkusTest` therefore needs the tag `component`, which PIT leaves out; `tools/github/workflows.test.mjs` checks both.

**Why nine and not fourteen.** Until #580 there were 14 shards: they paid the fixed cost 14 times, about 39 of their 60 machine minutes, and needed 14 of the 20 machines at once, so the wait for a machine was the longest part of a slow run. Nine shards plant the same faults (1784, and 1794 on a newer `main`, as many as 14 shards on the same code) for 10 to 15 machine minutes less (45 to 49 in the runs of the [history](ci-history.md), against 59.3 in run 52298394456). The slowest shard may take 6.5 minutes (390 s), without the wait for a machine. Single runs vary by a minute or more, so judge by the median of the slowest shards of several runs, and leave out runs in which a shard did not finish or waited more than 60 s for Maven Central. When it is above the limit, divide the seconds of planted faults of each shard by its seconds of coverage (both in its log), which does not depend on the machine, and move classes from the highest shard to the lowest.

**What limits the time.** For a server change these are the slowest mutation shard, then `backend`, and the wait for free runners: such a change starts more jobs than the 20 that the plan of the account runs at once. Therefore:
- `backend-services` verifies the export and authentication modules beside `backend`, which then waits for their build and for the coverage of the three `client-tests` jobs before the SonarQube analysis.
- The client tests run in three jobs beside `frontend`, each with a third of the test files by size (`frontend/vitest.config.ts`), because one job with the tests and the other checks took twice its budget of a minute (#1012, numbers in the [history](ci-history.md)). SonarQube adds up their three coverage reports. `tools/ci/client-tests.test.mjs` fails when a part is missing, runs twice or is not analysed.
- The browser tests without a server run in two jobs, because one job took 2.5 minutes (#1013, numbers in the [history](ci-history.md)). `ui-speed` first measures Q005 with nothing beside it, then runs half of the other tests with one worker per core; `client-pages` runs the other half. Playwright divides them (`--shard`), so a new test needs no new line. `tools/ci/client-pages.test.mjs` checks the two commands.
- `container` does in the background what needs no Maven build (`tools/ci/background.sh`), and checks the stack while the black-box tests still run. Here and in `monitoring`, `compose.ci.yaml` asks for the health of a starting container every second instead of every five and lets Keycloak start with half the processor time.
- `monitoring` checks the Compose profile `monitoring` beside `container`, on a machine of its own with a second Maven build.
- The short jobs wait for `changes`, so that it gets the first free runner.

Median times (and range) of 28 and 29 December 2026, in minutes, without the wait for a runner:

| Job | Before #432 | Since #432 |
| --- | --- | --- |
| `container` | 6.9 (6.4 to 7.3, runs 52340515650, 52338570509, 52338465675) | 3.6 (2.6 to 3.8, PR runs 52407748516, 52410261098, 52414682209) |
| `monitoring` | the last part of `container` | 4.1 (4.0 to 4.3, same PR runs) |
| slowest `mutation-shard` | 5.4 (5.3 to 7.7, 17 PR runs) | unchanged |
| `backend` | 5.0 (4.3 to 9.0, same 17 PR runs) | unchanged |

These numbers are from the time of 14 shards; what nine took is in the [history](ci-history.md). The mutation shards keep a server change above 5 minutes: `changes` 0.2, the slowest shard 5.4, `mutation` 0.2 and `ci-ok` 0.1 make a median of about 6.1. Every shard needs 2 to 3 minutes before its first planted fault (setup, build, coverage of all tests), and the slow ones then test their faults for 1.4 to 2.4 more. `backend` comes second, with about 5.3 in all: its SonarQube analysis needs the finished tests, so the two cannot overlap. When the mutation tests are left out (see "Reused results"), as in the three runs on `main` above, `backend` is the longest.

The [times of the pipelines](../pipelines.md) show the current times of each job, measured daily (see [below](#times-of-the-pipelines)). How the jobs got their present form, with the measurements of single runs, is in the [history of the CI measurements](ci-history.md).

## Running out of tokens
Commits are pushed every two minutes (`checkpoint.sh`), and progress notes are kept in one comment on the ticket. The subscription plan is used first. The backup API key is used only when the plan is at its limit or cannot log in.

A run that stops halfway does not lose its work: the last step commits what is left (`wip: save unfinished work`) and pushes it, after a push of `checkpoint.sh` that is still on its way (`push.sh`); then `finish.mjs` saves the progress notes on the ticket and sets `agent:waiting`, and after 30 minutes the orchestrator starts the same role again with the task `resume`, which continues from the notes and the commits.

### One try for all
The limit is the same for all agents, so it has one common state: `limit.json` on the data branch `agent-runs` (`limit.mjs`). On 2026-12-27 the same four runs had been started again about every 46 minutes for twelve hours (#323).

| Moment | What happens |
| --- | --- |
| A run meets the limit | `finish.mjs` writes since when there is no capacity and the next try: in 30 minutes, or a minute after the reset when the log names an earlier one. A later reset is only shown, because the limit may be lifted sooner |
| Until the next try | The orchestrator starts no agent. Merging, checks and other regular work go on; the daily and weekly roles and the texts of the epics wait too |
| The next try is due | The orchestrator starts one run, the most urgent, and notes it in the state (`trying`). The others wait for it |
| The try gets an answer | `finish.mjs` ends the state. All waiting work starts at the next wake-up, up to `AGENTS_PARALLEL`, also tickets whose own 30 minutes are not over |
| The try is still at work after 15 minutes | The plan serves it, since a run that meets the limit says so within three minutes. The others start without waiting for its end |
| Nobody made the try for 30 minutes, or it crashed | The state is out of date and holds nothing back |

Only the last `result` message of a failed model step counts as the limit (`limitOf`), and only with the words of a plan limit. A crash, a login problem or an overloaded service leaves the state as it is; such a ticket pauses by itself. Runs that are not started by the orchestrator or the pulse (by hand, the repair button, `dependency-analysis.yml`, `agent-eval.yml`) are not held back.

The notice "The agents wait for the plan" says since when the limit holds and when the next try is, on the [status page](#why-each-open-ticket-waits) and in the summary of each run of the orchestrator.

### Rehearsing it
Start the **Agent** workflow by hand with `rehearse-limit` ticked (role, issue and reason `start` as usual). `rehearse-limit.sh` watches the branch; once the first commit of the run is on GitHub, it stops the model, so the run ends as if the plan had reached its limit. The rehearsal never uses the backup key, its run name ends in `· rehearsal`, and the model step times out after 15 minutes if nothing was pushed by then. The orchestrator never sets the switch (`dispatchInputs`, tested in `run-result.test.mjs`).

The rehearsal also writes the common state, so all agents wait as they would for a real limit: about 30 minutes until the next try, which then succeeds. `limit.test.mjs` plays the same with four waiting tickets over twelve hours, without GitHub.

Afterwards check: the branch holds the run's commits, the ticket has the progress comment and `agent:waiting`, and the status page shows the notice. About 30 minutes later the orchestrator starts one `resume` run (of this or of a more urgent ticket); its first commit follows the rehearsal's commits instead of replacing them. Link both runs in the PR.

## Measuring the runs
At the end of every run `finish.mjs` writes one record to the data branch `agent-runs` (`runs/<date>/<run id>-<attempt>.json`, never merged into `main`). It holds role, ticket, PR, reason, which key served the run, start and end, duration, turns, tokens, cost, model and the result:

| Result | Meaning |
| --- | --- |
| `done` | The model answered and, for a build, said `done: true` |
| `approved`, `changes-requested` | A reviewer's verdict |
| `unfinished` | `done: false` with pushed commits |
| `no-change` | `done: false` and nothing pushed |
| `out-of-tokens` | No answer, and the log ends in a limit or login problem |
| `crashed` | No answer for another reason (error, timeout) |
| `rehearsal` | A rehearsal of the limit; left out of the summary |

Turns, tokens and model time come from the last `result` message of each model step's `execution_file`; plan and backup key are added up. A missing or broken log leaves them `null`. The duration is the time from checking out the branch to the end of the run.

### Timeline of a run
`tools/orchestrator/timeline.mjs` turns the same logs into a timeline, and `finish.mjs` writes it into the summary of the job, for every run that reaches the step Finish (finished, unfinished, out of tokens, crashed or timed out). It shows why the run stopped (its result and the kind of the last `result` message, such as `success` or `error_max_turns`), the time per phase, the phases in order with their steps and failed steps, the commands that failed and the files read and changed most often.

| Phase | What counts |
| --- | --- |
| preparation | From checking out the branch to the step `Model starts` (tools, workspace in the background) |
| reading | Reading files, searching, every command that neither checks nor changes |
| changing | Editing and writing files; commands such as `git commit`, `mv`, `rm`, `sed -i` |
| checking | Tests, builds and the quick check (`check.mjs`, `mvn`, `node --test`, `npm test`, ...); the timetable, browser and SonarQube tools |
| handing in | The final answer, and the time from the end of the model to the end of the run (push, PR, record) |

A step takes the time from the end of the step before it to its own result. The logs have no time stamps today, so the model time is shared evenly over the steps and the summary says so; time stamps in a later log are used as they are.

Only fields from an allowed list are read: the type of each message, the kind of each step, the path of a file read or changed, the shape of a command from an allowed list (the program, if it is a known one or a script of the repository, and only for programs such as `git`, `npm`, `node` or `mvn` the plain lower-case subcommands and the script that follow it; everything from the first flag, value, URL or number on becomes `…`, so `curl -u admin:pw …` shows as `curl …`), whether a step failed, and the totals and kind of the last `result` message. Contents of messages, results of commands and the name of the model are never shown; names of tools and models are removed from the text. A missing or broken log, or a summary that cannot be written, gives a warning and never fails the run.

The record keeps the numbers: `phasesMs` (milliseconds per phase), `failedCommands`, `repeatedCommands` (runs of a command identical to an earlier one) and `timelineEstimated`.

`node tools/orchestrator/run-stats.mjs [days] [--json]` prints per role, for the last 7 days by default: runs, median duration, the share of first attempts (any reason except `resume`, `checks-failed`, `changes-requested`, `merge-conflict`) that finished, rework after review (runs for `changes-requested`), tokens, the results, the phase that takes most time with its share, failed and repeated commands. It needs `GITHUB_REPOSITORY` (or an `origin` remote) and, for a private repository, `GH_TOKEN`. The improver starts every run with it.

## Roles
Every role in `agents/roles/` has the same sections, in this order: **Goal**, **Read first**, **How you work**, **Finished when**, **Never** and **Result**. The reviewers (`code-reviewer`, `security-reviewer`, `ui-tester`, `thesis-reviewer`, `designer`) also have **Approve when** (the limit for approval), **A real problem** and **A false alarm** (one example each), and say that a problem is reported only after it was confirmed by running or tracing the code. The UI tester judges seven points per screen: main path, keyboard, loading, empty and error states, phone width (390 px) and console.

A role holds only what is particular to it. What every run needs (commits, progress notes, the time limit, the proof per criterion, the setup and the quick check) is in the prompt (`buildPrompt` in `tools/orchestrator/run-result.mjs`); rules for the whole repository are in `AGENTS.md`; knowledge for one kind of work is in a playbook.

The front matter names the role's `tools` and its MCP servers (`mcp`). The step `mcp` in `.github/workflows/agent.yml` picks the server file per role:

| File | Servers | Roles |
| --- | --- | --- |
| `build.json` | context7, likec4, sonarqube, timetable, database | backend-developer, frontend-developer, solver-engineer, debugger, test-writer, improver |
| `docs.json` | context7, likec4 | architect, docs-keeper, thesis-writer |
| `review.json` | timetable | code-reviewer |
| `ui.json` | playwright | ui-tester, designer |
| `none.json` | none | security-reviewer, thesis-reviewer, ticket-writer, idea-judge, innovator, release-manager |

`tools/docs/roles.test.mjs` (CI job `tools`) fails when a role misses a section, a reviewer misses its parts, a tool is not allowed in the workflow that runs the role, the `mcp` line differs from the servers the workflow gives, the table above differs from `agents/mcp/` or from the roles in `agent.yml`, or a role repeats a sentence of eight words or more from `AGENTS.md`, a playbook or the prompt. `node tools/workspace/check.mjs` runs it when a role, an MCP file, `agent.yml`, `AGENTS.md`, a playbook or the prompt changes.

## Design
The role `designer` watches over the guide `docs/design.md` (rules D1-D10) in two moments:

- **Before:** the ticket writer labels a ticket for a new page `design:mockup`. Such a ticket first goes to the designer (reason `mockup`, mode `mockup`), who opens the nearest existing page, and returns a mockup at 1440 and 390 px as text wireframes with a short description. `finish.mjs` posts it on the ticket (marked `<!-- design-mockup -->`), removes `design:mockup` and makes the ticket `agent:ready` again; then its builder starts and reads the mockup with the other comments. A ticket without the label starts with its builder at once. Section 3.7 of the thesis may use the mockups.
- **After:** `requiredReviews` asks for a design review when a PR changes something that can be seen: a `.tsx` or `.css` file under `frontend/src` (not a test, not the generated `api/`), `theme.ts`, `index.html` or `frontend/public/`. Plain logic (`*.ts`) and tests get none. The designer opens every changed page at both widths and saves screenshots to `.agent/screenshots`, which the workflow uploads as the artifact `screenshots`.

Only a broken rule rejects (`tools/orchestrator/design.mjs`): a finding counts when it names a rule of `docs/design.md`, the page, the width (1440 or 390 px) and a screenshot; everything else, taste included, becomes a remark in the review and blocks nothing, whatever `approve` the model returned. A later review of the same PR gets the commit of the previous one (`since`): it checks the points named before (`earlier`), and a new finding counts only in a file changed since that commit, so untouched parts get no new demands.

The border to the UI tester: the UI tester judges whether a page works, the designer whether it keeps the guide. The order of the review and the final pass over spacing, states and texts follow the review and polish ideas of [Impeccable](https://github.com/pbakaus/impeccable) (Apache 2.0), retold for a tool of daily work; the skill itself is not installed.

## Playbooks
The roles in `agents/roles/` stay short, because they are read in every run. The exact knowledge for one kind of work is in a playbook in `agents/playbooks/`, which an agent opens only when its ticket is of that kind ([ADR 0014](../decisions/0014-playbooks-on-demand.md)). `AGENTS.md` lists them with one line each.

| Playbook | Open it for |
| --- | --- |
| `planning-rule.md` | A timetable or exam constraint, its level or weight |
| `database-change.md` | A migration and its mapping |
| `rest-endpoint.md` | An operation of the contract, its resource and component test |
| `client-page.md` | A page or component of the web client |
| `exporter.md` | An output format of a solved timetable |
| `thesis-after-a-change.md` | A PR that changes code and also the thesis |
| `failed-ci.md` | Red checks on a PR |

Each has the sections Steps, Commands, Example (a real change in this repository), Known mistakes and Check, in that order, and fewer than 150 lines. `tools/docs/playbooks.test.mjs` (CI job `tools`) fails when a playbook names a file or folder that does not exist, is too long, misses a section, or is not listed in `AGENTS.md` exactly once. It also fails when a `curl` in a playbook calls an operation with the rule `staff` or `published` in the [access table](../architecture/access.md) without `-H "Authorization: Bearer $(cat .run/staff-token)"`; and when a `mvnw` command has `-Pfast` and names a component test (`@Tag("component")`), because that profile skips it and the build stays green. A command that continues with `\` counts as one. A path counts when it is in backticks and has a slash, or is the target of a relative link; write paths from the repository root. A path that git ignores, such as the generated `frontend/src/api/schema.d.ts`, counts as existing, so the test gives the same result in a fresh CI checkout. `node tools/workspace/check.mjs` runs that test when a playbook or `AGENTS.md` changes.

A playbook holds only what is particular to this repository: where a thing is registered, which files belong together, which mistake was made here before. General advice about Java, React or testing stays out.

## Tests for the agents
Fixed example tasks from real tickets, judged by tests and scripts, can show whether a role got better or worse. They use the plan, so they are off until the owner sets `AGENT_EVAL_ENABLED`: [evaluation](evaluation.md).

## Switches

| Repository variable | Effect |
| --- | --- |
| `AGENT_EVAL_ENABLED` | Only `true` allows the tests of the agents, which use the plan. Missing: no test runs, also not by hand. Only the owner sets it |
| `AGENTS_ENABLED` | `true` runs the agents; anything else stops them after the current run |
| `AGENTS_PARALLEL` | How many agents work at the same time; 3 when not set |
| `AGENT_MODEL` | Model of all agents. Leave it unset: the default is a name that always stands for the newest version, and each run installs the newest program that knows it (`.github/actions/agent`) |

Setup steps: [setup](setup.md).

## The status page
The [status page](../status.md) of the site shows the finished, current and next tickets, the progress of each milestone, what waits for the owner (`needs-owner`), and for the last six weeks the merged PRs, the median time from the first agent run on a ticket to the merge of its PR, and the repeated attempts (runs with a reason from `FOLLOW_UPS` in `run-record.mjs`, read from the data branch). `tools/docs/status.mjs` writes it while the site is built (`npm run generate` in `site`) from the GitHub API and the run records; the file is not committed. The pulse starts `pages.yml` once a day, so the page is fresh without a commit to `main`. Without a token, as in CI, or when GitHub does not answer, the page says that the numbers are missing and the site is built all the same.

### Why each open ticket waits
The orchestrator notes, while it decides, why each open ticket that is not an epic is or is not being worked on (`decideWithReasons` in `decide.mjs`; `decideAll` returns the same actions as before): running, next, a PR that waits for its checks or its merge, waits for ticket X (`Depends on:`), waits until a date (`Not before:`), same file as PR Y or ticket X (with the file), no free place (and which limit holds), no capacity in the plan (with the next try), a rest after a stop until about a time, a paused PR or a crash pause until about a time, needs the owner (with the PR when only `gate-guard` rejects it), no epic, blocked, not ready, or an idea waiting for its turn. A ticket appears once; its first reason counts, and the others that hold as well follow as "also". `waiting.mjs` words them and remembers since when the first reason holds. Each run of the orchestrator writes the table to its summary and to `waiting.json` on the data branch `agent-runs`, when it changed or every 10 minutes. The status page shows that table: the browser loads the newest `waiting.json` (`site/.vitepress/theme/WaitingTickets.vue`), so the page is as fresh as the last decision, at most about 15 minutes while the pulse runs; when the decision is older than 30 minutes the page says so, as the pulse or the orchestrator has stopped. Without JavaScript the table of the last build of the site stays. `fixtures/decision-2026-12-27.json` rebuilds 2026-12-27, when #280 waited for a file of the PR of #196 (`waiting.test.mjs`).

## The work of the agents
The page [work of the agents](work.md) shows the last 30 days of the [run records](#measuring-the-runs), calculated with `summarise()` of `run-record.mjs`, so its table per role equals `node tools/orchestrator/run-stats.mjs 30 --json`. Four charts, each with a table: runs per day (with their results, time, tokens, the runs stopped by the plan limit), tokens per day with the share of each role, the most agents at work at the same time per day against the ten allowed, and the time from the first run of a ticket to the merge of its PR, with its reviews, the reviews that asked for changes and the reasons of repeated runs. Dashed lines mark the days on which `main` changed the roles (`agents/roles/`, `agents/playbooks/`) or the tools (`agents/mcp/`) of the agents. The size of the plan's limit is not published, so its share is shown as the share of the tokens and as the runs that stopped at the limit.

`tools/docs/agent-work.mjs` writes it while the site is built (`npm run generate` in `site`), so it is rebuilt with the daily build that the pulse starts; the file is not committed. The charts are SVG in the page, coloured with the variables of the theme, so they follow the light and the dark theme; each has a title and a description for screen readers. Without the run records the page says that the numbers are missing, and without a token or an answer from GitHub only the merges or the marks are left out; the site is built all the same. Amounts of money and names of models are never shown, although the records hold them.

## Times of the pipelines
Merging waits for CI, so its times are measured every day instead of by hand. `ci-times.yml`, started daily by the pulse, runs `tools/orchestrator/ci-times.mjs`: it reads the runs of `ci.yml` of the day before and the jobs of all their attempts from the API of GitHub and keeps one small file per day on the data branch (`ci/<day>.json`): per job the run times and, apart from them, the waiting times for a free machine (from the moment its `needs` were done until a machine took it), the results, how often it was left out on purpose, repeated attempts, the time from the first job of an attempt to the end of `ci-ok`, and the size of the caches. Jobs left out by the `changes` job (`skipped`) and cancelled jobs have no time, so they do not lower the medians; runs cancelled by a newer push are counted from the list without reading their jobs. Collecting stays below 200 requests a day: one per 100 runs, one for the caches, one per run read, and above that an even sample of the runs (a day with 275 runs took 188).

The page [times of the pipelines](../pipelines.md), next to the status page, shows the last 30 days: per job the median and 95th percentile of run and waiting time against its budget, the time until `ci-ok` and a chart per day for each. `tools/docs/pipelines.mjs` writes it while the site is built; the file is not committed, and without the day files it says that the numbers are missing.

Each job has a budget in minutes in `tools/orchestrator/ci-budgets.json`, each mutation shard one of its own (`mutation-shard (<shard>)`) and `ci-ok` one for the whole run. A new job or shard needs a budget a little above its median, and the line of a removed one goes: `ci-times.test.mjs` compares the file with `ci.yml` and names the key that is missing or not needed. When the median of the last seven days (at least five with numbers) is above it, the script opens one ticket with the label `slow-job`; no second one while that one is open or was closed less than a week ago. The improver reads `node tools/orchestrator/ci-times.mjs --summary 7` (`--json` for all fields).

### From a failed check to its repair
`node tools/orchestrator/first-failure.mjs --from 2026-12-26T12:00Z --to 2026-12-28T21:00Z` (`--json` for all fields; needs `GH_TOKEN` and `GITHUB_REPOSITORY`) prints for every CI run of a PR with a failed job the minutes from the end of the first one to the next successful start of the orchestrator, their median and 90th percentile. It only reads, with about 400 requests for these two and a half days.

- Only jobs that the orchestrator judges (`CI_JOBS`) count: a failed mutation shard counts when the job `mutation` reports it.
- Runs that a newer commit cancelled after a failure count too.
- Every failure is measured twice, with all starts and without those of the workflow `first-failure.yml`. That one kept a machine busy to ask GitHub for failed jobs again and again, and was removed by #624. A manual start names no cause, so every one that comes neither from a person nor from a pulse counts as its start.

| 26 December 12:00 to 28 December 21:00 UTC, 106 failures | Median | 90th percentile |
| --- | ---: | ---: |
| all starts | 0.7 min | 3.4 min |
| without `first-failure.yml` | 0.9 min | 3.4 min |

One failure had no later start in both rows and is not in the numbers: at 17:22 on 28 December the requests to GitHub were used up and everything stood still until 22:18. The longest wait was 9.2 minutes. Starts after CodeQL, added by #624, would have come first for 4 of the 106. When the starts by labels are left out as well, because the waiting job may have caused some of them, the estimate is 1.1 and 3.7 minutes.

### What fills the machines and what holds the tickets
`ci-times.mjs` sees only `ci.yml`. For any stretch of time and all workflows, `node tools/orchestrator/machines.mjs --from 2026-12-28T09:30Z --to 2026-12-28T11:15Z` (`--json` for all fields; needs `GH_TOKEN` and `GITHUB_REPOSITORY`) prints jobs, machine minutes and their share per workflow and job, busy machines and waiting jobs (average over time and maximum), machine minutes per merged PR, and the tickets that waited for a file, per PR, from the last `waiting.json` before the end. It only reads.

- A job counts with its part inside the stretch. Skipped jobs and jobs cancelled in the queue have no machine minutes; a cancelled job counts what it ran. A matrix is one line. When only some jobs of a run are repeated, GitHub lists the others again under the new attempt; such a copy counts once.
- It reads the runs created from three hours before the stretch on. A run that is older, or repeated later than that, is missing.
- With more than 600 runs to read it reads an even sample over workflows and results, says so and multiplies the numbers. The maxima are then estimates and can lie above the number of machines there are.
- It prints how many requests it used; the stretch below took 623 and half a minute.

**Before the changes of #611** (2026-12-28, 09:30-11:15 UTC; 600 of 723 runs read, multiplied by 1.21): 918 jobs with 1825 machine minutes, 17.4 busy machines on average (24 at most, estimated), 24.5 waiting jobs on average (113 at most, estimated), 122 machine minutes for each of the 15 merged PRs. Read once in full, the same stretch gave 912 jobs, 1852 minutes, 17.6 busy machines (20 at most), 24.0 waiting jobs (108 at most) and 123 minutes per merged PR; no share differed from the sample by more than 1 percentage point.

The share of each workflow and job is in the [comparison below](#before-and-after-the-changes-of-611).

At the end of the stretch 16 tickets waited for a file: 4 for PR #491, 3 for PR #485, 1 each for PR #484 and PR #473, and 7 for tickets without a PR yet.

Compared with the numbers put together by hand in #611, no share differs by more than 3 percentage points:

| Share of machine minutes | #611 | Command |
| --- | ---: | ---: |
| mutation tests | 21 % | 22.3 % |
| agents | 15 % | 14.4 % |
| `container` | 10 % | 9.9 % |
| CodeQL | 9 % | 9.2 % |
| `server-install.yml` | 7 % | 7.3 % |
| browser tests (`e2e`) | 7 % | 7.3 % |
| `backend` | 7 % | 6.5 % |
| `first-failure.yml` | 4 % | 4.4 % |

Two other numbers differ. #611 names up to 82 waiting jobs: the command looks at every moment, so it also sees short peaks; looks every five minutes find at most 73 in the same jobs. How #611 counted is not recorded. Its 50 tickets that wait for a file, 20 of them for PR #491, are from 15:00 UTC and not from the end of the stretch; with `--to 2026-12-28T15:00Z` the command gives the same 50 and 20.

### Before and after the changes of #611
Fewer jobs wait and fewer tickets wait for a file, but a merged PR did not get cheaper. Part of the shorter queue has another cause: more machines ran at the same time.

**The stretch after** is 2026-12-29, 08:45 to 10:30 UTC: every change had landed (#625, the last one, at 07:29 UTC), it is almost the same time of day as the stretch before, and it had a similar number of CI runs (34 jobs `changes`, 40 before). It is one of only three stretches with at least 3 agents at work, of all that begin at a quarter of an hour from 05:45 UTC on that day to 10:15 UTC on the next (command E). The other two, at 05:45 and 06:00, lie before #625. A day after the last change there was too little work: 0.6 agents at most.

| Number | Before | After | Command |
| --- | ---: | ---: | --- |
| Machine minutes per merged PR | 122 (15 merged) | **158** (9 merged) | A |
| Machine minutes in all | 1825 | 1423 | A |
| Share per workflow and job | tables below | tables below | A |
| Busy machines | 17.4 on average, 24 at most (estimated) | 13.6 on average, **40** at most | A |
| Waiting jobs | 24.5 on average, 113 at most (estimated) | 2.1 on average, 27 at most | A |
| Agents at work | 2.5 on average | 3.1 on average | A: minutes of `agent.yml`, job `run` (263 and 322), divided by the 105 minutes of the stretch |
| Tickets waiting for a file, end of the stretch | 16 of 53 open tickets | 7 of 30 | A; D for the open tickets |
| Tickets waiting for a file, about 14:57 UTC | 50 of 126 open tickets | 0 of 21 | D |
| Minutes from approval to merge, until the start of the stretch | 11 | **17** | B |
| Minutes from approval to merge, until its end | 26 | 9.5 | B |
| Conflicting pairs, of those with a common file | 125 of 316 (40 %), 175 PRs | 13 of 52 (25 %), 85 PRs | C |

Bold numbers got worse.

**What each change did** (jobs and minutes from A, before and after):

| Ticket | Effect |
| --- | --- |
| #617 command for machines and tickets | No visible effect, and none expected: it only measures. |
| #618 PRs that hold the most tickets first | Probably helped: open PRs held 9 of the 16 waiting tickets before and 1 of 7 after; the others wait for tickets without a PR. Fewer open tickets explain a part of it. |
| #620 two test files no longer make tickets wait | No visible effect: `ci.test.mjs` and `workflows.test.mjs` had 11 and 7 pairs before and fewer than 4 after, too few to be printed by C. |
| #621 one file per lesson | `docs/lessons.md` had 182 of the 316 pairs and 51 conflicts before; it is gone from the list of C. The clearest gain of all. |
| #622 CodeQL only for changed languages | 113 jobs with 167 minutes became 94 with 84. |
| #623 no repeated server installation test | 11 jobs with 133 minutes became 1 with 14. |
| #624 repair without a waiting machine | The 80 minutes of `first-failure.yml` are gone. From a failed check to the next start of the orchestrator: median 0.5 minutes over 28 failures (F), 0.7 before. |
| #578 browser tests only when needed | Together with #625: `e2e` ran 14 times instead of 41, 54 minutes instead of 133. |
| #580 nine mutation shards instead of fourteen | Little: about 52 minutes for each mutation run (105 for 18 shards) instead of about 56 (408 for 102). Most of the drop from 408 to 105 minutes comes from fewer mutation runs, 2 instead of about 7, and not from this ticket. |
| #625 no repeated container, monitoring and browser tests | `container` ran 14 times although `backend` ran 27 times; before, both ran 25 times. With the checks that #432 moved to `monitoring`, 181 minutes became 106. |

**What got worse, and the probable cause**

- **Machine minutes per merged PR, 122 to 158.** 9 merges instead of 15 share almost as many CI runs. The number depends on a few merges: 09:30 to 11:15 UTC on the same day gives 115 with 12 merged (A), but only 2.7 agents at work. The savings above are also partly used up by the jobs below.
- **`design`, 23 to 127 minutes.** Since #806 it is a job of `ci.yml` that blocks a merge. It builds the modules and starts the whole stack for itself, and is not among the reused results. Idea: reuse its result as for `e2e`.
- **`backend` 118 to 152 and `backend-services` 53 to 81 minutes**, for almost the same number of jobs: more tests. Idea: divide the tests of `backend` or find the slowest ones.
- **`ui-speed` 34 to 79, `frontend` 30 to 63 minutes.** `ui-speed` runs every browser test without a server, and #652 and later tickets added some; `frontend` has more tests. Both also run for changes that never touch the client. Idea: leave them out then.
- **`tools` 22 to 37 and `docs` 26 to 32 minutes:** more tests of the scripts, and more pages. Idea: look at the slowest test files of `tools` first.
- **`orchestrator.yml`, 49 to 73 minutes, 60 to 107 jobs.** Since #624 it also starts after CodeQL, and with free machines fewer starts are replaced by a newer one while they wait. Idea: count how many of the starts after CodeQL change nothing.
- **`agent.yml`, 263 to 322 minutes.** More agents were at work, which was the aim.
- **`load.yml` (8 minutes), `sonar-github` (1) and `monitoring` (56)** are new; the last took over a part of `container`. `ticket-upkeep.yml` went from 2 to 4 minutes, with 4 runs instead of 1, and `unstick.yml` ran 3 times instead of 2, about a minute in all. The shares of all other jobs grew only because the total is smaller.
- **Busy machines at most, 24 to 40.** More than the 20 machines of before were there. That was so before most of the changes: A with `--from 2026-12-28T22:30Z --to 2026-12-29T00:00Z` gives 33.9 busy machines on average, and still 37.1 waiting jobs. So more machines alone did not empty the queue, but how much of it the changes did cannot be told apart. Why GitHub gave more is not known here.
- **Approval to merge until the start of the stretch, 11 to 17 minutes.** 13 of these 20 PRs waited 14 minutes or longer, all merged before 08:00 UTC. They were probably waiting for the common test of the merge train, which still repeated `container` and the browser tests until #625. The 12 agent PRs merged from 08:45 to 11:15 UTC waited 10 minutes at most (B with `--until 2026-12-29T11:15Z`).

**Share of the machine minutes per job**

| Workflow | Job | Jobs before | Minutes before | Share before | Jobs after | Minutes after | Share after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ci.yml | mutation-shard | 102 | 408 | 22.3 % | 18 | 105 | 7.4 % |
| agent.yml | run | 84 | 263 | 14.4 % | 59 | 322 | 22.6 % |
| ci.yml | container | 25 | 181 | 9.9 % | 14 | 50 | 3.5 % |
| codeql.yml | codeql | 113 | 167 | 9.2 % | 94 | 84 | 5.9 % |
| ci.yml | backend | 25 | 118 | 6.5 % | 27 | 152 | 10.7 % |
| ci.yml | e2e | 41 | 133 | 7.3 % | 14 | 54 | 3.8 % |
| server-install.yml | install | 11 | 133 | 7.3 % | 1 | 14 | 1.0 % |
| ci.yml | design | 0 | 0 | 0.0 % | 25 | 118 | 8.3 % |
| ci.yml | backend-services | 24 | 53 | 2.9 % | 26 | 81 | 5.7 % |
| first-failure.yml | watch | 19 | 80 | 4.4 % | 0 | 0 | 0.0 % |
| ci.yml | ui-speed | 34 | 34 | 1.9 % | 35 | 79 | 5.5 % |
| orchestrator.yml | decide | 60 | 49 | 2.7 % | 107 | 73 | 5.1 % |
| ci.yml | frontend | 34 | 30 | 1.6 % | 36 | 63 | 4.4 % |
| ci.yml | monitoring | 0 | 0 | 0.0 % | 14 | 56 | 4.0 % |
| ci.yml | tools | 33 | 22 | 1.2 % | 35 | 37 | 2.6 % |
| ci.yml | docs | 31 | 26 | 1.4 % | 35 | 32 | 2.2 % |
| design.yml | design | 7 | 23 | 1.3 % | 2 | 9 | 0.7 % |
| ci.yml | security | 31 | 19 | 1.1 % | 35 | 17 | 1.2 % |
| ci.yml | thesis | 33 | 19 | 1.0 % | 34 | 18 | 1.3 % |
| pages.yml | publish | 8 | 15 | 0.8 % | 7 | 12 | 0.9 % |
| benchmark.yml | benchmark | 4 | 10 | 0.6 % | 2 | 4 | 0.3 % |
| dependabot-updates | Dependabot | 5 | 10 | 0.5 % | 0 | 0 | 0.0 % |
| load.yml | load | 0 | 0 | 0.0 % | 2 | 8 | 0.5 % |
| ci.yml | ci-ok | 40 | 7 | 0.4 % | 34 | 7 | 0.5 % |
| unreliable-tests.yml | compare | 36 | 6 | 0.3 % | 33 | 6 | 0.4 % |
| ci.yml | changes | 40 | 6 | 0.3 % | 34 | 5 | 0.4 % |
| ticket-upkeep.yml | upkeep | 1 | 2 | 0.1 % | 4 | 4 | 0.3 % |
| gate-guard.yml | judge | 30 | 3 | 0.2 % | 26 | 3 | 0.2 % |
| ci.yml | alerts | 13 | 3 | 0.2 % | 16 | 3 | 0.2 % |
| caches.yml | clean | 12 | 2 | 0.1 % | 9 | 2 | 0.1 % |
| pulse.yml | beat | 6 | 2 | 0.1 % | 6 | 2 | 0.1 % |
| ci.yml | mutation | 7 | 1 | 0.1 % | 2 | 0 | 0.0 % |
| scorecard.yml | analyse | 1 | 1 | 0.0 % | 0 | 0 | 0.0 % |
| unstick.yml | look | 2 | 1 | 0.0 % | 3 | 1 | 0.1 % |
| ci.yml | sonar-github | 0 | 0 | 0.0 % | 1 | 1 | 0.1 % |
| scheduled-agents.yml | start | 4 | 0 | 0.0 % | 2 | 0 | 0.0 % |

**Share of the machine minutes per workflow**

| Workflow | Jobs before | Minutes before | Share before | Jobs after | Minutes after | Share after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ci.yml | 513 | 1060 | 58.1 % | 435 | 879 | 61.8 % |
| agent.yml | 84 | 263 | 14.4 % | 59 | 322 | 22.6 % |
| codeql.yml | 113 | 167 | 9.2 % | 94 | 84 | 5.9 % |
| server-install.yml | 11 | 133 | 7.3 % | 1 | 14 | 1.0 % |
| first-failure.yml | 19 | 80 | 4.4 % | 0 | 0 | 0.0 % |
| orchestrator.yml | 60 | 49 | 2.7 % | 107 | 73 | 5.1 % |
| design.yml | 7 | 23 | 1.3 % | 2 | 9 | 0.7 % |
| pages.yml | 8 | 15 | 0.8 % | 7 | 12 | 0.9 % |
| benchmark.yml | 4 | 10 | 0.6 % | 2 | 4 | 0.3 % |
| dependabot-updates | 5 | 10 | 0.5 % | 0 | 0 | 0.0 % |
| load.yml | 0 | 0 | 0.0 % | 2 | 8 | 0.5 % |
| unreliable-tests.yml | 36 | 6 | 0.3 % | 33 | 6 | 0.4 % |
| ticket-upkeep.yml | 1 | 2 | 0.1 % | 4 | 4 | 0.3 % |
| gate-guard.yml | 30 | 3 | 0.2 % | 26 | 3 | 0.2 % |
| caches.yml | 12 | 2 | 0.1 % | 9 | 2 | 0.1 % |
| pulse.yml | 6 | 2 | 0.1 % | 6 | 2 | 0.1 % |
| scorecard.yml | 1 | 1 | 0.0 % | 0 | 0 | 0.0 % |
| unstick.yml | 2 | 1 | 0.0 % | 3 | 1 | 0.1 % |
| scheduled-agents.yml | 4 | 0 | 0.0 % | 2 | 0 | 0.0 % |

**The commands**

- **A:** `node tools/orchestrator/machines.mjs --from 2026-12-28T09:30Z --to 2026-12-28T11:15Z`; after: `--from 2026-12-29T08:45Z --to 2026-12-29T10:30Z`
- **B:** `node tools/orchestrator/merge-times.mjs 20 --until 2026-12-28T09:30Z`, the median of the newest 20 PRs merged before that moment. It depends much on the moment, so the table has the start and the end of each stretch: `2026-12-28T09:30Z` and `2026-12-28T11:15Z` (19 PRs) before, `2026-12-29T08:45Z` and `2026-12-29T10:30Z` after.
- **C:** `conflicts.mjs` always takes the newest PRs, so its numbers move with every merge. This call of its `measure` stops at a date and gives the same pairs again (GitHub names at most 100 files per PR here). After: `merged:2026-12-29T05:32:00Z..2026-12-30T12:00:00Z` instead of `merged:<2026-12-28T15:15:00Z`, all PRs merged since #621:

```bash
gh pr list --repo "$GITHUB_REPOSITORY" --state merged --search 'merged:<2026-12-28T15:15:00Z' --limit 1000 --json number,createdAt,mergedAt,headRefName,headRefOid,files |
  node --input-type=module -e '
    import { text } from "node:stream/consumers";
    import { measure } from "./tools/orchestrator/conflicts.mjs";
    const prs = JSON.parse(await text(process.stdin)).filter((p) => p.headRefName.startsWith("feature/"))
      .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt)).slice(0, 175);
    console.log(await measure(prs.map((p) => ({ ...p, head: p.headRefOid, files: p.files.map((f) => f.path) }))));'
```

- **D:** tickets that waited for a file, of all open tickets with a reason in `waiting.json`:

```bash
node --input-type=module -e '
  import { readWaiting } from "./tools/orchestrator/machines.mjs";
  import { api } from "./tools/orchestrator/gh.mjs";
  for (const t of ["2026-12-28T11:15Z", "2026-12-28T15:00Z", "2026-12-29T10:30Z", "2026-12-29T15:00Z"]) {
    const { record } = await readWaiting(api, Date.parse(t));
    console.log(record.at, record.tickets.filter((x) => x.kind === "same-file").length, "of", record.tickets.length);
  }'
```

- **E:** agents at work in every stretch of 105 minutes, one line for each quarter of an hour (about 700 requests):

```bash
node --input-type=module -e '
  import { inParallel, jobsOf, listRuns, spans, withoutCopies } from "./tools/orchestrator/machines.mjs";
  import { api } from "./tools/orchestrator/gh.mjs";
  const [first, end, length] = [Date.parse("2026-12-29T05:45Z"), Date.parse("2026-12-30T12:00Z"), 105 * 60_000];
  const runs = (await listRuns(api, first - 180 * 60_000, end, "agent.yml")).filter((r) => r.conclusion !== "skipped");
  const jobs = (await inParallel(runs, (r) => jobsOf(api, r.id))).flatMap(withoutCopies).filter((j) => j.name === "run");
  for (let from = first; from + length <= end; from += 15 * 60_000) {
    const busy = jobs.map((j) => spans(j, { from, to: from + length }).busy).filter(Boolean);
    console.log(new Date(from).toISOString(), (busy.reduce((sum, [a, b]) => sum + b - a, 0) / length).toFixed(2));
  }'
```

- **F:** `node tools/orchestrator/first-failure.mjs --from 2026-12-29T05:32Z --to 2026-12-30T11:00Z`; the numbers before are [above](#from-a-failed-check-to-its-repair).

All of them need `GH_TOKEN` and `GITHUB_REPOSITORY`, and none changes anything on GitHub. A takes about 600 requests for each stretch and E about 700; the agents share the limit per hour, so do not run them all at once.
