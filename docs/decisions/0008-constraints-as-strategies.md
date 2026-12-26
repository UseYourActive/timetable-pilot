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

### How it works

* `PlanningConstraint` (`planning/control`) has `id()` (the constraint name and configuration key) and `define(ConstraintFactory)`; `rule()` maps the id to its `Rule`.
* The implementations live in `planning/control/constraints`, one class per `Rule`, and are listed in `META-INF/services/bg.tuvarna.timetable.planning.control.PlanningConstraint`. `TimetableConstraintProvider` loads them with `ServiceLoader`, rejects two with the same id and checks that each constraint is named by its id.
* Streams used by several rules (`timedLessons`, `groupDays`) are built in `SharedStreams` from constant functions, so Timefold still shares their nodes.
* Adding a rule: a new class, a line in the services file and, for a configurable built-in rule, an entry in the `Rule` enum (id, description, default level). No existing constraint class changes.
* ServiceLoader instead of CDI: Timefold creates the provider itself and `ConstraintVerifier` tests run without a container.

### Consequences

* Good: a rule can be added, tested and explained on its own.
* Bad: shared stream nodes must be built from shared functions, or solving gets slower. A benchmark guards this (see Q001).
