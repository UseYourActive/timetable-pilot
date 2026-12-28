# How the agents work

You write an idea; the rest happens on GitHub. Decision record: [ADR 0011](../decisions/0011-autonomous-agents.md).

```mermaid
flowchart TD
  Innovator[Idea agent, every day] --> Judge{Judge}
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
| `needs-owner` | Only the owner can do this |
| `agent:ready` | Complete ticket; starts when its dependencies are closed |
| `agent:working` | An agent has started it |
| `agent:waiting` | Out of tokens or stuck; retried after 30 minutes, without limit |
| `agent:blocked` | Cannot be finished as written; the ticket writer decides (see Blocked tickets) |
| `role:*` | Which builder does it |
| `design:mockup` | A ticket for a new page: the designer puts a mockup on it before the builder starts (see Design) |
| `type:*` | Kind of ticket: `feature`, `bug`, `decision` or `dependency` |
| `P0`–`P3` | Priority; lower goes first |
| `sonarqube` | Older SonarQube finding; starts only after every other ready ticket |
| `security` | CodeQL alert on `main` (see Security alerts) |
| `retrospective` | Work finished before tickets existed |

## Working in parallel
Several agents work at the same time (variable `AGENTS_PARALLEL`), each on its own ticket and branch. A ticket starts only when nobody else is changing its files: `overlap.mjs` compares the files named in its section "Where to look" with those of the open PRs and of the tickets in work. Chapters of the thesis are written one after the other. The API contract, the settings file, the list of checks (`ci.yml`) and documents are shared, because tickets change different places in them. So a ticket must name the files it will change; one that names none does not run next to work of the same role. The files are a forecast: when two PRs still meet, the second one is brought up to date, tested again and repaired before it is merged. GitHub allows 5,000 requests an hour, shared by the orchestrator and all agents. The orchestrator therefore reads little about PRs that an agent is changing, and pauses when fewer than 700 are left. All reviews of a PR run together.

The repair of a PR starts with its first failed check (`first-failure.yml`, one run for all PRs). Checks that fail later are written to `.agent/checks.md` every minute, which the agent reads before each commit. PRs that only wait for their checks take no place: up to two more tickets start meanwhile. Approved PRs that wait for their turn to be merged take no place either, until as many of them wait as agents may work.

Every test job writes a summary at the top of its run: the number of tests, each failure with name, message and file, and the slowest tests (`tools/ci/test-report.mjs`, which reads the JUnit reports of Surefire, Vitest and `node --test`). After each CI run, `unreliable-tests.yml` keeps the failures on the data branch `agent-runs` (`tests/<commit>/`) and opens one ticket with the label `unreliable-test` for a test that failed in one run and passed in another of the same commit (`tools/ci/unreliable.mjs`). It runs from `main` with its own token, so CI keeps its read-only rights. It skips runs of pull requests from forks, and the ticket carries no text of the artifacts (which the pull request writes): only the file of the test if it exists on `main`, a fingerprint of the test id, the known job and the links to both runs. Our own script was chosen over `dorny/test-reporter` and `EnricoMi/publish-unit-test-result-action`, which both need `checks: write` (the second also `pull-requests: write`); the step summary needs no right.

Approved PRs land together (`train.mjs`). The orchestrator merges up to eight of them into a branch `landing/*` and opens a draft PR for it, so all checks test them together on the newest `main`, once. When they are green, each PR is merged on its own, in the same order, and the draft is closed. Only the tested commits are merged: when `main` or one of the PRs gets another commit, the train is given up and a new one starts. A PR that conflicts with an earlier one stays out. When the train fails, the oldest PR gets the newest `main` and is tested alone, so it is merged or goes back to its builder, and the others start again together. A single approved PR needs no train: it gets the newest `main`, is tested again, and is merged. A red `main` (the newest finished run of CI on `main` failed) stops all landing until it is green: no train starts or lands, and a failed train blames nobody. Only the repair lands, a PR that already contains the newest `main` and is green on top of it. The ticket `Fix the workflow "CI" on main` starts before all others and waits for no limit; its PR lands first and gets the newest `main` when it has moved. `node tools/orchestrator/merge-times.mjs [count] [--until ISO]` prints the minutes from the last approving review to the merge of the newest PRs and their median (on 2026-12-28: 15 minutes over the 20 PRs before the train, 11 over the 20 after it). Reviews stay valid, because nothing in the PR itself has changed. When the plan's limit is reached, the waiting tickets keep their places, so no further tickets are started.

A higher number finishes sooner and reaches the limit of the plan sooner.

## New ideas
Every day an idea agent looks at the application from a different side and proposes at most three improvements. A second agent, which did not write them, checks the claims and accepts or rejects each one. Accepted ideas become tickets with low priority, so the annotation comes first. Rejected ideas are closed with the reasons, which the idea agent reads before its next proposal. To overrule the judge, reopen the idea with the label `idea`; to stop an idea, close it.

## The thesis text
A thesis writer drafts one section per ticket in `thesis/`, and an examiner checks every statement against the code, the measurements and the sources. A script builds the Word file from the official template. The author reads and corrects every chapter and writes the personal parts, which are marked `[АВТОР: …]`.

## Epics
Every ticket belongs to an epic, the bigger goal it helps to reach. The orchestrator starts no ticket without one; it asks the upkeep to link it first, and what fits nowhere belongs to "Epic: small improvements". Finished tickets and ideas have an epic too; an open idea gets it from the ticket writer. Epics are parent issues of GitHub with the label `epic`, and their page shows the progress. Each one gives the whole picture in the sections of the [template](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/templates/epic.md); a script checks that none is missing. An epic also stores for which tickets its text was written. When tickets were added or finished since then, the ticket writer brings the text up to date, at most every six hours. The texts of the first epics are in `tools/orchestrator/epics/`. The ticket writer links its tickets; `epics.mjs` links the others by label or milestone every two hours, and closes an epic a day after its last ticket. Only the ticket writer creates tickets directly. Other agents hand in work for another ticket with their result, and it becomes an idea for the ticket writer. A ticket without any label would never start, so every finished run and the regular upkeep look for one and make it an idea. A builder gets the goal of the epic and the list of its other tickets together with its own ticket.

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
CodeQL checks every PR and `main`. A PR with a new serious alert is not merged; its builder has to repair the cause. Alerts that are already on `main` become tickets within two hours (`security-tickets.mjs`), critical ones with P0, high ones with P1, medium ones with P2 and low ones (from the `security-extended` rules of `.github/codeql/codeql-config.yml`) with P3, of which at most three are open at once. One of them always gets the next free place among tickets of its priority, even when its kind of agent is already at work. An alert that is still open a day after its ticket was closed gets a new one. SonarQube findings go the same way (`sonar-tickets.mjs`), and Dependabot opens PRs for libraries with known holes.

## Releases
Every day the release manager decides whether the application gets a new release. It says yes when users would notice something, the change is complete, and `main` is green. Then it opens a PR that adds a version to `CHANGELOG.md`. After the merge `release.yml` builds the images and creates the tag and the release. Its notes are that section of `CHANGELOG.md`, written for users, followed by the pull requests merged since the last release, grouped by the type of their title into features (`feat`), fixes (`fix`), updates (scope `deps` or `deps-dev`) and other changes (`tools/release/notes.mjs`; `node tools/release/notes.mjs` shows them for today). GitHub's own generated notes group by labels, which our PRs do not carry. `CHANGELOG.md` stays: its new section starts the release, and it says in a few lines what users gain, which the list of titles does not.

People who want to work along read [CONTRIBUTING.md](https://github.com/UseYourActive/timetable-pilot/blob/main/CONTRIBUTING.md); security problems are reported privately as [SECURITY.md](https://github.com/UseYourActive/timetable-pilot/blob/main/SECURITY.md) describes. CI checks every link of every markdown file in the `docs` job (`tools/docs/markdown-links.mjs`): a missing file or heading fails it, another site only when it answers 404 or 410 twice, ten seconds apart, and its outages are warnings. Version 1.0.0 is the one in which every feature of the annotation works.

## The clock
Nothing important depends on GitHub's schedules, which can be late or not start at all. A *pulse* (`pulse.yml`) wakes the orchestrator every 15 minutes, starts the regular work that is due (`pulse.mjs` lists it) and then starts the next pulse. Between two pulses the wait timer of the environment `pulse` runs, which uses no machine. When no pulse is waiting, the orchestrator starts one, so the two keep each other alive. A daily or weekly role that crashed is tried again after one hour, then two, four and at most a day, instead of waiting for its next turn.

If the agents pause because the limit of the plan is reached, each ticket is tried again after resting 30 minutes, so work normally continues within 45 minutes after the limit is lifted.

## When agents crash
A run that crashes before its agent starts cannot put its ticket to rest. The orchestrator therefore pauses that work itself: 10 minutes after the first crash, then 20, 40 and at most 60, until a run succeeds. Other tickets continue. After five crashes in a row for one ticket, or one of a daily or weekly role, the debugger gets a ticket. When the last five runs of all agents crashed, no agent can help, so a ticket is assigned to the owner within about half an hour.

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

`caches.yml` keeps the caches of GitHub Actions below 8 GB (GitHub removes the oldest above 10 GB, and losing the Maven cache of `main` means HTTP 429 from Maven Central). It runs when a PR closes and at least every hour from the pulse: it removes the caches of closed PRs and, on `main`, older generations that nothing reads any more; the newest cache of each purpose always stays. The total is in the summary of each run, and a failure only warns. After each cleaning, `tools/orchestrator/cache-record.mjs` reads `/actions/cache/usage` and keeps the daily totals in a marked comment (`<!-- cache-usage-record -->`) on #328: one line per day with bytes, GB, count and whether it is below 8 GB (8 589 934 592 bytes); a day run more than once keeps its highest total. Only runs on `main` write it (a dispatch on `main` or a closed PR into `main`), never a local run or `--dry-run`. A failure of the record also only warns (#348). The record is a step of its own with the job token, because it finds its comment by the author `github-actions[bot]`; only the cleaning uses the token of the agent App (#465).

A ticket PR that fails for more than a day is still not given up. It pauses for three hours between attempts, and other tickets go on meanwhile.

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

## What keeps it safe
- `main` accepts only PRs with green `ci-ok` and `gate-guard`. The orchestrator merges a ticket PR only when its reviewers approved the newest commit too.
- The gate guard runs from `main` and rejects PRs that remove tests, lower thresholds or loosen CI. It catches the common ways, not every possible one.
- The model has read-only access to the repository. Tested scripts push, open PRs and merge.
- The model's SonarQube token (`SONAR_READ_TOKEN`) belongs to a user that may only browse the project, and the MCP server runs in read-only mode.
- Only text from people with write access, and from the agents, counts as instructions.

## Length of CI
PRs are merged after a common test on the newest `main`, so the slowest check sets how many tickets can be
finished in a day (#99).
- The `changes` job (`tools/ci/changes.mjs`) decides from the changed files whether `backend`, `container` and
  `mutation` run. Each of them lists only the paths that cannot affect it (documents, the thesis, the site, agent
  tools, other workflows); any other file runs it, a new or unknown one included. `pom.xml`, `openapi.yaml`, `data/`,
  `ci.yml` and `tools/ci/` run all three. A document a test reads is not paperwork: `docs/architecture/access.md`
  (read by `AccessRulesTest` and `AccessTest`) runs all three, and `keycloak/` (imported by the `timetable-auth`
  tests) runs `backend`. `tools/ci/ci.test.mjs` finds every repository file a Java test reads and fails when a change
  to it would leave out the job of that test. Jobs under a minute always run. On `main` and manual runs everything
  runs.
- `ci-ok` (`tools/ci/gate.mjs`) accepts a skipped job only when `changes` succeeded and said it was not needed. A
  failed or cancelled job, a skip without that reason, or a failed `changes` job fails it.
- Mutation tests are not repeated for the same files (`tools/ci/reuse.mjs`). The `changes` job makes a fingerprint of
  every file they read, of their jobs in `ci.yml` and of their scripts. When the `mutation` job has passed with this
  fingerprint in the last seven days, in this repository and not in a fork, it is left out. Before, a changed
  `.gitignore` or a new step for the documents ran all 14 shards, and so did `main` after each merge: 337 of about
  500 machine minutes of 14 green runs (2026-12-28). Any doubt runs them, and the nightly always runs them all.
- Mutation tests run in parallel: thirteen `mutation-shard` jobs, each with a list of class globs (`-Dpit.classes=...`,
  `-Dpit.excluded=...`) of about 120-210 mutations; the large services, the constraints and the rest of each
  component are separate parts, and the shard `others` takes every component besides planning, exams and datasets,
  so a new component is mutated without a new line. They have no surefire run of their own, because `backend` runs every test of the same
  commit; PIT still runs the unit tests against each mutant. The `mutation` job sums their reports and applies the
  80 % of `timetable-app/pom.xml` to the sum, rounded like PIT (`tools/ci/mutation-score.mjs`). The nightly still runs
  the whole set in one go. A test (`tools/github/workflows.test.mjs`) checks that every class the nightly mutates
  belongs to exactly one shard, so the sum counts the same mutations as one run.
- Measured on 2026-12-26 over the last 20 green runs, before this change: median time to `ci-ok` 17 min; `mutation`
  16 min (its PIT step 15-20 min), `backend` 6 min (verify 5 min, analysis 1 min), `container` 4.5 min, the rest under
  1 min. After the split the limit is the `backend` job: its `verify` step alone takes about 5 minutes.
  Locally (4 cores, 2026-12-26) the whole set took 16.7 min for 1348 mutations (81 %), one shard per component
  7.4 min for `planning` (476), hence the split by class; the shard `planning-service` (155) takes 4.1 min, build included.
- After the change, first CI run of PR #194 ([51940184761](https://github.com/UseYourActive/timetable-pilot/actions/runs/51940184761),
  a server change, so every job ran): 15.9 min from creation to `ci-ok`, of which 8 min waiting for runners before
  `changes` started, and 7.8 min from `changes` to `ci-ok`. `backend` 7.0 min (verify 5.9, client coverage 0.2,
  Sonar 0.7), `container` 5.4 min, the slowest shard 4.9 min (`planning-constraints`, PIT 4.8); the shards that
  started late (no free runner) ended at the same time as `backend`. `mutation` is no longer the limit.
- What limits it now, and why 5 minutes is not reached without weakening a check: the `backend` job's `verify` step
  (static checks, every unit and component test, the coverage gate) alone takes about 6 minutes, and the wait for a
  free runner adds more when several PRs run at once. Splitting `verify` (component tests in their own job or in
  parallel forks, the coverage reports merged before the gate) is left for the follow-up ticket #196; it changes how the
  coverage gate is computed and needs its own proof that the gate counts the same lines.
- Second run ([51942415707](https://github.com/UseYourActive/timetable-pilot/actions/runs/51942415707), server
  change): 7.3 min to `ci-ok`; `backend` 6.7 min (verify 5.5: `app` 3.8, then `export` 0.5 and `auth` 0.9 one after
  the other), slowest shard 5.7 min (`planning-constraints`). Median of the two runs: 11.6 min.
- Since then `verify` builds the modules in parallel (`-T 1C`): `export` and `auth` do not depend on `app`, so they
  run next to it instead of after it (every module keeps its own tests and coverage gate, and
  every Quarkus test takes a free port, `quarkus.http.test-port=0`). The rest is in `app`'s tests, two of which take
  80 s and 30 s (`OfficialExam*`, `ExamServ*` in `exams/control`), and in the planning-constraints shard; both are
  left for the follow-up ticket #196.
- Third run ([51944125491](https://github.com/UseYourActive/timetable-pilot/actions/runs/51944125491), with `-T 1C`):
  verify 5.2 min instead of 5.5 (the modules share the 4 cores, so less than the 1.4 min they took one after the
  other), `backend` 6.2 min; four of the nine shards waited 2-6 min for a free runner, because other PRs ran at the
  same time. The number of free runners therefore limits the time to `ci-ok` as much as the slowest job.
- Fourth run ([51945220025](https://github.com/UseYourActive/timetable-pilot/actions/runs/51945220025), complete,
  server change): 13.3 min from creation to `ci-ok`, 10 min from the first job start; `backend` 7.0 min, `container`
  4.6 min, shards 2.4-5.4 min each, but `exams-constraints` got a runner only 4 min after the others started.
- Fifth run ([51947253329](https://github.com/UseYourActive/timetable-pilot/actions/runs/51947253329), complete,
  server change): 9.6 min to `ci-ok`; `backend` 7.1 min (verify 5.75, client coverage 0.3, Sonar 0.8), `container`
  6.1 min.
- Sixth run ([51948925652](https://github.com/UseYourActive/timetable-pilot/actions/runs/51948925652), complete,
  server change): 19.4 min to `ci-ok`; `backend` 5.4 min, `container` 6.1 min, shards 2.3-5.4 min each, but the
  last shard got a runner 8 min after the first, and `mutation` and `ci-ok` waited another 3 and 2 min for one.
- Before and after, server changes (every job runs): median to `ci-ok` 17 min over 20 runs before, 13.3 min over the
  five complete runs of PR #194 after (15.9, 7.3, 13.3, 9.6, 19.4). Without waiting for runners the length is the longest
  job, `backend` at 6-7 min and `container` at 5-6 min, so 5 minutes is not reached for a server change until #196
  splits `verify` and shortens `container` (which builds the server a second time). A document or
  client change leaves out `backend`, `container` and the shards, and its longest job (`frontend`, `docs`) takes under
  1 minute; runs of such PRs exist only once this change is on `main`, because the diff of PR #194 itself contains
  `ci.yml` and therefore runs everything.
- #196, first steps (the measurements before and after belong to its PR): the two exam solver tests (tag `solve`,
  `ExamServiceTest` 30 s and `OfficialExamSessionSolveTest` 60 + 20 s) are marked `@Execution(CONCURRENT)` and run
  next to the other tests of `app` instead of after them (`timetable-app/src/test/resources/junit-platform.properties`:
  every other class still runs one after the other, so the Quarkus tests are unchanged). Each solver keeps its full
  time limit and its checks; locally (4 cores) they and two component tests took 1.7 min instead of about 3. The
  client coverage for the analysis was built in the background while `verify` ran (a later step waited for it and
  failed with it); it has since moved to the `frontend` job, see "#196, the client coverage" below. The shards `planning-constraints` and `exams-constraints` are split by the first letter of the
  rule classes; `*-rest` takes the remaining rules, the provider and the weights, so a new rule needs no new line.
  The coverage gate is unchanged: the same `verify`, the same data files, the same thresholds.
- #196, first PR run (52052929082, 9.5 min to `ci-ok`, 50 s waiting for runners): `backend` 5.1 min (verify 4.0
  instead of 5.3, Sonar 0.7), `container` 5.1 min, but `planning-constraints-rest` 6.5 min: it held the provider,
  the weights and 15 of the 23 rules (116 of 153 mutations; PIT: 43 s build, 83 s coverage of all tests, 230 s
  mutants on 4 threads). The planning rules are therefore split in three: C/K/L/M/P (37 mutations), R/S (57), and
  the rest (T* rules, provider, weights: 59). Every shard pays about 2.5 min before its first mutant (start,
  build, coverage), so a shard below 4 min needs at most about 60 mutations of the rules.
  `exams-constraints-rest` (75 mutations) took 4.2 min, so the teacher rules of the exams (T*, 38) have a shard
  of their own as well (`exams-constraints-t`); the rest keeps ExamStreams, the provider and the weights (37).
- #196, second PR run (52054616137, 7.3 min to `ci-ok`): every mutation shard below 4 min, so `backend` is the
  critical path at 6.7 min (start 0.6, verify 5.1, Sonar 0.9). In verify, `app` waits 0.5 min for `api` and
  `render`, compiles for 0.8 and its tests for 0.8 min, and tests for 2.8 min. The compilations are slow because the
  tests of `auth` pull and start a Keycloak container (04:08:43 to 04:10:13) and those of `export` run at the same
  time on the four cores. The solver tests finished 70 s before the Quarkus tests, so `ReSolveTest` (11 s, without
  Quarkus) ran next to them as well, until run 52083901760: under that load its first 3 s solve stopped short of
  its best, the second solve moved 3 of 30 classes (at most 1 allowed), so it runs serially again.
- #196, before and after (time from creating the run to the end of `ci-ok`, from `gh run view <id> --json jobs`):

  | Run | Commit | To `ci-ok` | `backend` | `container` | Last shard ends | First job waited |
  | --- | --- | --- | --- | --- | --- | --- |
  | 51942415707 (before, #194) | 8f7d7cb | 7.3 min | 6.7 min | 5.3 min | 5.7 min (`planning-constraints`) | 7 s |
  | 52052929082 | 2846260 | 9.5 min | 5.1 min | 5.1 min | 6.5 min (`planning-constraints-rest`) | 50 s |
  | 52054616137 | ed4a43b | 7.3 min | 6.7 min | 6.1 min | 3.9 min (`exams-service`) | 8 s |
  | 52056316996 | 69fd688 | 14.1 min | 5.0 min | 6.3 min | 4.4 min, started 4 min late | 3 min |
  | 52058432357 | 76107ba | 13.6 min | 5.2 min | 4.8 min | 4.7 min (`others`), started 4 min late | 2.9 min |
  | 52067881480 | 686fa1a | 10.7 min | 4.7 min | 5.9 min | 3.9 min, started 4 min late | 1.5 min |
  | 52069234909 | c208523 | 13.5 min (failed) | 5.4 min, started 5 min late | 5.5 min, started 4.4 min late | 12.3 min after the start of the run | 8 s |
  | 52075161446 | 7c96ab3 | 7.1 min | 5.9 min (verify 4.5, Sonar 0.9) | 6.5 min | 5.1 min (`planning-service`) | 6 s |
  | 52076967120 | d71dcc5 | 10.1 min | 4.9 min (verify 3.6, Sonar 0.8) | 5.3 min | 9.6 min after the start of the run (`exams-constraints`, started 6 min late) | 1.6 min |
  | 52079100106 | 45f24e4 | 6.9 min | 5.3 min (verify 4.1, Sonar 0.8) | 4.4 min | 6.3 min after the start of the run (`exams-constraints-t`, started 3.5 min late) | 23 s |
  | 52080737139 | 66b1572 | 6.8 min | 5.2 min (verify 3.8, Sonar 0.9) | 6.2 min | 5.1 min (`planning-service`), 6.1 min after the start of the run | 6 s |
  | 52082389629 | b313e59 | 12.0 min | 4.5 min, started 1.7 min late | 5.5 min | 11.4 min after the start of the run (`datasets-rest`, started 6.8 min late) | 7 s |
  | 52086099146 | 122cd00 | 7.4 min | 6.1 min (verify 4.7, Sonar 0.9) | 5.1 min | 4.7 min (`planning-constraints-rest`), 6.8 min after the start of the run | 49 s |
  | 52087967423 | 814bf9a | 6.9 min | 3.9 min (`backend-services` 2.3 min beside it) | 6.2 min | 4.5 min (`planning-rest`, started 1.2 min late), 5.7 min after the start of the run | 6 s |
  | 52090164035 | 27551ce | 6.5 min | 4.4 min (`backend-services` 2.2 min beside it) | 5.6 min | 3.6 min (`exams-service`, started 1.2 min late), 4.9 min after the start of the run | 7 s |
  | 52175166254 | 8eb2b3b | - | 3.7 min (`backend-services` 1.8 min) | - | 5.2 min (`planning-service`, PIT 4.8: coverage pass 81 s, mutants 155 s) | - |
  | 52180409435 (after) | cde4633 | - | 4.5 min (`backend-services` 1.7 min) | 5.2 min | 4.4 min (`planning-service`; next `exams-service` 3.9 min, all 14 shards 2.6-4.4 min) | - |

  The goal of #196 is the time of each job of its own, not the total until `ci-ok` (the ticket was corrected: the
  total, the waiting for free runners and `container` belong to #280). Before, in 51942415707, `backend` took 6.7 min
  and the slowest shard (`planning-constraints`) 5.7 min. After, in 52180409435 (green, commit cde4633), `backend`
  took 4.5 min, `backend-services` 1.7 min and every one of the 14 mutation shards at most 4.4 min
  (`planning-service`), so each job is below 5 min. The columns "To `ci-ok`" and "First job waited" are left empty
  for the newest runs: in 52180409435 the shards started 38 to 64 min after the run was created because other
  workflows of the account held the runners, which says nothing about the jobs themselves.
  Over the older fourteen runs the median until `ci-ok` was 8.5 min, 6.9 min over the newest three of them.
  In 52090164035 `container` (5.6 min, #280) was the last job; without it `ci-ok` would have ended about 5.4 min
  after the run was created, because the last shards and `mutation` waited 1 min for a runner.
  In 52080737139 the runners came almost at once; the path was `container` (6.2 min, #280), then `planning-service`:
  PIT took 1.3 min for its coverage pass and 2.5 min for the 180 mutants, 112 of them and all 9 time-outs in
  `TimetableService`. PIT puts all mutants of a class into one unit, and one unit runs on one of the four threads,
  so three threads were idle while that class ran. Splitting it with `mutationUnitSize` does not help: on the
  same machine the mutants of this shard took 120 s with one unit per class, 143 s with units of 15 and 251 s with
  units of 4, because every unit starts a new PIT process that loads the 414 test classes, and the time-outs of
  `TimetableService.stop` stay in one unit. The results were the same in all three (102 of 180 caught), so the
  setting was left at its default. 52079100106 was the fastest so
  far, with little waiting for runners: `backend` ended 6.1 min after the start of the run (0.75 min until it had a
  runner, verify 4.1 of which `app` 3.8: compiling 0.9, the start of the surefire fork and of Quarkus 0.55, the
  tests 2.2, the serial Quarkus tests from 08:09:36 to 08:11:37 being the longest part), then `mutation` and
  `ci-ok` 0.75 min more. In 52076967120 every shard took
  2.3-4.1 min once it had a runner (`exams-constraints`: setup 0.4, compiling and the Quarkus build 0.5, the coverage
  pass of PIT over the unit tests 1.1, the mutants 1.3), but the last one got its runner only 4.3 min after `changes`
  had finished; `backend` (4.9 min) is now below 5 min on its own. What is left on the critical path: `container`
  (6.1-6.3 min on its own, ticket #280, which counts on #196 for the rest), and waiting for runners: a server change
  starts 22 jobs, the free plan runs 20 at a time for the whole account, so when other pull requests run as well the
  shards start up to 4 min late and the `mutation` and `ci-ok` jobs wait another 0.5-2 min each. In 52056316996
  `backend` took 5.0 min: start 0.4, verify 3.8 (`app` tests 2.3, of which the serial Quarkus tests are the rest
  once the solver tests run beside them), Sonar 0.7. The coverage counts the same: the JaCoCo totals of 52056316996
  equal those of `main` at the merge base (run 52051137485, commit 858b6da): `app` 4922 lines, 2045 branches, 233
  classes; `export` 224 lines, 70 branches, 14 classes; `auth` 259, 101, 11; `render` 110, 50, 1.
- #196, the order of the first jobs: in 52058432357 the run waited 2.9 min before `changes` started, although the
  five short jobs without `needs` (`frontend`, `security`, `docs`, `thesis`, `tools`) got runners from 11 s on, one
  after the other as runners came free; `changes`, which starts `backend`, `container` and the shards, got the sixth.
  The short jobs therefore wait for `changes` now (`needs: changes`); they still run for every change and `ci-ok`
  still waits for each of them. When runners are scarce, `changes` gets the first free one, and the short jobs
  compete with the long ones only after it, while those run for 4-5 min. A failed `changes` job leaves them
  skipped, which `ci-ok` rejects as before.
- #196, the Keycloak image: the tests of `timetable-auth` pulled `quay.io/keycloak/keycloak` during `verify`
  (RolesResourceTest 97 s in 52054616137), while `app` compiled on the same four cores. The `backend` job now
  (since then `backend-services`, see below) starts the pull in the background right after the checkout (the image name is read from `KeycloakResource`, so
  the two cannot differ), during the setup steps; Testcontainers then finds it locally. A failed pull changes
  nothing: the test pulls it itself, as before.
- #196, the client coverage: in 52075161446 `verify` took 4.5 min, 0.7 more than in 52056316996, while `npm run
  coverage` ran beside it on the same four cores (two client tests had already needed longer waits there). The
  `frontend` job, which takes about half a minute and ran `npm test` anyway, now runs the same tests as `npm run
  coverage` and uploads `coverage/lcov.info` as the artifact `client-coverage`. Before the analysis the `backend`
  job waits until that artifact exists (read through the API of the run, `actions: read`, at most 5 min) and
  downloads it to `frontend/coverage`, the path that `frontend/pom.xml` gives SonarQube. The analysis therefore
  reads the same report of the same tests. The Sonar analysis stays in `backend`: a job of its own would start
  only after `verify`, and then pay a runner, the checkout, Java and the upload and download of the reports before
  the same 0.7-0.9 min of analysis, so it would make the path to `ci-ok` longer, not shorter. If the `frontend` job
  ends without the artifact, the wait fails at once (it reads the conclusion of that job through the same API)
  instead of after its 5 minutes.
- #196, the services in a job of their own: in 52086099146 the runners came at once and `backend` was the last job
  (6.1 min; verify 4.7, Sonar 0.9). In that verify `timetable-export` (ExportServiceTest 62 s) and `timetable-auth`
  (RolesResourceTest 85 s, with the Keycloak container) ran beside `timetable-app` on the same four cores:
  compiling `app` took 32 s and compiling its tests 34 s, and its tests 3.0 min. The job `backend-services` now
  verifies `timetable-api`, `timetable-render`, `timetable-requests`, `timetable-export` and `timetable-auth` (with the same coverage gate
  per module, and the Keycloak pull moved with them) and uploads their classes, test classes, surefire and JaCoCo
  reports as `backend-services-build`. `backend` verifies `timetable-api`, `timetable-render`, `timetable-requests` and `timetable-app`,
  then waits for that artifact and the client coverage (`tools/ci/wait-artifact.sh`, which fails at once when the
  other job ended without it) and runs the same Sonar analysis over all modules. Every module is still verified, by
  exactly one of the two jobs (api and render, which the others need, by both); `ci-ok` waits for both, and the
  `changes` job runs `backend-services` exactly when it runs `backend`. It costs one more runner per server change.
- #196, the time-outs of `planning-service`: in 52175166254 the shard took 5.2 min; 8 of its 180 mutants, in
  `TimetableService.stop`, `start` and `finish`, ended in a PIT time-out (4 s more than the test normally takes).
  PIT runs the mutants of one class one after the other, and each time-out restarts the test process, about 15 s
  each. `TimetableServiceTest` waited up to 30 s for the end of a run; it now waits the time limit plus 2 s, or 2 s
  after a stop (a run normally ends some 20 ms after either), so these mutants fail its assertion before the
  time-out. Locally the mutants of the shard took 107 s instead of 155 s in CI, with the same 103 of 180 caught
  (the 8 are now killed instead of timed out); only one time-out is left, in `DayLoad`. Splitting the shard would not
  have helped: the other classes already run on the other threads beside `TimetableService`.
- #196, the planning classes in two shards: in 52087967423 `container` (6.2 min, #280) was the last job, and after it
  `planning-rest` (247 mutants: PIT 82 s coverage pass, 113 s mutants), which ended 5.7 min after the run was
  created. `planning-capacity` now mutates `PartTimeCapacity`, `Feasibility`, `Substitutions` and `Moves` (123 of
  them) and `planning-rest` the other 124, with the same tests and the same 80 % over the sum of all shards.
- #280, the `container` job. Before (green runs on `main`, 28 Dec 2026: 52246533590, 52244780286, 52241690016):
  7.75, 8.0 and 8.0 min in all; setup 0.15, plugin pre-fetch 0.25, `verify` 2.75-2.95 (module build 0.85,
  `TimetableServiceIT` 1.85, of which 0.25 pulling Postgres, Keycloak and ryuk and 0.5 building the app image), the two
  trivy scans 0.75-0.85 one after the other, the stack up 1.25-1.45, `smoke.ps1 -Persist` 0.8-0.9, the monitoring
  profile up 0.7-0.75 and its smoke checks 0.8 (35 s of them a fixed wait for two scrapes). The monitoring steps
  (#311) came after #280 was written and add 1.5 min that #280's 4 minutes did not count.
  Now the first step starts in the background, with `tools/ci/background.sh`, what needs no Maven build: the client
  image (`docker compose build client`), `db`, `keycloak-db` and `keycloak` (`up -d --wait`), the monitoring images,
  the base image `eclipse-temurin:21-jre` and the trivy databases. The black-box tests then find Postgres, Keycloak
  and the base image already pulled. After `verify` both trivy scans (`tools/ci/trivy-libs.sh`, the same version
  0.77.0 as trivy-action and the same options: rootfs, vulnerabilities, HIGH and CRITICAL with a fix, exit code 1)
  run in the background while the stack starts; the stack only builds `server`, `export` and `auth` and starts them.
  Each background step writes its output and exit status under `$RUNNER_TEMP/background`; a later step waits for it
  and fails with its log when it failed or did not end within 900 s (`tools/ci/background.test.mjs`). Reusing the
  images of `TimetableServiceIT` for `server` and `export` was left out: they come from the same Dockerfile and
  files, so Docker's layer cache already makes their build in Compose a matter of seconds.
  New times, expected from the parts above: setup and plugin pre-fetch 0.4, `verify` about 2.5 (Postgres, Keycloak,
  ryuk and the base image already pulled), the stack up about 0.5-0.6 (only `server`, `export` and `auth` are built;
  the trivy scans, 0.75-0.85 before, run beside it), `-Persist` 0.8-0.9 and the monitoring steps about 1.3 (their
  images pulled), so about 5.5-5.8 min in all instead of 7.9; the target of #280 is a median of at most 6.5 min.
  Measured on #280's PR (minutes per step; the background start, the waits and the trivy result step take under
  a second each, since their work runs beside `verify` and the stack start):

  | Run | Setup | Plugins | `verify` | Stack up | `-Persist` | Monitoring up | Monitoring smoke | Stop | Job |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 52246533590 (before, `main`) | 0.15 | 0.23 | 2.75 | 1.27 (+0.8 trivy before it) | 0.82 | 0.77 | 0.78 | 0.05 | 7.75 |
  | 52244780286 (before, `main`) | 0.15 | 0.27 | 2.97 | 1.37 (+0.67 trivy before it) | 0.9 | 0.68 | 0.83 | 0.05 | 7.98 |
  | 52241690016 (before, `main`) | 0.17 | 0.22 | 2.85 | 1.45 (+0.78 trivy before it) | 0.87 | 0.77 | 0.78 | 0.05 | 8.02 |
  | 52251120648 (after, PR) | 0.17 | 0.38 | 2.68 | 0.27 | 0.65 | 0.43 | 0.78 | 0.03 | 5.52 |
  | 52252433782 (after, PR) | 0.1 | 0.33 | 2.68 | 0.3 | 0.68 | 0.43 | 0.78 | 0.05 | 5.42 |
  | 52259391450 (after, PR) | 0.07 | 0.33 | 2.83 | 0.28 | 0.7 | 0.45 | 0.78 | 0.05 | 5.55 |
  | 52264785551 (after, PR; checkout 0.67 of the setup) | 0.72 | 0.28 | 2.67 | 0.28 | 0.65 | 0.43 | 0.78 | 0.05 | 5.93 |

  Median of the job: 7.98 min before, 5.52 min after over the first three PR runs and 5.53 over all four (target at most 6.5). The fixed part after
  `verify` (stack, `-Persist`, monitoring, about 3 min) keeps the job above 4 minutes; #432 moves the monitoring
  checks into a job of their own to reach 4 minutes and 5 minutes to `ci-ok`.

## Running out of tokens
Commits are pushed every two minutes, and progress notes are kept in one comment on the ticket. The subscription plan is used first. The backup API key is used only when the plan is at its limit or cannot log in.

A run that stops halfway does not lose its work: the last step commits what is left (`wip: save unfinished work`) and pushes it, `finish.mjs` saves the progress notes on the ticket and sets `agent:waiting`, and after 30 minutes the orchestrator starts the same role again with the task `resume`, which continues from the notes and the commits.

### Rehearsing it
Start the **Agent** workflow by hand with `rehearse-limit` ticked (role, issue and reason `start` as usual). `rehearse-limit.sh` watches the branch; once the first commit of the run is on GitHub, it stops the model, so the run ends as if the plan had reached its limit. The rehearsal never uses the backup key, its run name ends in `· rehearsal`, and the model step times out after 15 minutes if nothing was pushed by then. The orchestrator never sets the switch (`dispatchInputs`, tested in `run-result.test.mjs`).

Afterwards check: the branch holds the run's commits, the ticket has the progress comment and `agent:waiting`. About 30 minutes later the orchestrator starts a `resume` run; its first commit follows the rehearsal's commits instead of replacing them. Link both runs in the PR.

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
| `build.json` | context7, likec4, sonarqube | the builders, debugger, test writer, improver |
| `docs.json` | context7, likec4 | architect, docs keeper, thesis writer |
| `ui.json` | playwright | UI tester, designer |
| `none.json` | none | code, security and thesis reviewers, ticket writer, idea judge, innovator, release manager |

`tools/docs/roles.test.mjs` (CI job `tools`) fails when a role misses a section, a reviewer misses its parts, a tool is not allowed in the workflow that runs the role, the `mcp` line differs from the servers the workflow gives, or a role repeats a sentence of eight words or more from `AGENTS.md`, a playbook or the prompt. `node tools/workspace/check.mjs` runs it when a role, an MCP file, `agent.yml`, `AGENTS.md`, a playbook or the prompt changes.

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
| `failed-ci.md` | Red checks on a PR |

Each has the sections Steps, Commands, Example (a real change in this repository), Known mistakes and Check, in that order, and fewer than 150 lines. `tools/docs/playbooks.test.mjs` (CI job `tools`) fails when a playbook names a file or folder that does not exist, is too long, misses a section, or is not listed in `AGENTS.md` exactly once. A path counts when it is in backticks and has a slash, or is the target of a relative link; write paths from the repository root. A path that git ignores, such as the generated `frontend/src/api/schema.d.ts`, counts as existing, so the test gives the same result in a fresh CI checkout. `node tools/workspace/check.mjs` runs that test when a playbook or `AGENTS.md` changes.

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
The orchestrator notes, while it decides, why each open ticket that is not an epic is or is not being worked on (`decideWithReasons` in `decide.mjs`; `decideAll` returns the same actions as before): running, next, a PR that waits for its checks or its merge, waits for ticket X (`Depends on:`), waits until a date (`Not before:`), same file as PR Y or ticket X (with the file), no free place (and which limit holds), plan limit or a stop until about a time, a paused PR or a crash pause until about a time, needs the owner, no epic, blocked, not ready, or an idea waiting for its turn. A ticket appears once; its first reason counts, and the others that hold as well follow as "also". `waiting.mjs` words them and remembers since when the first reason holds. Each run of the orchestrator writes the table to its summary and to `waiting.json` on the data branch `agent-runs`, when it changed or every 10 minutes. The status page shows that table: the browser loads the newest `waiting.json` (`site/.vitepress/theme/WaitingTickets.vue`), so the page is as fresh as the last decision, at most about 15 minutes while the pulse runs; when the decision is older than 30 minutes the page says so, as the pulse or the orchestrator has stopped. Without JavaScript the table of the last build of the site stays. `fixtures/decision-2026-12-27.json` rebuilds 2026-12-27, when #280 waited for a file of the PR of #196 (`waiting.test.mjs`).

## The work of the agents
The page [work of the agents](work.md) shows the last 30 days of the [run records](#measuring-the-runs), calculated with `summarise()` of `run-record.mjs`, so its table per role equals `node tools/orchestrator/run-stats.mjs 30 --json`. Four charts, each with a table: runs per day (with their results, time, tokens, the runs stopped by the plan limit), tokens per day with the share of each role, the most agents at work at the same time per day against the ten allowed, and the time from the first run of a ticket to the merge of its PR, with its reviews, the reviews that asked for changes and the reasons of repeated runs. Dashed lines mark the days on which `main` changed the roles (`agents/roles/`, `agents/playbooks/`) or the tools (`agents/mcp/`) of the agents. The size of the plan's limit is not published, so its share is shown as the share of the tokens and as the runs that stopped at the limit.

`tools/docs/agent-work.mjs` writes it while the site is built (`npm run generate` in `site`), so it is rebuilt with the daily build that the pulse starts; the file is not committed. The charts are SVG in the page, coloured with the variables of the theme, so they follow the light and the dark theme; each has a title and a description for screen readers. Without the run records the page says that the numbers are missing, and without a token or an answer from GitHub only the merges or the marks are left out; the site is built all the same. Amounts of money and names of models are never shown, although the records hold them.

## Times of the pipelines
Merging waits for CI, so its times are measured every day instead of by hand. `ci-times.yml`, started daily by the pulse, runs `tools/orchestrator/ci-times.mjs`: it reads the runs of `ci.yml` of the day before and the jobs of all their attempts from the API of GitHub and keeps one small file per day on the data branch (`ci/<day>.json`): per job the run times and, apart from them, the waiting times for a free machine (from the moment its `needs` were done until a machine took it), the results, how often it was left out on purpose, repeated attempts, the time from the first job of an attempt to the end of `ci-ok`, and the size of the caches. Jobs left out by the `changes` job (`skipped`) and cancelled jobs have no time, so they do not lower the medians; runs cancelled by a newer push are counted from the list without reading their jobs. Collecting stays below 200 requests a day: one per 100 runs, one for the caches, one per run read, and above that an even sample of the runs (a day with 275 runs took 188).

The page [times of the pipelines](../pipelines.md), next to the status page, shows the last 30 days: per job the median and 95th percentile of run and waiting time against its budget, the time until `ci-ok` and a chart per day for each. `tools/docs/pipelines.mjs` writes it while the site is built; the file is not committed, and without the day files it says that the numbers are missing.

Each job has a budget in minutes in `tools/orchestrator/ci-budgets.json`, `ci-ok` one for the whole run. When the median of the last seven days (at least five with numbers) is above it, the script opens one ticket with the label `slow-job`; no second one while that one is open or was closed less than a week ago. The improver reads `node tools/orchestrator/ci-times.mjs --summary 7` (`--json` for all fields).
