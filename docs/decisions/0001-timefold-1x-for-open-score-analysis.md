---
status: accepted
date: 2026-12-13
decision-makers: pilot team
---

# Timefold Solver 1.35 instead of 2.x

## Context and Problem Statement

The spec asks the generate screen to "explain hard violations". Timefold's score analysis
(`SolutionManager.analyze`) provides per-constraint matches with their facts. In Timefold 2.x
score analysis is a commercial feature: the community edition throws
"A commercial feature 'Score analysis' was requested" (seen with 2.9.0).

## Considered Options

* Timefold 2.9 (built on Quarkus 3.40) and our own explanation code duplicating every constraint
* Timefold 2.9 with the enterprise edition (licence needed)
* Timefold 1.35.0 (open source, also built on Quarkus 3.40.1, Java 17+)

## Decision Outcome

Chosen option: **Timefold 1.35.0**, because it is open source, supports Quarkus 3.40 LTS and
Java 25, and keeps score analysis and `ConstraintVerifier` (module `timefold-solver-test`).

### Consequences

* Good: explanations come straight from the constraints, no duplicated rule logic.
* Bad: we stay on the 1.x line; moving to 2.x later means new package names
  (`api.score.HardSoftScore`, `domain.common.PlanningId`, verifier in core) and replacing
  score analysis, or buying the enterprise edition. See below for when to revisit.

### Linked decision: Quarkus 4

Timefold plugs into Quarkus, so the two are decided together. Checked on 2026-12-25: Timefold 1.35.0 is built with
Quarkus 3.40.1, and Timefold 2.9.0 with Quarkus 3.40.1.2. Neither is built for Quarkus 4, so changing Timefold alone
would not make Quarkus 4 possible yet.

| Update | Waits until |
| --- | --- |
| Timefold 2 or later | score analysis is free again, or we decide to replace it |
| Quarkus 4 | the Timefold version we use, or may use, is built with Quarkus 4 |

The workflow `held-updates.yml` checks both every week and whenever `pom.xml` changes, and reopens the tickets when a
reason is gone. The holds are listed in `agents/held-updates.json`.
