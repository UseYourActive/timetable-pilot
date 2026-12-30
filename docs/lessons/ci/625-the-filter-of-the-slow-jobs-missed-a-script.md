---
date: 2026-12-29
---
# The filter of the slow jobs missed a script that another script calls (2026-12-29, [#625](https://github.com/UseYourActive/timetable-pilot/issues/625))

`paths.mjs` counted `tools/monitoring/` and `docs/architecture/08-concepts.md` as files that no smoke check reads. But `scripts/smoke.ps1 -Monitoring` runs two scripts of that folder, and one of them reads the document, so a change of them left the job out that tests them.
**Rule:** when you list what a job never reads, follow the scripts it calls into the scripts and files that those use. `tools/ci/reuse.test.mjs` follows the scripts; documents that they read are added by hand.
