---
status: accepted
date: 2026-12-25
characteristic: Maintainability
---

# Extensibility of rules and exporters

| Part | Scenario |
| --- | --- |
| Source | Developer or agent |
| Stimulus | Adds a constraint or an export format |
| Artifact | Planning and export modules |
| Environment | Development |
| Response | The new part is picked up automatically |
| Measure | 0 existing constraint or exporter classes changed |

## Status

Constraints: met (#17). Each rule is a `PlanningConstraint` class found through `ServiceLoader`. `TimetableConstraintProviderTest` adds a constraint that exists only in the tests (`FridayClassesExample`, registered in `src/test/resources/extension`) and shows it is picked up with no other class changed; it also fails when a `Rule` has no implementation or two.

Exporters: not met yet, depends on ADR 0009.
