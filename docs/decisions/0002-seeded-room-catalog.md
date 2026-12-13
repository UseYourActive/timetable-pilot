---
status: accepted
date: 2026-12-13
decision-makers: pilot team
---

# Seeded room catalog in Postgres

## Context and Problem Statement

R12 needs room capacity, type and multimedia equipment. The perfokarta export has only free-text
room names ("608Е/517Е", "307тв, 308тв", "Зала на СИТ") and no head counts.

## Decision Outcome

A `room` table seeded by Flyway (`V2__room_catalog.sql`) from every room named in
`data/ai-sit.json` and the example timetable. Types, capacities, equipment and departments are
assumptions recorded in PROGRESS.md. Room names in rows are normalized to the catalog form
"608 Е" (Latin lookalikes to Cyrillic, typos such as "307ТТВ", bare numbers taking the building
of a neighbour). "Зала на X" means any computer lab of department X. Classes are planned for
`subgroup-size` students per subgroup (config, default 15).

### Consequences

* Good: R12 is checkable now; the catalog can be corrected by a migration without code changes.
* Bad: until the university supplies a real room list, capacities and equipment are guesses.
