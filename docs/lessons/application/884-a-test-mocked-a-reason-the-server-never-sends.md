---
date: 2026-12-29
---
# A test mocked a reason that the server never sends ([#884](https://github.com/UseYourActive/timetable-pilot/issues/884), PR #909)

The form showed every `detail` of a refused exam session, and its test answered with an invented Bulgarian sentence. The real server said "The session has no exam day", because an earlier check throws in English before the Bulgarian one is reached. The form now shows only a `detail` that is Bulgarian throughout (`isBulgarian` in `frontend/src/lib/errors.ts`).
**Rule:** before you show a `detail`, send the wrong input to the real server and copy its answer into the test.
