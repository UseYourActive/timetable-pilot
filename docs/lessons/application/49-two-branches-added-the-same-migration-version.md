---
date: 2026-12-26
---
# Two branches added the same migration version (#49)

Main added `V12__student.sql` while the branch had `V12__teacher_availability.sql`; the merge had no text
conflict, but Flyway refused to start ("more than one migration with version 12"). A stale copy in
`target/classes` gives the same error after a rename.
**Rule:** after merging main, list `db/migration` and give the branch's migration the next free number; delete
the old copy from `target/classes` before running tests locally.
