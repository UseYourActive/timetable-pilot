# Lessons learned

What went wrong in this project, why, and what to do differently. Every lesson is a file of its own in `docs/lessons/<group>/`, so that two PRs with a new lesson do not conflict. The site shows them on one page, [all lessons](all-lessons.md).

**Reading:** `node tools/docs/lessons.mjs` prints all headings with their files, by group and newest first. Read the headings before you start; open a lesson when your work touches it.

**Groups:** `agents` is about the agents, tickets, reviews and the orchestrator; `ci` about jobs, caches, scanners and services such as Maven Central; `application` about the server, the client, their tests and the deployment; `data`, `planning`, `thesis`, `documentation` and `windows` (working on Windows) say it themselves.

**Adding one:** when something failed in a way that could happen again, or cost more than an hour. Look for a lesson that already tells it and extend that one. Otherwise add the file `docs/lessons/<group>/<issue>-<short-name>.md` with the number of the ticket or PR (without one, only the short name):

```markdown
---
date: 2026-12-28
---
# What went wrong, in one line ([#123](https://github.com/UseYourActive/timetable-pilot/issues/123))

What happened, and the cause.
**Rule:** what to do from now on.
```

At most five lines of text: what happened, the cause, the rule. Link the PR or ticket. When a test or check now prevents it, say which. `tools/docs/lessons.test.mjs` checks that each file is in a group and has a date, a heading of its own, a line that starts with `**Rule:**` and at most five lines. Never write a list of the lessons into a committed file: every new lesson would conflict there again. Remove a lesson that is no longer true. How to do recurring work belongs in `agents/playbooks`, decisions in `docs/decisions`.
