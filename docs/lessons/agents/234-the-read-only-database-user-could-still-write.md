---
date: 2026-12-26
---
# The read-only database user could still write (2026-12-26, [#234](https://github.com/UseYourActive/timetable-pilot/pull/234), found in review)

Through psql, the tool's text reached meta-commands (`\connect` to the owner, `\!`); with `-c` instead, a second statement after `SET transaction_read_only = off` wrote large objects and `ALTER ROLE … SET`. A read-only default and missing table rights do not make a role read-only.
**Rule:** send untrusted SQL as one statement of the extended protocol inside a `READ ONLY` transaction that is rolled back (`tools/database/wire.mjs`), and probe every way round it in the setup (`WRITE_PROBES`, `server.test.mjs`).
