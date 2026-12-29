---
date: 2026-12-28
---
# A section written by hand into a generated index (2026-12-28, [#317](https://github.com/UseYourActive/timetable-pilot/issues/317), docs check)

The ticket asked to update `docs/quality/README.md`, so a section was added at its end. The file is the index that `tools/docs/generate.mjs` writes for `docs/quality` and `docs/decisions`, so the docs check removed it and failed on the diff.
**Rule:** both `README.md` indexes are generated; text for them goes into the intro of `index()` in `tools/docs/generate.mjs`, then run the script and commit its output.
