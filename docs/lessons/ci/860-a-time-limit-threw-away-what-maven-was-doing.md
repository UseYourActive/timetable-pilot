---
date: 2026-12-29
---
# A time limit ended Maven and threw away what it was doing (2026-12-29, [#860](https://github.com/UseYourActive/timetable-pilot/issues/860))

On run 52559700724 (PR #849) two tries of `tools/ci/maven-plugins.sh` hung for 480 s each and the log named nothing: Maven waits in silence with `-q -ntp`, and the script printed only lines with an error. The cause of the stall stayed unknown, so nothing could be repaired.
**Rule:** a step that ends a program by a time limit first asks it what it is doing. The script now sends QUIT to the JVM 4 s before the limit and prints the last lines, the unfinished `*.tmp` files and the thread dump; whoever meets them reports file and stack, so that the cause gets a ticket.
**Rule:** send QUIT to the JVM alone. `timeout -s QUIT` ends the shell around it and leaves the JVM alive, a JVM that has only just started dies of it, and a program started with `&` in a script ignores it when it does not set a handler of its own.
