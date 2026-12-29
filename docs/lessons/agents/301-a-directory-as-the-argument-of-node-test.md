---
date: 2026-12-28
---
# A directory as the argument of `node --test` ([#301](https://github.com/UseYourActive/timetable-pilot/issues/301))

The tickets #282 and #288 asked for the directory `tools/thesis/` as the argument of `node --test` to pass. On Node 24 (the version of CI until #523) that run stops with `Cannot find module '…/tools/thesis'` (MODULE_NOT_FOUND) before any test runs and counts as failed, so a builder could not meet the criterion, or might call a broken command passed. Node 24 does not take a directory as a test argument; Node 26.15.1 runs the tests in it again (tried in #523), but `engines` still allows Node 24.
**Rule:** name test files or a glob, never a directory, as the argument of `node --test`, in docs and in ticket criteria: `node --test "tools/thesis/*.test.mjs"`. `tools/docs/node-test.mjs` reports the directory form in the Markdown files of `docs/`, `agents/`, `thesis/` and in `AGENTS.md`.
