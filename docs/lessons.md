# Lessons learned

What went wrong in this project, why, and what to do differently. Read the headings before you start; read a whole entry when your work touches it.

**Adding one:** when something failed in a way that could happen again, or cost more than an hour. Newest first within its group, at most five lines: what happened, the cause, the rule. Link the PR or ticket. When a test or check now prevents it, say which. Remove an entry that is no longer true. How to do recurring work belongs in `agents/playbooks`, decisions in `docs/decisions`.

## Agents and automation

### One committed notes file stopped every agent (2026-12-26, [#150](https://github.com/UseYourActive/timetable-pilot/pull/150))
#148 committed `.agent/progress.md`. Git then refused to switch branches, so each run crashed before its agent started, and was started again at once: more than 900 times in four hours.
**Rule:** never use `git add -f`, and never commit `.agent/` or `.control/`. Whatever restarts work needs a growing pause and an alarm. Prevented by `branch.test.mjs` and `crash.test.mjs`.

### A schedule that never ran (2026-12-25, [#129](https://github.com/UseYourActive/timetable-pilot/pull/129))
The agents stopped at the limit of the plan, and nothing woke them, because no `schedule:` trigger of this repository had ever been started by GitHub.
**Rule:** do not rely on `schedule:`. Add regular work to `REGULAR` in `tools/orchestrator/pulse.mjs`. Before saying that something runs on its own, look at a run that started on its own.

### A reached limit looks like success (2026-12-25)
When the plan has no tokens left, the model step ends within a second and the workflow is green.
**Rule:** judge a run by its record on the branch `agent-runs` (`out-of-tokens`, `unfinished`, `done`), not by its colour.

### Alarms came too late (2026-12-26)
The only alarm for the owner waited for two days without a merge.
**Rule:** new automation needs an answer to "who notices within an hour when this stops?"

### SonarQube did not find the project ([#91](https://github.com/UseYourActive/timetable-pilot/pull/91))
"Maven session does not declare a top level project": the analysis ran with `-pl` but without the root project.
**Rule:** keep `.` in the `-pl` list of the analysis.

### Changing the gate guard blocks its own PR ([#75](https://github.com/UseYourActive/timetable-pilot/pull/75))
The guard always runs the version on `main`, so a dependency update of its action could never pass.
**Rule:** `gate-guard.yml` uses no actions, only plain Git.

## Data and domain

### "There is no exam data" was wrong
The official exam schedules were public all the time.
**Rule:** search `data/`, `docs/reference/` and umo.tu-varna.bg before saying that something is missing. Real gaps go to `docs/open-questions.md`.

### Too many hard rules
Rules R7 and R8 were hard, but the official timetables break them.
**Rule:** check a new hard rule against the official timetables first (`docs/reference/umo-findings.md`).

## Application

### The timetable view froze on real data
18,600 styled components were drawn at once; the small sample hid it.
**Rule:** try screens with the whole-university dataset. Large tables use plain cells and pages (Q005).

## Working on Windows

### Tests in `tools/docs/playbooks.test.mjs` fail locally
Three of them compare paths with `/`, and Windows gives `\`. They pass in CI, which runs on Linux.
**Rule:** compare with `main` before searching in your own change. New code turns paths into `/` before comparing.
