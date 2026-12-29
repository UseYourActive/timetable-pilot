---
status: accepted
date: 2026-12-25
decision-makers: Alex Orozov
---

# Playbooks that agents open on demand

## Context and Problem Statement

The agent roles (`agents/roles/`) are read in every run, so each line costs tokens every time. The
knowledge for one recurring kind of work, such as how a constraint is registered or how a migration
and its mapping belong together, is spread over ADRs, the blueprint and finished PRs, and every
agent works it out again. Where does that knowledge go?

## Considered Options

* Longer roles that carry the knowledge
* More detail in the ADRs and the blueprint
* Short playbooks per kind of work, listed in `AGENTS.md` and opened only when needed

## Decision Outcome

**Playbooks on demand** in `agents/playbooks/`, one per kind of recurring work: planning rule,
database change, REST endpoint, client page, exporter, failed CI run. `AGENTS.md` lists each with
one line saying when to open it; that list is the only part every run reads.

Each playbook has the sections Steps, Commands, Example, Known mistakes and Check, in that order,
names a real change of this repository as its example and ends with the quick check
(`node tools/workspace/check.mjs`). Fragile work (database changes) gets exact steps; open work
(exporters) gets a direction. A playbook says only what is particular to this repository.

ADRs keep the decisions and their reasons; a playbook links to them and repeats none of it.

### Checked

`tools/docs/playbooks.test.mjs` runs in the CI job `tools` and fails when a playbook

* names a file or folder that does not exist (paths in backticks with a slash, and relative links;
  a path that git ignores, because a build or run creates it, counts as existing),
* has 150 lines or more,
* lacks a section or has them in another order, or does not end with Check,
* is not listed exactly once in `AGENTS.md`, or `AGENTS.md` lists one that does not exist,
* names a component test in a `mvnw` command with `-Pfast`, which would skip it.

### Consequences

* Good: the roles stay short, and the exact steps cost tokens only in the runs that need them.
* Good: a renamed or deleted file breaks the test, so a playbook cannot silently point to nothing.
* Bad: a playbook can still describe a step that is no longer right while every path exists; the
  reviewers and the next change of that kind are the check for that.
* Bad: one more place to update when a way of working changes.
