---
date: 2026-12-28
---
# Two saves at once stored both lists (2026-12-28, [#536](https://github.com/UseYourActive/timetable-pilot/issues/536), found in review)

`CalendarStore.replace` deleted all rows and inserted the new ones. In PostgreSQL the delete of a second transaction does not see rows that the first inserts meanwhile, so both lists stayed, and every later read refused the overlapping days with 400. Tables with a primary key answered 500 instead.
**Rule:** delete and insert, or read and then insert, is not safe for two transactions at once: take `SaveLock` first, and save what belongs together in one transaction. Test it with two threads (`SimultaneousSaves`).
