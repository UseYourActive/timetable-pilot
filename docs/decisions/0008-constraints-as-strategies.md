---
status: accepted
date: 2026-12-25
decision-makers: Alex Orozov
---

# One class per constraint (Strategy)

## Context and Problem Statement

The annotation says each constraint is a separate Strategy component, so a new one needs no change to existing code. Today one provider class holds 17 methods.

## Considered Options

* One provider class with a method per rule
* One `PlanningConstraint` implementation per rule, discovered automatically

## Decision Outcome

**One implementation per rule** behind a `PlanningConstraint` interface. The Timefold provider only collects them. Levels and weights still come from configuration.

### Consequences

* Good: a rule can be added, tested and explained on its own.
* Bad: shared stream nodes must be built from shared functions, or solving gets slower. A benchmark guards this (see Q001).
