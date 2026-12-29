---
date: 2026-12-29
---
# Maven slept through its try for an optional file and hid the HTTP status (2026-12-29, [#913](https://github.com/UseYourActive/timetable-pilot/issues/913))

On run 52597894660 (PR #908) the `container` job spent its 1200 s in `tools/ci/maven-plugins.sh` and built nothing: all three thread dumps show Maven asleep before a retry of the optional `/.meta/prefixes.txt`. Such a sleep takes up to 300 s when the server sends `Retry-After`. The read timeout of 60 s limits the silence of a download and does not see a sleep between two attempts; `-q` hid the warning with the status, so only the thread dump showed the cause.
**Rule:** cap every wait of a tool, also the one between its retries, so that all waits for one file fit into one try, and let the tool write why it waits and for how long. Do not download what the build does not need.
`.mvn/maven.config` now turns the prefixes file off, caps a wait at 40 s and shows the warnings; `tools/ci/ci.test.mjs` checks the values and their sum against `MAVEN_TRY`.
