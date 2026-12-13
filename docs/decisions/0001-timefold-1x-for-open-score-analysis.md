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
  score analysis, or buying the enterprise edition. Revisit with the first Quarkus 4 LTS.
