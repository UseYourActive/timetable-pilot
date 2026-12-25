---
status: accepted
date: 2026-12-25
decision-makers: Alex Orozov
---

# Hibernate ORM with Panache instead of jOOQ

## Context and Problem Statement

The annotation names Hibernate ORM with Panache for data access. The four stores use jOOQ.

## Considered Options

* Keep jOOQ
* Panache for new modules only
* Panache everywhere

## Decision Outcome

**Panache everywhere**, with the repository pattern. Flyway stays the only owner of the schema (Hibernate runs in `validate` mode). JPA entities live in `control`, so the domain records in `entity` stay free of persistence code.

### Consequences

* Good: one persistence style, matching the annotation.
* Bad: queries are no longer checked against the schema at compile time; component tests cover them instead.

### Migration

Store by store, without changes to the tables or the REST contract:

1. `SettingsStore` and `RoomCatalog` (#15): JPA entities `AppSettingRow` and `RoomRow` with Panache repositories in their `control` packages; `quarkus.hibernate-orm.schema-management.strategy=validate`.
2. `DatasetStore` and `TimetableStore`: next; jOOQ leaves the build after them.
