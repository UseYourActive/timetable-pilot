# Contributing

Thank you for helping. Most of the code here is written by agents on GitHub ([how they work](docs/agents/README.md)), but people take the same path, and the same checks decide. This page describes that path for a person.

## 1. A ticket first

Every change starts with a ticket. [Open one](https://github.com/UseYourActive/timetable-pilot/issues/new/choose) with the form that fits: *Bug*, *Feature*, *Planning constraint*, *Decision* or *Idea*. A raw idea is fine: the ticket writer turns an *Idea* into tickets with a goal, acceptance criteria and the files to change.

- What the finished system must do is fixed in [the annotation](docs/annotation.md); a ticket that contradicts it is not taken.
- Security problems never go into a ticket: see [SECURITY.md](SECURITY.md).
- An agent takes a ticket with the label `agent:ready` as soon as its dependencies are closed. To build a ticket yourself, choose one without that label, or open your pull request before an agent starts.

## 2. A branch

With write access, work on a branch `feature/<ticket>-<short-name>` of this repository, for example `feature/100-visitor-files`. Without it, fork the repository and use the same name in your fork.

Read [AGENTS.md](AGENTS.md) first: it lists the sources of truth, the working rules and where things are. To start the application and run the tests:

```powershell
./scripts/bootstrap.ps1   # once
./scripts/run.ps1         # start everything with the sample
./scripts/test.ps1 -Fast  # the quick tests
```

New behaviour needs tests (unit, component or ConstraintVerifier, see [AGENTS.md](AGENTS.md)), and changed structure or behaviour needs the ADRs, diagrams and docs changed in the same pull request.

## 3. Commits and the pull request

- Commits and the title of the pull request follow [Conventional Commits](https://www.conventionalcommits.org/): `feat(planning): …`, `fix(frontend): …`, `docs: …`. The title decides the group of the release notes: `feat` is a feature, `fix` a fix, a scope `deps` an update.
- Fill in the [template](.github/pull_request_template.md) and write `Closes #<ticket>`.
- A draft pull request is left alone by the agents; mark it ready for review when it is finished.

## 4. Checks and review

CI runs on every push to the pull request. `main` accepts only pull requests whose checks `ci-ok` and `gate-guard` are green. The gate guard rejects pull requests that remove tests, lower thresholds or loosen CI: repair the cause instead.

- **A branch of this repository** named `feature/<ticket>-…` is treated like the work of an agent: reviewer agents check it and every acceptance criterion of the ticket, a builder agent repairs failed checks and requested changes, and the orchestrator merges it once every review approved the newest commit. Approved pull requests are tested together on the newest `main` and then merged one by one ([merge train](docs/agents/README.md#working-in-parallel)).
- **A pull request from a fork** is not touched by the agents. The owner reviews it and merges it by hand.

When it is merged, `Closes #<ticket>` closes the ticket; the orchestrator also ticks the acceptance criteria of the ones it merges. The change goes out with the next release, whose notes list the merged pull requests by their titles.

## Licence

By contributing you agree that your contribution is published under the [MIT licence](LICENSE) of the repository.
