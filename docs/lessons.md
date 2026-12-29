# Lessons learned

What went wrong in this project, why, and what to do differently. Read the headings before you start; read a whole entry when your work touches it.

**Groups:** "Agents and automation" is about the agents, tickets, reviews and the orchestrator; "CI and outside services" about jobs, caches, scanners and services such as Maven Central; "Application" about the server, the client, their tests and the deployment.

**Adding one:** when something failed in a way that could happen again, or cost more than an hour. Look for an entry that already tells it and extend that one. Put it under its subject, not at the end of the file, newest first within its group, at most five lines: what happened, the cause, the rule. Link the PR or ticket. When a test or check now prevents it, say which. `tools/docs/lessons.test.mjs` checks that each entry has a line that starts with `**Rule:**`, at most five lines, and a heading of its own. Remove an entry that is no longer true. How to do recurring work belongs in `agents/playbooks`, decisions in `docs/decisions`.

## Agents and automation

### Standstill twice: no requests to GitHub were left, and the pulse died of it (2026-12-28)
The App of the agents has 5,000 requests an hour for everything. The orchestrator took most of them: six for every open PR in each of its steps, so about 180 with 28 PRs, and all closed tickets as well. From 15:35 to 16:35 UTC it failed for this reason. Since #473 `first-failure.yml` also asked about every running CI three times a minute with the App's token. At 17:20 the limit was reached again, the orchestrator failed, and the last step of the pulse, which starts the next one, failed as well. The hourly schedule meant for this case came only every three to six hours.
**Rule:** what grows with the number of PRs or tickets is read in one question (`pulls.mjs`), and every run of the orchestrator writes how many requests are left. Whatever asks GitHub again and again uses the job token, which has a limit of its own. A step that keeps the automation alive tries again until the limit is renewed. Moving work to another token also moves its requests.

### A workflow trial that the agents could not start (2026-12-28, [#334](https://github.com/UseYourActive/timetable-pilot/issues/334))
The ticket asked to start `release.yml` by hand to record its connections; `gh workflow run release.yml --ref <branch>` answered HTTP 403 "Resource not accessible by integration". The agents' token cannot dispatch workflows, and no release had run its image job yet, so there was nothing to record.
**Rule:** a ticket that needs a workflow run gets its evidence from the logs of earlier runs (`gh run view <id> --log`) and from the sources of the steps, and names the first real run that confirms it. Do not plan on `workflow_dispatch` or `gh run rerun` from an agent.

### Another token meant another author (2026-12-28, [#465](https://github.com/UseYourActive/timetable-pilot/issues/465), found in review)
#465 moved `caches.yml` from the job token to a token of the agent App. `cache-record.mjs` finds its comment by the author `github-actions[bot]`, so a comment created by the App would never have been found again: each run would have posted a new one and lost the earlier days. The test stayed green because its fake GitHub always answered with the old author.
**Rule:** before changing the token of a step, search its script for `user.login` and names ending in `[bot]`. A fake GitHub takes the author from the token the workflow really passes.

### A directory as the argument of `node --test` ([#301](https://github.com/UseYourActive/timetable-pilot/issues/301))
The tickets #282 and #288 asked for the directory `tools/thesis/` as the argument of `node --test` to pass. On Node 24 (the version of CI until #523) that run stops with `Cannot find module '…/tools/thesis'` (MODULE_NOT_FOUND) before any test runs and counts as failed, so a builder could not meet the criterion, or might call a broken command passed. Node 24 does not take a directory as a test argument; Node 26.15.1 runs the tests in it again (tried in #523), but `engines` still allows Node 24.
**Rule:** name test files or a glob, never a directory, as the argument of `node --test`, in docs and in ticket criteria: `node --test "tools/thesis/*.test.mjs"`. `tools/docs/node-test.mjs` reports the directory form in the Markdown files of `docs/`, `agents/`, `thesis/` and in `AGENTS.md`.

### Text from a pull request almost became a trusted ticket (#327 review)
`unreliable.mjs` copied the test name and message from the `test-results-*` artifacts into the title and body of an `agent:ready` ticket opened by the app bot. Those artifacts are written by the code of the pull request, also from a fork, and agents read a bot ticket as their task. Code spans only change how GitHub shows the text.
**Rule:** a workflow that writes tickets, comments or files with a write token puts no free text of a run of a pull request into them: only values from the event, fixed lists, paths checked against `main`, and hashes. Leave out runs of forks as well.

### A hidden comment of anybody could have stopped a hand-over (#322 review)
The orchestrator read its own marks (`<!-- handed-over: … -->`) from every comment of a ticket. The repository is public and the keys can be guessed, so a stranger could have planted a mark that nobody sees, and the circle would never have reached the ticket writer.
**Rule:** a script that reads its state back from marked comments accepts only those of its own account, and only where it writes the mark itself. Test it with the same mark from another user.

### Issues of strangers could have started an agent through a label of the bot (#322 review)
The blocked step trusted `agent:blocked`, because only the bot and maintainers can set labels. Then the bot began to set it by itself on tickets that wait for each other, and anybody can open two issues that say so. The runs would have failed without end and kept real blocked tickets waiting.
**Rule:** when a script starts to set a label that starts an agent, it checks the author of the issue first, and so does the step that reads the label.

### An old rejection would have blocked a corrected ticket again (#322 review)
After the decision of the ticket writer there is no new commit yet, so the last rejection still looked valid, and a ticket number mentioned anywhere in a review counted as a reason to wait.
**Rule:** a review says something only about the ticket as it was when it was written; ignore those older than the last decision. Read a reason from the field that holds it, not from the whole text.

### Finished work kept new work from starting (2026-12-28)
Seven approved PRs waited to be merged, one after the other and about 30 minutes each. Each of them still counted as work in progress, so one agent worked although ten were allowed and about fifty tickets were ready.
**Rule:** a limit for agents counts only what needs an agent. When a queue has its own limit, count it separately.

### The agents waited for machines, not for tokens (2026-12-28)
Only 5% of the plan was used although ten agents were allowed. 22 jobs of CI waited for a machine: a PR with only text took 16.5 minutes, its longest job one minute. Every approved PR was tested again alone, and one more machine per PR only watched for its first failure.
**Rule:** before adding agents, measure where the work waits. A job that only watches must not exist once per PR.

### Text of any issue could stall the orchestrator (#401 review)
A regex that strips markup at the end of a line (``/[`*_]+$/``) tries again from every position, so its time grows with the square of the length: one line of 65,000 `*` took 4 s, three such issues over 30 s, and anybody can open an issue.
**Rule:** the orchestrator reads the text of every open issue, trusted or not. Limit the length before a `replace` or a regex with a repeated part before `$`, shorten what goes into the log and the summary, and test with a line of 65,000 characters.

### The PR description never got the measurement (#280 review)
A criterion asked for step times "in the PR description". Two runs put them into the result `summary`, but the orchestrator writes the summary into the body only when it opens the PR (`tools/orchestrator/finish.mjs`, `openPr`); for an open PR it replaces just the criteria table. The body kept its first text, and its proof cell claimed a table that was not there.
**Rule:** what must appear in an open PR's description goes into the proof of its criterion (the cell is one line: no pipes or line breaks needed), and a proof never claims text it cannot see in `gh pr view --json body`.

### The newest model was asked for, but an older one answered (2026-12-28)
The agents name their model without a version, which was meant to follow each new one. The program that knows what the name stands for was pinned with the action on 2026-12-12, so every run still used the older model.
**Rule:** when something should always be the newest, check in the records of the runs what was really used, not what was asked for.

### The repair of a red main waited for the PRs that waited for it (2026-12-28)
From 11:28 to 15:00 UTC nothing landed in a train. One line of a change failed the SonarQube gate, which reads such files only on `main`. Its repair ticket (#601) came after three hours and then could not start: as many approved PRs waited to be merged as agents may work, and they waited for a green `main`.
**Rule:** the repair of a red `main` starts before everything else and waits for no limit (`MAIN_REPAIR` in `decide.mjs`). When something stops all others, check that its own way out does not wait for them.

### Two tickets waited for each other (#196 and #280, 2026-12-27)
#196 was rejected eleven times for the total time of the checks, although its own jobs were fast enough: the rest belonged to #280. #280 could not start, because the PR of #196 changed the same files. Every review said "not blocked, #280 can still land".
**Rule:** a criterion that needs another open ticket is `blocked`. A ticket answers only for what its own change can reach.
The rule alone did not help: each agent sees only its own ticket, and the reviews kept saying the same thing in other words and numbers.
**Rule:** the orchestrator finds such circles and repeated rejections itself and hands them to the ticket writer (`tools/orchestrator/circles.mjs`, "Tickets that wait for each other" in `docs/agents/README.md`). Compare what rejections say without their numbers and commands; those change with every run even when the reason stays.

### Importing a script of the orchestrator ran it against GitHub (#216)
`node -e "import('./finish.mjs')"`, meant as a syntax check, ran the whole script with the token of the workspace: it tried to save a run record and to change labels of the ticket. Only the read-only token stopped it.
**Rule:** check the syntax of `prepare.mjs`, `finish.mjs` or `run.mjs` with `node --check`, and test their logic through the pure modules they import (`decide.mjs`, `run-result.mjs`, `design.mjs`).

### The read-only database user could still write (2026-12-26, [#234](https://github.com/UseYourActive/timetable-pilot/pull/234), found in review)
Through psql, the tool's text reached meta-commands (`\connect` to the owner, `\!`); with `-c` instead, a second statement after `SET transaction_read_only = off` wrote large objects and `ALTER ROLE … SET`. A read-only default and missing table rights do not make a role read-only.
**Rule:** send untrusted SQL as one statement of the extended protocol inside a `READ ONLY` transaction that is rolled back (`tools/database/wire.mjs`), and probe every way round it in the setup (`WRITE_PROBES`, `server.test.mjs`).

### One committed notes file stopped every agent (2026-12-26, [#150](https://github.com/UseYourActive/timetable-pilot/pull/150))
#148 committed `.agent/progress.md`. Git then refused to switch branches, so each run crashed before its agent started, and was started again at once: more than 900 times in four hours.
**Rule:** never use `git add -f`, and never commit `.agent/` or `.control/`. Whatever restarts work needs a growing pause and an alarm. Prevented by `branch.test.mjs` and `crash.test.mjs`.

### Red CodeQL checks were merged (2026-12-26)
CodeQL had marked #124, #125 and #130 as failed, but the merge looked only at `ci-ok` and the gate guard, and nobody read the page with the alerts.
**Rule:** a check that nothing waits for protects nothing. New checks go into `gateState` in `decide.mjs`, and findings on `main` need something that turns them into tickets. A ticket alone is not enough: #154, #155 and #156 were passed by other work, because the scheduler preferred agents of different kinds. One security ticket now goes first within its priority.

### The improvement loop never ran, and looked green (2026-12-26)
Improver, idea agent, docs-keeper and the weekly test-writer were started as `github-actions[bot]`, which the agent step refuses. The run still ended green, so nobody noticed.
**Rule:** start agents with the token of the App. A crashed run ends red (`finish.mjs`). After adding a role, look at its first run record. A crashed role counts as not run: the pulse tries it again after an hour (`pulse.mjs`).

### A test of the agents that tested nothing (2026-12-26)
Without the API key every example task scored 0 % before and after, and the report said "No task got worse".
**Rule:** a check that could not run says so. Zero results are an error, not a pass.

### A ticket that waited for its own PR ([#98](https://github.com/UseYourActive/timetable-pilot/issues/98))
A criterion needed a check that runs only on a PR, but the PR was opened only for finished work: 19 runs for nothing.
**Rule:** a run without progress opens the PR (`afterBuild`). Criteria must be provable before the PR, or say that the PR proves them.

### Alarms came too late (2026-12-26)
The only alarm for the owner waited for two days without a merge.
**Rule:** new automation needs an answer to "who notices within an hour when this stops?"

### A SonarQube criterion needs a PR that only `done: true` opens ([#134](https://github.com/UseYourActive/timetable-pilot/issues/134))
The criterion "the SonarQube tools show none of them on the PR" cannot be checked before the PR exists, and `finish.mjs` opens the PR only after `done: true`. Branches are not analysed on their own, only PRs and `main`.
**Rule:** once the fix and its test are done, return `done: true`. The proof is the query with the PR number, which the code reviewer runs after CI has analysed the PR.

### An interrupted run came back in the wrong role ([#92](https://github.com/UseYourActive/timetable-pilot/pull/92))
Ideas that stopped halfway would have been resumed by a backend developer.
**Rule:** the role of resumed work comes from its labels, in one function (`roleOf` in `decide.mjs`) with tests.

### Tickets without text ([backlog](https://github.com/UseYourActive/timetable-pilot/blob/main/tools/github/details.mjs))
The first tickets had a title and one sentence, so every agent had to guess.
**Rule:** a ticket has why, current state, scope, steps, tests and files. `tools/github` tests this for the prepared ones.

### An evaluation that contained its own answers ([#128](https://github.com/UseYourActive/timetable-pilot/pull/128))
The copy used to test an agent still knew the current `main`, with the real solution and the hidden tests.
**Rule:** remove every reference to newer history before testing an agent on an old task.

### Protecting the API broke the agents' timetable tool without a red check ([#231](https://github.com/UseYourActive/timetable-pilot/issues/231))
#26 made the REST API check bearer tokens and gave `setup.mjs` token files for curl, but `tools/timetable/server.mjs` still sent none. Every `plan_sample` answered `HTTP 401`, and its unit tests stayed green because the fake server ignored headers.
**Rule:** when access to the API changes, change the agent tools that call it in the same ticket and run their check against the running server (`node tools/timetable/sample-check.mjs`). Fakes of the API check the `authorization` header where the real server does.

### One ticket was reviewed seven times for a goal it could not reach (2026-12-26)
#99 asked for 5 minutes, and a comment allowed to stop earlier. Reviewers follow the criteria, not the comments, so builder and reviewers repeated the same round, and the PR kept six other tickets waiting.
**Rule:** an exception belongs in the criterion itself. A criterion must be reachable by its own ticket; the rest is another ticket.

### A ticket without labels that nobody would have started (#196)
A builder created it with a token that may only read. On a public repository GitHub allows that, but drops the labels without an error.
**Rule:** only the ticket writer creates tickets. Others return `followUps`.

### A schedule that never ran (2026-12-25, [#129](https://github.com/UseYourActive/timetable-pilot/pull/129))
The agents stopped at the limit of the plan, and nothing woke them, because no `schedule:` trigger of this repository had ever been started by GitHub.
**Rule:** do not rely on `schedule:`. Add regular work to `REGULAR` in `tools/orchestrator/pulse.mjs`. Before saying that something runs on its own, look at a run that started on its own.

### A reached limit looks like success (2026-12-25)
When the plan has no tokens left, the model step ends within a second and the workflow is green.
**Rule:** judge a run by its record on the branch `agent-runs` (`out-of-tokens`, `unfinished`, `done`), not by its colour.

## CI and outside services

### The plugins were there, but the JUnit provider of Surefire was not (2026-12-28, [#602](https://github.com/UseYourActive/timetable-pilot/issues/602))
On #571 (2026-12-28, run 52306556715) the `backend` job passed `maven-plugins.sh` and then failed on 429 for `surefire-junit-platform:3.7.0`, before the first test. Surefire picks its JUnit provider only while it runs tests, so `resolve-plugins` does not list it, and a cache saved by a job that runs no test (`e2e`, the mutation shards) lacks it ([#602](https://github.com/UseYourActive/timetable-pilot/issues/602)).
**Rule:** an artifact that a plugin chooses only while it runs is fetched explicitly too, with one `dependency:get -Dartifact` per Maven call: with two in one call the last option wins for both, and Maven still says BUILD SUCCESS.

### Testcontainers built an image in 28 s that Compose built in 3 s (2026-12-28, #432)
`TimetableServiceIT` built the server and export images with `ImageFromDockerfile`. Testcontainers sends the files through the Docker API to the old builder, without BuildKit and without the layers of Compose: 18 to 28 s for the server and 10 to 20 s for the export service in `container`, on the longest path of the job. #280 had assumed that Compose could reuse these layers.
**Rule:** before moving steps around, read the time stamps inside the longest step. An image that Compose builds too is built with `docker build`, from the same Dockerfile, so that both share their layers.

### One CI run is no median, and `main` does not show what a pull request waits for (2026-12-28, #432 review)
The first run of `container` took 3.65 min, the next three 4.35, 4.60 and 4.23: background work on the same 4 cores made the plugin step take 18 to 59 s instead of 10. The README named `backend` as the longest job from three runs on `main`, where the mutation shards had been left out.
**Rule:** a time target is met by the median of at least three CI runs, never by one or by an agent's runner. The longest job of a pull request is read from pull request runs in which every job ran. When steps overlap, compare each with its time alone: extra work on busy cores lengthens the longest path.

### The plugins were there, but the Quarkus build still downloaded (2026-12-28, [#418](https://github.com/UseYourActive/timetable-pilot/issues/418))
In the e2e matrix of PR #357 (runs 52240522655 and 52242186870) one job in ten passed `tools/ci/maven-plugins.sh` and then failed on HTTP 429 for `quarkus-rest-client-jackson-deployment:3.40.2.1`. The Quarkus build resolves the `*-deployment` artifacts only while it runs, no goal of the dependency plugin fetches them, and the job that had saved the cache builds neither export nor auth. The annotation processors of the compiler (Error Prone, NullAway) were missing in the same way.
**Rule:** a pre-fetch also resolves what the Quarkus build resolves (`*-deployment`), not only plugins. The script calls `go-offline` of the Quarkus plugin and gets every path of `annotationProcessorPaths` (tested in `tools/ci/ci.test.mjs`). Prove a pre-fetch with an empty `-Dmaven.repo.local` and an offline build (`./mvnw -o ... verify -DskipTests`).

### A shard went red before its first step, because an action could not be downloaded (2026-12-28, [#532](https://github.com/UseYourActive/timetable-pilot/issues/532), run 52297822935)
One of the fourteen mutation shards failed after five minutes in "Prepare all required actions": `codeload.github.com` timed out three times (100 s each) for `actions/setup-java`, so not one mutation ran, and `mutation` and `ci-ok` were red after it. The other thirteen got the same actions within three seconds in the same quarter of an hour.
**Rule:** for a red `mutation`, open the red `mutation-shard` job first. `Failed to download archive ... after 3 attempts` with no step after it is GitHub's network, no finding about the tests; a new commit runs it again, since agents cannot re-run jobs.

### The mutation score changed without a change of the code (2026-12-28, [#118](https://github.com/UseYourActive/timetable-pilot/issues/118), run 52314070642)
A branch with only thesis texts had 1312 to 1316 of 1651 planted faults detected from run to run; 1313 are 80 %, so `mutation` went red at random. PIT counts a fault as detected when the run of its tests exceeds the time limit, and on a slow runner that happened to seven faults that no test asserted.
**Rule:** when the score moves and the Java code did not, compare the `mutations.xml` of two runs (artifacts `mutation-report-*`) and look for faults that are `TIMED_OUT` in one and `SURVIVED` in the other; give each an assertion. Never just start CI again. The seven have one now.

### A listener of the runner on 127.0.0.2:443 stopped Caddy's wildcard publish (2026-12-28, [#416](https://github.com/UseYourActive/timetable-pilot/issues/416))
Some GitHub runners start an `outbound-proxy` on `127.0.0.2:443`. On Linux a wildcard bind (`0.0.0.0:443`, as Docker does for `"443:443"`) fails with `address already in use` while any socket listens on that port, even on another loopback address; `server-install.yml` went red at random.
**Rule:** never assume a port is free on a runner because nothing of ours uses it; in CI publish on the addresses the steps need (`TIMETABLE_LISTEN`, `TIMETABLE_LISTEN_2`) and leave the runner's own processes alone. `.github/scripts/caddy-ports-free.sh` fails only for real conflicts and names every holder; `caddy-ports-free.test.sh` tests it. A condition that only some runners have is reproduced in the job (a stand-in listener on `127.0.0.2:443`), so every run covers it.

### The Sonar step gave up while the job it waited for was still queued (2026-12-28, [#82](https://github.com/UseYourActive/timetable-pilot/issues/82), run 52212681132; [#327](https://github.com/UseYourActive/timetable-pilot/issues/327), run 52197712206)
The backend job waits for the artifacts of `frontend` and `backend-services` (`tools/ci/wait-artifact.sh`) under a step limit of 5 minutes, assuming they run next to it. The mutation shards took the runners first: on #82 both jobs started 15 minutes late, on #327 `backend-services` waited 18 minutes, so `backend` was red and Sonar never ran, while every check of the change passed.
**Rule:** a red `backend` whose failed step is "Client coverage ... uploaded (#196)" without the script's own `::error::` line is a runner queue, no fault of the change: compare the `started_at` of `frontend` and `backend-services` with the step's end before touching code, then start CI again with a new commit. Since #388 the wait names the queue itself (next lesson).
**Rule:** a step that waits for another job gets no timeout shorter than that job's queue time plus run time. Let the wait stop once the other job has ended, and let a budget of its own end a hang (#388).

### A wait without a budget of its own cannot say what it waited for (2026-12-28, [#388](https://github.com/UseYourActive/timetable-pilot/issues/388))
The step limit of 5 minutes counted the time that another job queued for a runner (runs 52206713764 and 52212681132) and cancelled the wait without a reason. Taking the limit away (#327) let the wait go on, but a long queue would then have ended with the cancelled job, again without a reason.
**Rule:** a wait for another job of the run has its own budget, larger than any queue it may meet and smaller than the limit of its step, and says whether the other job is queued or running. `tools/ci/wait-artifact.sh` logs `is still queued` once a minute and fails after `BUDGET` (1200 s) with the job and its status. When that error says `queued`, no runner was free: leave the code alone and start CI again with a new commit. `tools/ci/ci.test.mjs` keeps the step limit above the budget.

### The plugin pre-fetch outlasted its job and the shard was cancelled without a reason (2026-12-28, [#292](https://github.com/UseYourActive/timetable-pilot/issues/292))
On run 52058397999 (PR of #259) the `datasets-rest` shard met HTTP 429 for `maven-dependency-plugin:3.8.1` at about 04:52, 04:59 and 05:07 and was cancelled at 30 minutes, still in `tools/ci/maven-plugins.sh`: the script counted tries, not time, and each try spent about seven minutes in Maven's own retries. A cancelled job shows no cause and agents cannot re-run it.
**Rule:** a step that waits for an outside service has a time budget below its job's limit. The script now stops after `MAVEN_BUDGET` (1200 s) with "could not be resolved within 1200 s", and `tools/ci/ci.test.mjs` checks that every job that runs it has `timeout-minutes` of at least budget / 60 + 10.
On PR #280 (run 52251120648) the test of that budget failed once: the first try started in the same millisecond as the script, so the time left equalled the whole budget, the comparison `left < try` was false, and the try that the budget ended was taken for an ordinary timeout and tried again. A boundary compared with `<` instead of `<=` hides until the clock does not move; the script compares with `-le` now, and a test with a stopped `date` repeats the case every time.

### A cache key that ignored what the jobs fetch (2026-12-28, [#304](https://github.com/UseYourActive/timetable-pilot/issues/304))
On 2026-12-27 four branches (PR 267, #114, #259, #31) each lost a job that was cancelled at 30 minutes inside `tools/ci/maven-plugins.sh`, always on HTTP 429 for `maven-dependency-plugin:3.8.1`; run 52206713764 (PR #212) showed it again on 2026-12-28. The cause was the key, not Central alone: setup-java keyed the cache on the hash of the `pom.xml` files only and never replaces an entry whose key exists, so main's entries (`setup-java-Linux-x64-maven-c5604f4a…` and `…-8e216b40…`) were saved on 2026-12-26, before the script existed, and every job of every PR downloaded that plugin again.
**Rule:** a cache key covers every file that decides what goes into the cache, not only the build files. Every job of `ci.yml` with `cache: maven` (`backend`, `container`, `mutation-shard` and, since #357, `e2e`) lists `**/pom.xml` and `tools/ci/maven-plugins.sh` in `cache-dependency-path` (tested in `tools/ci/ci.test.mjs`); a new file that decides what is fetched joins that list.

### `npx` in a workflow failed the SonarQube security gate ([#50](https://github.com/UseYourActive/timetable-pilot/issues/50))
`npx playwright install --with-deps chromium` in `ci.yml` raised githubactions:S6505 ("npx can install packages on demand") and S8543 (no exact version), and the security rating of the PR dropped to C.
**Rule:** in a workflow, run a tool of the lock file through an npm script (`npm run e2e:browser`), never through `npx`; a tool outside it gets a small `package.json` and lock file of its own and `npm ci --prefix <dir> --ignore-scripts` (as `tools/agent-eval/cli`), because Scorecard reports `npm install -g <name>@<version>` as not pinned by hash (#466).

### A green PR turned `main` red, because the quality gate had not run on it (2026-12-28, [#601](https://github.com/UseYourActive/timetable-pilot/issues/601))
PR #485 added `curl -fsSL` to `.github/actions/agent/action.yml`. A PR that changes only `.github/` (without `ci.yml`), docs or tools leaves out the `backend` job (`tools/ci/paths.mjs`), and with it the SonarQube gate, which does read `.github/`. On `main` everything runs: githubactions:S6506 (a redirect may leave HTTPS) lowered the security rating of the new code to C, and every run on `main` failed until the line was fixed, whatever the newer commits changed.
**Rule:** a `curl` that follows redirects gets `--proto '=https'`; `tools/github/workflows.test.mjs` checks all of `.github/` in the `tools` job, which runs on every PR. When the gate fails on `main`, ask it for its failed condition and the open findings first: the newest commit is often not the one that caused it.

### A check before a read, and one pass of a tag pattern (2026-12-28, [#346](https://github.com/UseYourActive/timetable-pilot/pull/346), [#100](https://github.com/UseYourActive/timetable-pilot/issues/100), CodeQL)
CodeQL flagged `existsSync`/`statSync` followed by `readFileSync` of the same path in `tools/ci/unreliable.mjs` and in the link checker as a file system race (js/file-system-race): the file may change between the check and the read. The link checker also removed `<…>` from headings with one `replace`, which leaves `<script>` out of `<<b>script>`.
**Rule:** do not check a path before reading it; list folders with `readdirSync(path, { withFileTypes: true })`, read, and treat a failed read as "not there". For a check alone, one `statSync(path, { throwIfNoEntry: false })`.
**Rule:** strip a pattern until the text no longer changes.

### A budget on the wall clock got an extra try (2026-12-28, [#439](https://github.com/UseYourActive/timetable-pilot/issues/439), [#411](https://github.com/UseYourActive/timetable-pilot/issues/411))
`tools/ci/maven-plugins.sh` measured its budget with `date +%s%3N`. On runs 52235275783 and 52250229034 the wall clock of the fresh runner went back about 0.7-0.9 s while `timeout` ended try 1, so the script still saw budget left and started try 2; the test `a try that outlasts the budget is ended ...` failed and passed on the same commit.
**Rule:** a time budget that is compared with what `timeout` or `sleep` do is measured on a monotonic clock (`/proc/uptime` in bash, `performance.now()` or `process.hrtime` in Node), never on the wall clock. A test of such a budget puts a fake `date` that steps back first on `PATH`.
The older test with a stopped `date` stayed green after the change but proved nothing any more, because the script no longer called `date`.
**Rule:** when code reads another clock (or another source), look for the tests that fake the old one, and show with a planted fault that they still fail.

### A new CI job not listed in `CI_JOBS` (2026-12-28, [#317](https://github.com/UseYourActive/timetable-pilot/issues/317), tools check)
The job `alerts` was added to the `needs` of `ci-ok`, but not to `CI_JOBS` in `tools/orchestrator/decide.mjs`, and `checks-watch.test.mjs` failed.
**Rule:** a job added to `ci-ok` also goes into `CI_JOBS`.

### Ten copies of a job at once met HTTP 429, not a test failure (#82, runs 52240522655 and 52242186870)
To show "ten green in a row", the e2e job ran as a matrix of ten attempts on one commit. With all ten at once (and again with `max-parallel: 4`) one attempt failed in "Build the modules" on HTTP 429 from Maven Central for a Quarkus deployment pom; its tests never ran. With `max-parallel: 2` (run 52244400118) all ten passed, 3 min 2 s to 4 min 24 s each.
**Rule:** a temporary repeat matrix of a job that builds with Maven runs with `fail-fast: false` and `max-parallel: 2`, and is reverted only after every attempt has finished (a new push cancels the run).

### SonarCloud refused the report, not the code (#304, run 52251662879)
The backend job of #304 failed although `verify` ended with BUILD SUCCESS: the Sonar step analysed everything and then logged `Failed to upload report - HTTP code 502`. The change touched only `ci.yml`, a test and docs; every other job passed.
**Rule:** before touching code for a red `backend` job, read the end of its log. A 5xx from SonarCloud after a successful build is an outage, not a finding; a new commit runs the check again, since agents cannot re-run jobs.
On the next commit (run 52255241753) `backend` passed and `container` failed instead: `TimetableServiceIT.initializationError`, because Docker Hub answered `Status 403: ... Request blocked` for `testcontainers/ryuk:0.14.0`. The same job had passed on the commit before, with the same files. A 403 or 429 from a registry in a Testcontainers start is the runner's address, not the test.
The commit after that failed `tools` for a real reason: CI tests the merge with `main`, and `main` had meanwhile gained the `e2e` job (#357) with `cache: maven` in flow style and no `cache-dependency-path`; the new test named it. A test over a list of jobs guards the jobs that come later too, so merge `main` before reading such a failure as flaky.

### Two thirds of the machine time repeated known results (2026-12-28)
The mutation tests ran for every commit whose files could not be proven unrelated, such as `.gitignore` or any line of `ci.yml`, and again on `main` for the code that had just passed.
**Rule:** a slow check whose result depends only on files is remembered by a fingerprint of those files. Unknown files count as read.

### A harmless `|| true` in ci.yml failed the gate guard (2026-12-27, [#196](https://github.com/UseYourActive/timetable-pilot/issues/196))
A background pre-pull of the Keycloak image was written `(docker pull ... || true) &`. The gate guard (`tools/guard/guard.mjs`) counts every `|| true`, `continue-on-error: true` and `if: false` in `ci.yml` and fails when there are more than on `main`, whatever the step does.
**Rule:** never write those three in `ci.yml`. A job started with `&` already cannot fail its step; a step whose failure must not count gets its exit code written down and judged later. Check with the guard function on the diff before you push.

### The caches filled up with CodeQL bases and closed pull requests (2026-12-27, [#328](https://github.com/UseYourActive/timetable-pilot/issues/328))
GitHub removes the oldest caches above 10 GB, and the oldest can be the Maven cache of `main`; jobs then download from Central and meet HTTP 429. On 2026-12-27 there were 159 caches with 10.6 GB: 119 were CodeQL overlay bases of `main` (5.6 GB, one per commit and language, read only by the run that made them), 9 old Maven and 4 old npm generations of `main`, and 27 caches of pull requests merged long before. Removing by key alone would have been wrong: `main` holds several npm and Maven caches at once (one per lock file, and the agent runs start on `main` with the poms of their branch), and each still in use looks like an "old generation".
**Rule:** `caches.yml` (`tools/orchestrator/caches.mjs`) removes the caches of closed pull requests when one closes and at least every hour from the pulse, and on `main` an older cache of the same purpose once nothing read it since the newest appeared (two hours of grace) or for a day; the newest of each purpose always stays (tested against the recorded list). Pull requests only read the PlantUML cache. The total is in the summary of each run. Deleting needs `actions: write`: `caches.yml` takes it from a narrow token of the agent App (#465); the read-only token of the agents gets HTTP 403.

### Two scanners and one PR: a comment filter and a checkout of main (2026-12-27, [#346](https://github.com/UseYourActive/timetable-pilot/pull/346))
CodeQL flagged `xml.replace(/<!--[\s\S]*?-->/g, '')` as an incomplete sanitization: from `<!<!---->--` it leaves `<!--`. SonarQube failed the gate on `actions/checkout` with `ref: main` in a `workflow_run` workflow (githubactions:S7631), although no code of the fork ran; it cannot see the ref.
**Rule:** remove markup with a left-to-right scan that leaves a separator, not a regex `replace`. A `workflow_run` workflow fetches `main` with plain git (`git fetch --depth 1 ... main; git checkout FETCH_HEAD`, as in `orchestrator.yml`), never with `actions/checkout`.

### A half Maven cache that made every mutation shard download (2026-12-26, [#170](https://github.com/UseYourActive/timetable-pilot/issues/170); later [#254](https://github.com/UseYourActive/timetable-pilot/issues/254), [#314](https://github.com/UseYourActive/timetable-pilot/issues/314), [#423](https://github.com/UseYourActive/timetable-pilot/issues/423))
GitHub prefers a PR's cache over main's, and the first job to finish saves it. Jobs that build only a part (`server-install.yml` with `package`, `backend-services` on #314, an agent's workspace on `main`, #254) saved `~/.m2` without the plugins or poms the mutation shards need, so all shards asked Central at once and met HTTP 429. `-ntp` hides such downloads in the shards that pass.
`tools/ci/maven-plugins.sh` now fetches the plugins first, with waits, and names them with full coordinates (`group:artifact:version:goal`): the bare prefix `dependency:` reads the metadata of every group from Central. Central can still refuse one runner for 30 minutes while the other shards pass with the same cache (#114, #259, #196, #31): look at the other jobs of the run and the end of the log before touching code, cache or script, then start CI again with a new commit, since agents cannot re-run jobs or delete caches.
**Rule:** when a failure repeats, find out what a cache hit restored. A job that runs `package` only restores the Maven cache and never saves it (`actions/cache/restore`), also in workflows started by `workflow_dispatch` or `schedule`, which save to main's cache; `.mvn/maven.config` retries a rate limit 8 times. Prevented by `tools/github/workflows.test.mjs`.
**Rule:** only a job that verifies `timetable-app` saves the Maven cache; `backend-services` restores only (tested in `tools/github/workflows.test.mjs`). Run `gh cache list --key <key>` and look for "Cache saved with the key" in the logs to see who saved it.
**Rule:** a plugin dependency declared in the pom is fetched by the pre-fetch explicitly (`dependency:get` in `tools/ci/maven-plugins.sh`, tested in `tools/ci/ci.test.mjs`); a step that passed the pre-fetch and still met 429 names an artifact the pre-fetch missed.

### A re-run that could never succeed (2026-12-26, [#224](https://github.com/UseYourActive/timetable-pilot/issues/224))
"Docs site" failed once on a passing Pages error. The automatic re-run of the failed job (`unstick.mjs`) uploaded a second artifact named `github-pages` into the same run, and `deploy-pages` refuses two artifacts of one name, so the re-run failed for certain.
**Rule:** a job that may be re-run must not depend on being the first attempt: name artifacts per attempt (`${{ github.run_attempt }}`). Prevented by `tools/github/workflows.test.mjs`, which the quick check runs for every changed workflow.

### SonarQube did not find the project ([#91](https://github.com/UseYourActive/timetable-pilot/pull/91))
"Maven session does not declare a top level project": the analysis ran with `-pl` but without the root project.
**Rule:** keep `.` in the `-pl` list of the analysis.

### Changing the gate guard blocks its own PR ([#75](https://github.com/UseYourActive/timetable-pilot/pull/75))
The guard always runs the version on `main`, so a dependency update of its action could never pass.
**Rule:** `gate-guard.yml` uses no actions, only plain Git.

### A check that runs only at night finds things too late ([#141](https://github.com/UseYourActive/timetable-pilot/pull/141))
The mutation score fell below 80 % through several merged PRs, and only the nightly run noticed.
**Rule:** a threshold that matters is checked on the PR that can break it.

### A rate limit of Maven Central turned a PR red (#231)
The `tools` job downloads the PlantUML jar for `tools/thesis/diagrams.test.mjs`. Maven Central answered `429` once, and a ticket that never touched the thesis failed. Four tries within 7 s were still not enough on #170.
**Rule:** a tool that downloads from the network tries again on `429`, `5xx` and lost connections, with growing waits (`download` in `tools/thesis/diagrams.mjs`), and a test proves it with a stand-in `fetch`. Keep a downloaded tool in the Actions cache (`tools/thesis/.cache` in the `tools` and `thesis` jobs of `ci.yml`), so Maven Central is asked once per version, and spread the tries over half a minute (six tries, 1 to 16 s).
The Maven wrapper has the same weakness: it fetches Maven itself into `~/.m2/wrapper` (in no cache) and stops after 3 tries in 3 s, which failed the `install` job of #170. That job now runs `./mvnw -v` first with waits of 15, 45 and 90 s.
On run 52321560554 (`backend-services`, PR #491) the same 429 passed `tools/ci/maven-plugins.sh`: it searched the log for the words of Maven (`[ERROR]`, `Could not transfer`), but the wrapper writes `Error: Failed to download ...` and `Failed to install the Maven distribution`. The script ended with exit code 0 and an empty reason, and the next step failed (#635).
**Rule:** a script that decides by the text of a log knows the words of every program that can fail in it, here the wrapper as well as Maven, and its tests use the exact lines of each.

## Data and domain

### Rules that were wider than the real ones ([9db26f8](https://github.com/UseYourActive/timetable-pilot/commit/9db26f8), [8886656](https://github.com/UseYourActive/timetable-pilot/commit/8886656))
3-hour classes were allowed for every maritime specialty instead of only Корабоводене, and the last year had 15 weeks instead of 10.
**Rule:** ask or look up for whom a rule holds, and make the list configurable.

### Whole-university data showed what the sample hid ([ed60edf](https://github.com/UseYourActive/timetable-pilot/commit/ed60edf))
One-off absences of a teacher blocked the whole week, and borrowed classes were limited by number instead of hours.
**Rule:** test import and rules with `data/umo` too, not only with `data/ai-sit.json`.

### Reading the official sheets wrongly
"(нечетна седмица - 1-9 с.)" has parity and weeks in one bracket, and "л. УЕЕС" is a lecture although "У" follows.
**Rule:** new spellings get a test with the original text before the parser changes.

### "There is no exam data" was wrong
The official exam schedules were public all the time.
**Rule:** search `data/`, `docs/reference/` and umo.tu-varna.bg before saying that something is missing. Real gaps go to `docs/open-questions.md`.

### Too many hard rules
Rules R7 and R8 were hard, but the official timetables break them.
**Rule:** check a new hard rule against the official timetables first (`docs/reference/umo-findings.md`).

## Planning

### An ended run still answered with its live solution ([#423](https://github.com/UseYourActive/timetable-pilot/issues/423))
`TimetableService.finish` stores the end of a run and only then drops the live best solution. A read in between saw status SOLVED but got the live solution with its score; under the slow coverage run of PIT the test hit that window and the mutation shard stopped with "tests did not pass without mutation".
**Rule:** a read that depends on the end of a run asks the stored status first and uses the live solution only while the run is solving. Test such a window through the `onFinish` hook of the in-memory store, not by timing.

### The first placement did not finish ([8eef2d8](https://github.com/UseYourActive/timetable-pilot/commit/8eef2d8))
With free rooms, every pair of time and room was tried for each class. For 2,440 classes that took more than 10 minutes.
**Rule:** place the time first, then the room (`solverConfig.xml`). Try changes to the solver on the whole university.

### Rules were blind during the first placement ([0205eb8](https://github.com/UseYourActive/timetable-pilot/commit/0205eb8))
`forEach(Lesson.class)` skips classes without a room, so clashes were seen only after the times were fixed.
**Rule:** rules about time start from classes that have a time (`SharedStreams`), also without a room.

### Timefold 2 was more tempting than it is (ADR 0001)
In 2.x the explanation of violated rules is part of the paid edition, and the application needs it.
**Rule:** before a major update, check whether the features we use are still free.

### A rule that joins a problem fact is silent without it ([#21](https://github.com/UseYourActive/timetable-pilot/issues/21))
R6 now joins `DailyHoursLimits`. A ConstraintVerifier test that gives only lessons gets no match at all, so
`penalizesBy(0)` passes whatever the rule does, and a solution without the fact loses the rule.
**Rule:** `Timetable` always holds the fact (the default when nothing is set), and every test of such a rule gives
the fact explicitly, as the R6 and R9 tests in `PlanningRulesTest` do.

## Application

### A green build that ran no test (2026-12-29, [#715](https://github.com/UseYourActive/timetable-pilot/issues/715))
Two playbooks ran a component test with `-Pfast -Dtest=SettingsResourceTest`. The profile leaves out `@Tag("component")` even when `-Dtest` names the class, Maven still says `BUILD SUCCESS`, and `-q` hid the line `Tests run: 0`. The quick check listed such classes as if they had passed.
**Rule:** a green build with `-Dtest` proves nothing until `Tests run:` is above 0 for the class you named: run component tests without `-Pfast` and without `-q`. `tools/docs/playbooks.test.mjs` refuses such a command in a playbook, and the quick check names component tests as left to CI.

### Back changed the address but not the tab, only in Chrome (2026-12-29, [#568](https://github.com/UseYourActive/timetable-pilot/issues/568))
The client followed the address with `hashchange`. Chrome sends none when two entries of the history differ in the query string as well as in the hash (`#import` and `?course=2#search`); jsdom does, so the tests were green.
**Rule:** follow the history with `popstate`, and try back and forward in a real browser, also between entries with different filters. The test "follows back and forward between entries that also differ in the filters" covers it.

### Weekly classes got the hours of the part-time grid ([#553](https://github.com/UseYourActive/timetable-pilot/issues/553), found with real answers)
The contract says that `date` is absent for a weekly class, but the server writes `"date": null`. A check `date !== undefined` took every weekly class for a dated one, and the tests passed because their data left the field out.
**Rule:** test an optional field of an answer for a value (`!!date`, `?? undefined`), not for `undefined`, give a test the `null` too, and look at a new view once with an answer of the real server.

### A page asked for everything twice, and its test failed at random (#559, run 52407100664)
Two tests that hold an answer back failed only on a busy runner. 300 ms after opening, the search field of `TimetablesPage` stored an equal but new `query` object, so the page read the sheets again and dropped the answer that the test was holding.
**Rule:** an update of a state that effects depend on returns the same object when nothing changed. When a held answer is never shown, count the requests before making a wait longer. The test 'reads the sheets once when the page opens' covers it.

### The page jumped when a result went away ([#552](https://github.com/UseYourActive/timetable-pilot/issues/552), found by the UI test)
A filter or a failed lookup after a found timetable removed the result, the page became shorter than its scroll position, and the browser moved it. The browser tests tried both only on a fresh page, and the case "after a lookup" ran only in jsdom, which has no layout. The repair held the page only when the result went away: a second failed lookup in a row still moved it, because the old message was cleared before the request.
**Rule:** test "the page does not move" in a real browser, scrolled down, while the answer loads and after it, and from every state that the feature itself leaves behind: a result and an error message. Hold the height before the first thing that is removed.

### Two saves at once stored both lists (2026-12-28, [#536](https://github.com/UseYourActive/timetable-pilot/issues/536), found in review)
`CalendarStore.replace` deleted all rows and inserted the new ones. In PostgreSQL the delete of a second transaction does not see rows that the first inserts meanwhile, so both lists stayed, and every later read refused the overlapping days with 400. Tables with a primary key answered 500 instead.
**Rule:** delete and insert, or read and then insert, is not safe for two transactions at once: take `SaveLock` first, and save what belongs together in one transaction. Test it with two threads (`SimultaneousSaves`).

### The client answered 502 after Compose recreated the server (2026-12-28, #315)
The monitoring smoke started the stack a second time with `TRACING_OFF=false`. Compose recreated `server`, `auth` and `export` with the new setting, but left `client` running; its nginx had looked up `server` once at start and sent the first request to the old address (`connect() failed (111)`, 502).
**Rule:** a service that keeps the address of another (nginx `proxy_pass` with a fixed host) has `restart: true` on that `depends_on`, so Compose restarts it whenever it recreates the other.

### A restore ended with "runs" and nobody could log in (2026-12-28, #118)
`deploy/restore.sh` stops `server` and `auth`; on the next `up` the two containers can swap addresses. Compose does not recreate them, so `restart: true` does not restart the client, and its nginx keeps the old addresses: `/auth/login` and `/api` answered 404. The health check of `update.sh` passed, because the auth service answers `/q/health/ready` too.
**Rule:** after stopping and starting `server` or `auth`, restart the client and check a login, not only a health address that more than one service answers.
Since #605 `deploy/update.sh` restarts the client itself after every `up`, and its health check asks one address of each service that the other answers with 404.

### A trace id from Tempo found no log lines one time in sixteen (2026-12-28, #315)
The search API of Tempo returned the id `aee5f4d9…` with 31 characters: it leaves out leading zeros. The log lines in Loki carry all 32 hex characters (`0aee5f4d…`), so the exact match found nothing. Locally the id had no leading zero, and the smoke check passed.
**Rule:** a trace id taken from Tempo is padded to 32 characters with zeros before it is compared with or searched for anywhere else.

### One class copied into three services failed the quality gate (2026-12-28, #314)
`RequestNumber` and `RequestNumberFilter` were copied into `timetable-app`, `timetable-export` and `timetable-auth`, because no module was shared by all three. All tests passed, but SonarCloud measured 26 % duplicated new lines against a limit of 3 %.
**Rule:** code that more than one service needs goes into a plain library module (like `timetable-render`, `timetable-requests`), with `META-INF/beans.xml` when it holds a bean. Never copy it, and never exclude it from the duplication check.

### A browser test compared the final score with the rules of the score before (2026-12-29, PR #765, run 52445688171)
Since #560 the page keeps the broken rules of the last score until the answer for a new one comes. `main-path.e2e.ts` read the rules once, right after "Готов" appeared, while that answer was 292 ms away: -33 instead of -31. The page was right a moment later, and `main` was green only by luck.
**Rule:** text read with `allTextContents()` or `textContent()` does not wait. When the page may still show an earlier answer, compare it inside `expect.poll`. To repeat such a race, let a proxy delay the last answer.

### An effect asserted right after the text appeared failed now and then (#620, run 52325618448)
A test of `ExamsPage` waited for an error with `findByText` and then asserted at once that the page had scrolled to it. The scroll happens in an effect, which React may run after the text is already in the page. The PR did not touch the client; next to other work on the machine 7 of 750 repeats failed, alone none of 200. The same race came back in `AvailabilityPage.test.tsx`, where an effect takes back the `beforeunload` question after a save (#494, run 52442913782): 2 of 150 repeats failed under load.
**Rule:** what an effect does (scroll, focus, a call) is asserted inside `waitFor`, also after a `findBy…`. A failure that comes and goes is repeated under load before and after the repair.

### An effect on mount took back the first click (#331, run 52321560554)
`useShowMore` set the number of rows back in an effect on its key. The effect also ran after the first drawing, so on a busy runner a click on „Покажи още“ came before it and was lost: `ImportPage.test.tsx` failed once, and a quick user would have lost the click too.
**Rule:** state that starts again with a new key is compared and set while rendering (`ShowMore.tsx`), not in an effect. When a test fails only now and then, look for the race in the component before you change the test; a click in a `useLayoutEffect` repeats it every time (`ShowMore.test.tsx`).

### Ten speed runs measured one page load (#50)
The Q005 browser check called `page.goto('/#timetables')` once per run. From the second call on the address differed only in the hash, so the page was not loaded again and all ten runs returned the same 196 ms.
**Rule:** a measurement that repeats a page load starts each run from a new document (`about:blank` first, or `page.reload()`), and a spread of exactly zero is read as a broken measurement, not as a fast page.

### A shell script ended silently under pipefail ([#353](https://github.com/UseYourActive/timetable-pilot/issues/353), server-install.yml)
`deploy/sample.sh` read its state with `sed … file | tail` in `x="$(state …)"`. On a new installation the file did not exist, so with `set -euo pipefail` the assignment failed and the script ended before it imported or logged anything. The same call inside `[ "$(state …)" = yes ]` survived, which hid the bug.
**Rule:** a helper used in command substitutions never fails for an expected case (missing file, no match), and a script that must say what is missing has an `ERR` trap that names the line.

### A second Docker daemon removed the network of the first (2026-12-29, [#474](https://github.com/UseYourActive/timetable-pilot/issues/474))
To test `daemon.json` without restarting Docker, a second `dockerd` ran with its own data directory and `--bridge=none`. That option deletes the interface `docker0`, which both daemons share: the workspace database lost its connection and no container could start. Creating `docker0` again with its old address and attaching the container's interface repaired it.
**Rule:** never start a second `dockerd` in the network of the machine; give it a network namespace of its own (`unshare --net`), or leave the test to `server-install.yml`.

### A fixed list of services missed the one `main` had just gained ([#318](https://github.com/UseYourActive/timetable-pilot/issues/318), found in review)
`deploy/update.sh` removed the monitoring by five names, and `server-install.yml` looked for the same five. Meanwhile #315 added Tempo to the profile on `main`: the merge was clean, CI was green, and switching the monitoring off left Tempo running, with a volume without a limit.
**Rule:** read the members of a Compose profile from `docker compose config`, never from a list, and let the check fail for a member it does not know. Test a switch on a running installation, not only on an empty one.

### Nobody could import through the client container (#82)
The client's nginx passed `Host $host` (no port) and `X-Forwarded-Proto`, so the server, which trusts forwarded headers, rebuilt the origin as `http://localhost` and refused every browser POST from `http://localhost:8088` with "403 CORS Rejected - Invalid origin". The smoke checks use curl, which sends no `Origin`, and the client's unit tests mock the server, so only a browser against the containers saw it.
**Rule:** a proxy in front of the server passes `Host $http_host` and `X-Forwarded-Port`; a change of the proxy or of the CORS settings is checked by the browser tests (`npm run e2e:stack` in `frontend`, CI job `e2e`), not by curl alone.

### axe measured a button in the middle of its colour fade (#82, run 52233237497)
On Настройки the button „Запази“ turns enabled once the date has loaded, and MUI fades its background and text colours for 250 ms. The accessibility test waited only for the loading bars to go, so axe sometimes read #cbcfd6 on #536788 (3.66:1) and reported a contrast problem that the finished page does not have.
**Rule:** before an axe scan, wait for the data and also until every finite animation has ended (`document.getAnimations()`, leaving out endless ones). Never wait a fixed time.

### An effect in one line crashed the page only in the real browser (#218 review)
`useEffect(() => ref.current?.scrollIntoView(...), [])` passed its test, because jsdom has no `scrollIntoView`. The Chromium of Playwright returns a value from it, React took that for a cleanup function, and the page went blank with `destroy is not a function`.
**Rule:** an effect that calls a browser function has braces and returns nothing, and the mock of such a function returns what the browser returns. Look at a new effect once in the real browser.

### A solver test with a quality bound failed when it ran concurrently (2026-12-27, #196)
`ReSolveTest.without_changes_solving_again_moves_almost_nothing` ran with `@Execution(CONCURRENT)` next to the Quarkus tests. Its first solve has only 3 s, and under that CPU load it stopped short of its best, so the second solve improved it and moved 3 of 30 classes where at most 1 is allowed (run 52083901760).
**Rule:** run a solver test concurrently only when its asserts hold for any feasible result (feasibility, pinned places). A test that bounds how good a time-limited solve gets stays serial; never loosen the bound instead.

### Client tests passed alone and failed next to the Maven build (2026-12-27, #196)
While the backend job ran `npm run coverage` in the background during `mvn verify` (it has since moved to the `frontend` job), two client tests failed there while the `frontend` job passed the same code: a `findByText` gave up after the default 1 s, and `getByLabelText` after a chosen option also found the closing menu, which keeps `aria-labelledby` until its transition ends.
**Rule:** client tests must not depend on the speed of the runner: `src/setupTests.ts` sets `asyncUtilTimeout` to 5 s, `vite.config.ts` sets `testTimeout` to 30 s (a whole test in AvailabilityPage once took longer than the default 5 s there), and after choosing in a select, query it with `getByRole('combobox', { name })`, not by its label.

### A test asserted the order of a `Set` (2026-12-27, [#47](https://github.com/UseYourActive/timetable-pilot/issues/47), [#183](https://github.com/UseYourActive/timetable-pilot/issues/183), [#248](https://github.com/UseYourActive/timetable-pilot/pull/248))
`SettingsStoreTest` checked `PartTimePeriod.holidays()` with `containsExactly`, but the record copies it with `Set.copyOf`, whose iteration order changes from JVM to JVM. Main passed and a branch with the same code failed (seen on #170); main itself also passed once and failed once.
**Rule:** assert a `Set` with `containsExactlyInAnyOrder` (or `isEqualTo(Set.of(...))`); use `containsExactly` only for lists or sorted sets whose order is part of the rule. When order matters, return a `List` or `SortedSet` instead.

### A `fireEvent` inside `waitFor` failed the quality gate (#228)
A page test opened a select and pressed Escape inside a `waitFor` callback, so the retries clicked again and again. SonarCloud (`typescript:S8985`, "side effects within `waitFor`") rated reliability C and the backend job failed, although all tests passed.
**Rule:** do the clicks before `waitFor` and only read and assert inside it; open a list once, wait for its options, then close it.

### A port scan that could not see Docker, and a proxy that hid every visitor (#170 review)
`nmap -Pn -p-` (a SYN scan) of the host's own address bypasses Docker's port forwarding: it found only 22 although the proxy published 80 and 443, so it would have passed with a database published too. Putting Caddy in front of the client's nginx made `$remote_addr` the proxy's address for everybody, so the failed-login limit per address became one counter that any visitor could fill.
**Rule:** scan with `nmap -sT` and assert the exact list of open ports, including the ones that must be open. A new proxy in front of another one passes the visitor's address on (`set_real_ip_from` only for the proxy's network), and a test proves one visitor cannot block another.

### A clean merge from main did not compile (#21)
The branch added a constructor argument to `DatasetService`; main had meanwhile added a test subclass that called the old constructor. Git merged both without a conflict, and backend, container and mutation all failed at test compilation.
**Rule:** after merging main into a branch that changes a constructor, run `node tools/workspace/check.mjs` (or test-compile) before committing the merge.
On #114 (2026-12-27) main brought new operations in `openapi.yaml`; `check.mjs` compiled `timetable-app` against the `timetable-api` jar that setup had installed before the merge and reported "method does not override" for code that was fine, because the contract is not a changed file of the branch. After a merge that touches `timetable-api`, run `./mvnw -B -ntp -q -o -Pfast -pl timetable-api install -DskipTests` before `check.mjs`.

### The login limit could be bypassed ([#149](https://github.com/UseYourActive/timetable-pilot/pull/149), found in review)
The proxy kept the `X-Forwarded-For` header of the browser, and the service trusted its first entry. A new invented address per request made the limit useless.
**Rule:** the outer proxy overwrites this header, and a service trusts it only from that proxy.

### One failing exporter could stop the others ([#142](https://github.com/UseYourActive/timetable-pilot/pull/142), found in review)
All exporters shared one database transaction. Catching the exception does not save a transaction that is already marked to fail.
**Rule:** independent work gets its own transaction, and the test lets a database call fail, not only the code.

### Dated classes under the headings of the weekly sheet ([#148](https://github.com/UseYourActive/timetable-pilot/pull/148), found in review)
Part-time classes have other hours and another break, but the sheet kept the weekly columns.
**Rule:** a new kind of timetable is compared with its own official sheet, on a screen, not only in tests.

### A CSV endpoint answered 415 instead of 401 (#42)
`AccessTest` sends every endpoint a JSON body. The CSV import refused it with `415` before the role check ran, so the test saw no `401`.
**Rule:** an access test sends each operation the media type its contract consumes; otherwise it tests the content negotiation, not the rule.

### The timetable view froze on real data
18,600 styled components were drawn at once; the small sample hid it.
**Rule:** try screens with the whole-university dataset. Large tables use plain cells and pages (Q005).

### The client image missed a new contract (#27, container check)
`frontend/Dockerfile` copied `auth.yaml`, but the root `.dockerignore` lets only listed files into the build context, so the copy failed in CI while local `npm run gen` worked.
**Rule:** a new file the client image reads is also listed in `.dockerignore`; try `docker build -f frontend/Dockerfile .` before pushing.

### A test helper named like a test class ([#133](https://github.com/UseYourActive/timetable-pilot/issues/133))
`RuleUnderTest` held no tests, but its name ends in `Test`, so SonarQube (`java:S2187`) reported it as a test class with no tests, at BLOCKER level.
**Rule:** helpers under `src/test` do not start or end with `Test`, `Tests` or `TestCase`; name them after what they give (`RuleConstraint`, `LessonMother`).

### Two branches added the same migration version (#49)
Main added `V12__student.sql` while the branch had `V12__teacher_availability.sql`; the merge had no text
conflict, but Flyway refused to start ("more than one migration with version 12"). A stale copy in
`target/classes` gives the same error after a rename.
**Rule:** after merging main, list `db/migration` and give the branch's migration the next free number; delete
the old copy from `target/classes` before running tests locally.

### A stand-in `fetch` in Vitest never got called
`openapi-fetch` takes `globalThis.fetch` when the client is created, at import time, and builds a `Request` from `/api/...`, which Node refuses ("Failed to parse URL") although a browser accepts it. Every call failed before it reached the stub.
**Rule:** replace `fetch` and `Request` inside `vi.hoisted` before the imports, and resolve relative URLs against `window.location` (see `frontend/src/App.test.tsx`). For a single page, `vi.spyOn(api, 'GET')` stays simpler.

### English error texts and a silent failure reached the user (#27 review)
The publish dialog showed `e.message` as it was ("Failed to fetch", "HTTP 500"), and a visitor whose list of timetables failed to load was told that nothing was published.
**Rule:** turn a failed call into a Bulgarian sentence with `describeError` (`frontend/src/lib/errors.ts`), and never let an empty state stand in for an error. Test both with a stub that rejects and one that answers 500.

### The calendar of the wrong group was offered (#45 review)
The public page matched a sheet's calendar by its display name. The calendar export gives the Bulgarian and English groups of a specialty, and every week of a part-time cohort, the same name, so `find` returned one calendar for all of them. The tests had one calendar per name and passed either way. Also, a list that starts as `[]` made the page say "nothing published" while it was still loading.
**Rule:** match server objects by their key, never by a label, and test with two objects that share the label. Keep "not loaded yet" apart from "empty".

### Control classes tested only through their endpoint lowered the mutation score ([#42](https://github.com/UseYourActive/timetable-pilot/issues/42), [#312](https://github.com/UseYourActive/timetable-pilot/issues/312))
`StudentTimetables` (#42) was covered by component tests alone, `PlanningMetrics` and `ImportMetrics` (#312) by `@QuarkusTest` tests that scrape `/q/metrics`. PIT runs neither, so 30 mutants of the first and 21 of 24 of the other two were not caught, and the score fell to 78 % and 79 %.
**Rule:** every new `control` class gets its own plain unit test, even when a component test already covers it end to end; dependencies that need a database or a solver are replaced by small in-memory stand-ins. For metrics: a `SimpleMeterRegistry`, asserting counts, durations and gauge values.

## Thesis

### A changed class broke a listing of the thesis (2026-12-29, [#533](https://github.com/UseYourActive/timetable-pilot/issues/533), tools check)
Appendix А copies code between two text marks. A new claim query no longer contained the end mark, so the tools check failed, while the quick check of the Java files was green. In `TimetableStore` the end mark had moved into another method: that listing silently grew over half of the class.
**Rule:** after changing a class, search `thesis/chapters` for its file name; correct the marks and the text around each listing, and run `node --test tools/thesis/thesis.test.mjs`. Search the chapters and `thesis/diagrams/*.puml` for the name of the changed behaviour too (here `planning-finished` and „събитие“): the review found a state diagram and two sections that still gave the solver as the only source of the event.

### A figure label used twice sent the reader to the wrong figure (2026-12-29, #119 review)
`{#fig:coverage}` stood in 2.2 and in 5.4, so the text of 5.4.7 named figure 2.8 for the chart below it, and the build reported 0 errors.
**Rule:** the thesis check now fails on a label that is used twice. Facts kept in two data files (the module of a requirement in `4.5-realisation.json` and `test-cases.json`) need a test that compares them.

### Tall figures were cut at the end of the page and every check was green ([#119](https://github.com/UseYourActive/timetable-pilot/issues/119), found on the page images)
The build limited the width of a figure but not its height, so eight diagrams ran out of the page, and LibreOffice drew the `hsl()` colours of one chart black. No test looked at the height or at the PDF.
**Rule:** `docx.mjs` limits the height too, `diagrams.mjs` counts it for the 9 pt, and charts write colours as hex. After a change of figures or layout, look at every page of the PDF as an image.

### A merge brought in a sentence that cites replaced numbers ([#591](https://github.com/UseYourActive/timetable-pilot/issues/591), found in review)
`main` gained a sentence in 3.1 that quoted the medians of 5.4, while the branch replaced them. The merge had no conflict there, so 3.1 and 5.4 contradicted each other.
**Rule:** after changing a measurement, and again after each merge of `main`, search all of `thesis/` (also `requirements.json` and `test-cases.json`) for the old value and for „раздел“ with the number of the changed section.

### A comment right after a paragraph was printed ([#361](https://github.com/UseYourActive/timetable-pilot/issues/361), found in the PDF)
The parser skipped a comment only where a block began, so `<!-- /requirements:withdrawn -->` directly below the last line of 3.1 became part of that paragraph.
**Rule:** a line that starts with `<!--` ends a paragraph and a list item (`tools/thesis/sections.mjs`), and the check fails on any `<!--` left in printed text. Test a comment after a paragraph, a list and a table without an empty line between.

### The text said more than the code ([#125](https://github.com/UseYourActive/timetable-pilot/pull/125), found in review)
A requirement claimed that rules R2 and R4 are constraints with tests. They are applied during the import.
**Rule:** look up every named rule, class and number while writing. Generated chapters are corrected in their data file, never in the text.

### HTML comments that spanned lines ([#155](https://github.com/UseYourActive/timetable-pilot/issues/155), found by CodeQL)
The thesis tools removed comments with `<!--.*-->`, so a comment over two lines reached the document and the template check.
**Rule:** match a comment as `<!--[\s\S]*?--!?>`, over the whole text and not line by line, and test it with a comment over several lines.

### A removed comment left a comment behind ([#156](https://github.com/UseYourActive/timetable-pilot/issues/156), found by CodeQL)
`replace(/<!--[\s\S]*?--!?>/g, …)` kept a comment that is never closed, so `<!--` and its text stayed in the template check.
**Rule:** remove comments by scanning the text once from left to right (`stripComments` in `tools/thesis/check.mjs`); a comment without an end runs to the end of the text. Test that no `<!--` is left.

### The diagram check passed overlapping labels and icon visibility ([#110](https://github.com/UseYourActive/timetable-pilot/issues/110), found in review)
`tools/thesis/diagrams.mjs` reported 0 problems, but two role labels at `Timeslot` were drawn on top of each other, and PlantUML drew visibility as small icons while the text described `-` and `+`.
**Rule:** open the rendered image of every diagram you change, and compare the notation the text names with what is drawn. Smetana ignores edge directions; to separate two edges that end on one class, move the class to another rank with a `-[hidden]->` link.

## Documentation

### A placeholder in angle brackets broke the site build (2026-12-29, [#556](https://github.com/UseYourActive/timetable-pilot/issues/556), docs check)
`docs/spec.md` described a text of the client with a placeholder like `<date and time>` outside of inline code. Vue read it as an HTML element, and the `docs` job ended with "Element is missing end tag"; the quick check does not build the site.
**Rule:** in Markdown, name a placeholder in words or write it as inline code, never in bare angle brackets. After a change of `docs/`, run `npm run build` in `site/`.

### The Lessons page was cut off and the build stayed green (2026-12-28, [#604](https://github.com/UseYourActive/timetable-pilot/issues/604))
VitePress makes a Vue template of every page, and Vue evaluates `{{ … }}` in inline code too. An expression of GitHub Actions in this file threw an error there; Vue only logs that in production, so the page ended at that line and the build exited with 0.
**Rule:** a build that logs an error must fail. `{{ … }}` is safe in inline code and code blocks, never in normal text. Prevented by `v-pre` on inline code (`site/links.mjs`, tested by `tools/docs/site-links.test.mjs`) and by `throwUnhandledErrorInProduction` in `site/.vitepress/theme/index.ts`, which ends the build in the `docs` job.

### A section written by hand into a generated index (2026-12-28, [#317](https://github.com/UseYourActive/timetable-pilot/issues/317), docs check)
The ticket asked to update `docs/quality/README.md`, so a section was added at its end. The file is the index that `tools/docs/generate.mjs` writes for `docs/quality` and `docs/decisions`, so the docs check removed it and failed on the diff.
**Rule:** both `README.md` indexes are generated; text for them goes into the intro of `index()` in `tools/docs/generate.mjs`, then run the script and commit its output.

### Another site answered 404 for a moment ([#100](https://github.com/UseYourActive/timetable-pilot/issues/100), docs check)
smartscope.blog answered 404 to the docs job and 200 to the same request a few minutes later. A pause and a second try did not help: the article had been removed. Its origin answered 404 (seen with a query added, `?x=1`), and only CDN copies still in cache (header `age` of 19 hours) answered 200, so the answer depended on which edge was asked.
**Rule:** a not found from another site counts only when it repeats after a pause. Before calling a 404 flaky, ask the page with a query added (`?x=1`): a 404 there means the page is gone, and the link is replaced, never ignored.

### Links to the architecture views opened the 404 page (#100)
The arc42 chapters linked the LikeC4 views as `…/c4/view/containers/`. GitHub Pages has no fallback for the paths of a single-page app, so it answered 404 with the page "not found" of VitePress; the check of the built site skipped `c4/` and nobody noticed. The first check of every markdown link against the live site found all eight.
**Rule:** a single-page app below the site is built with hash links (`likec4 build --use-hash-history`, links `c4/#/view/<id>/`), and links to it are checked like any other page, not left out.

### The site was full of dead links and nobody looked
All five main links of the home page led to a 404: `README.md` files become folder pages on the site, but the links kept the old name. The build was green, because its own check does not see this. The owner found it.
**Rule:** `npm run build` in `site` now checks every link, picture and heading of the finished pages (`tools/docs/site-links.mjs`). After changing a page, look at it in a browser. A new page goes into the menu in `site/.vitepress/config.mts`.

### Issue titles would have run as code on the site ([#191](https://github.com/UseYourActive/timetable-pilot/pull/191), found in review)
The status page wrote issue titles into Markdown and escaped `|`, `<` and `>`, but not `{` and `}`. VitePress compiles every page as a Vue template, so a title with an expression in double braces would run in the build, holding the token, and in every visitor's browser; one that does not parse stops the deploy. Anyone can open an issue on a public repository.
**Rule:** text from GitHub or any other outside source that goes into a page passes through `escape` in `tools/docs/status.mjs`, which also turns braces into `&#123;` and `&#125;`. Test it with a title that holds `1+1` in double braces. In the docs themselves, double braces are safe in inline code and code blocks, and never stand in normal text (#604).

### Escaping only the pipe in Markdown table cells ([#154](https://github.com/UseYourActive/timetable-pilot/issues/154), CodeQL)
Two table writers changed `|` to `\|` but left `\` alone, so a text with `\|` became `\\|`: an escaped backslash and a bare pipe, which splits the cell. CodeQL reported it as `js/incomplete-sanitization`.
**Rule:** an escape escapes its own escape character too, in one pass: `.replace(/[\\|]/g, '\\$&')`.

### The generated database diagram was missing or edited by hand ([#47](https://github.com/UseYourActive/timetable-pilot/issues/47), [#49](https://github.com/UseYourActive/timetable-pilot/issues/49), [#258](https://github.com/UseYourActive/timetable-pilot/issues/258), docs and backend checks)
`docs/architecture/database.md` is generated from the migrations, and the docs check fails on any diff. Migration V14 (#47) came without it, #258 added its table by hand in another order, and on #49 a merge conflict was solved by keeping both tables in the wrong order. The seed of V14 also listed Unification Day (a Sunday) next to its moved day, and two tests expected only the moved day.
**Rule:** a migration commit runs `node tools/docs/generate.mjs` and commits its output; never edit the diagram by hand. A test that reads seeded data takes its expected values from the migration, not from memory.
**Rule:** after resolving a conflict in a generated doc, run `node tools/docs/generate.mjs` and commit its output instead of the hand-merged text.

## Working on Windows

### Ports that were already taken ([27fed74](https://github.com/UseYourActive/timetable-pilot/commit/27fed74))
8080 and 8090 were used by other programs, and scripts could stop the database of another project.
**Rule:** the server uses 8095 locally. Scripts check the port first and touch only containers of this project (ADR 0005).

### PowerShell surprises ([ed60edf](https://github.com/UseYourActive/timetable-pilot/commit/ed60edf))
A parameter was overwritten because names ignore upper and lower case, and Bulgarian JSON was read with the wrong encoding.
**Rule:** use distinct names, and always give `-Encoding utf8`. Scripts must work in PowerShell 5.1 and 7.

### Tests in `tools/docs/playbooks.test.mjs` fail locally
Three of them compare paths with `/`, and Windows gives `\`. They pass in CI, which runs on Linux.
**Rule:** compare with `main` before searching in your own change. New code turns paths into `/` before comparing.
