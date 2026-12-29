---
date: 2026-12-26
---
# One failing exporter could stop the others ([#142](https://github.com/UseYourActive/timetable-pilot/pull/142), found in review)

All exporters shared one database transaction. Catching the exception does not save a transaction that is already marked to fail.
**Rule:** independent work gets its own transaction, and the test lets a database call fail, not only the code.
