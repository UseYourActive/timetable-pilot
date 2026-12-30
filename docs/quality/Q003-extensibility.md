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

Exporters: met (#592). `ExportDispatcher` calls every `Exporter` bean it finds through `Instance<Exporter>` and stores its file ([ADR 0009](../decisions/0009-export-service-and-event.md)). `ExportServiceTest.a_new_format_is_called_and_stored_without_changing_another_class` uses `CountingExporter`, a format that exists only in the tests, and shows that it is called and its file stored, while `HtmlExporter` still stores its own.
