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

The seed is a starting point that staff correct (#891): `PUT /api/rooms/{roomId}` changes the seats,
type, projector and computer of one room, and closes or reopens it. The id and the department stay.

* `confirmed` says that a person has checked the values. Every successful save sets it, also when no
  value changed; a seeded room starts unconfirmed, because its values are assumptions.
* `closed` takes a room out of new weekly and exam runs, in every step of the choice of candidate rooms.
  The room stays in the catalogue: its name is recognised in an import, and stored timetables and exam
  schedules keep their classes and exams in it ([ADR 0003](0003-store-assignments-not-solutions.md)).
  `closed_reason` is optional and exists only while the room is closed.
* There is no version: of two saves of the same room the last one counts.

### Consequences

* Good: R12 is checkable now; staff correct a value without a migration or a release (#891).
* Bad: until staff confirm a room or the university supplies a real list, its capacity and equipment are guesses.
* Bad: the notes of an import are written once, so a room corrected later does not refresh them.
