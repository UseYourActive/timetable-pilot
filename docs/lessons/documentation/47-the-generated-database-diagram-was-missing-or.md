---
date: 2026-12-29
---
# The generated database diagram was missing or edited by hand ([#47](https://github.com/UseYourActive/timetable-pilot/issues/47), [#49](https://github.com/UseYourActive/timetable-pilot/issues/49), [#258](https://github.com/UseYourActive/timetable-pilot/issues/258), docs and backend checks)

`docs/architecture/database.md` is generated from the migrations, and the docs check fails on any diff. Migration V14 (#47) came without it, #258 added its table by hand in another order, and on #49 a merge conflict was solved by keeping both tables in the wrong order. The seed of V14 also listed Unification Day (a Sunday) next to its moved day, and two tests expected only the moved day.
**Rule:** a migration commit runs `node tools/docs/generate.mjs` and commits its output; never edit the diagram by hand. A test that reads seeded data takes its expected values from the migration, not from memory.
**Rule:** after resolving a conflict in a generated doc, run `node tools/docs/generate.mjs` and commit its output instead of the hand-merged text.
