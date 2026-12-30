---
date: 2026-12-28
---
# The plugins were there, but the JUnit provider of Surefire was not (2026-12-28, [#602](https://github.com/UseYourActive/timetable-pilot/issues/602))

On #571 (2026-12-28, run 52306556715) the `backend` job passed `maven-plugins.sh` and then failed on 429 for `surefire-junit-platform:3.7.0`, before the first test. Surefire picks its JUnit provider only while it runs tests, so `resolve-plugins` does not list it, and a cache saved by a job that runs no test (`e2e`, the mutation shards) lacks it ([#602](https://github.com/UseYourActive/timetable-pilot/issues/602)).
**Rule:** an artifact that a plugin chooses only while it runs is fetched explicitly too, with one `dependency:get -Dartifact` per Maven call: with two in one call the last option wins for both, and Maven still says BUILD SUCCESS.

The same gap showed again on 2026-12-30 (run 52765676350, PR #967, [#973](https://github.com/UseYourActive/timetable-pilot/issues/973)): all tests of the `backend` job had passed, then Central answered 429 for the pom of `sonar-maven-plugin`. Only the command line of two steps in `ci.yml` names that plugin, no `pom.xml`, so `resolve-plugins` cannot see it.
**Rule:** a plugin named only on a command line of a workflow is fetched explicitly too, by an execution of `dependency:get` in the root `pom.xml` that `maven-plugins.sh` calls; a test in `tools/ci/ci-workflow.test.mjs` compares the plugins and versions in `ci.yml` with what the script fetches.

And on the same day in the `container` job (run 52805114186, PR of [#951](https://github.com/UseYourActive/timetable-pilot/issues/951)): Central answered 429 for the pom of `maven-failsafe-plugin`, and no black-box test ran. Only `timetable-it` uses that plugin, and the list `modules` in `maven-plugins.sh` leaves that module out.
**Rule:** a plugin that only a module outside `modules` uses needs its own fetch in `maven-plugins.sh` too.
