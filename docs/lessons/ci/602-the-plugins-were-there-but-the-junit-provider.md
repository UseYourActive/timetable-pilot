---
date: 2026-12-28
---
# The plugins were there, but the JUnit provider of Surefire was not (2026-12-28, [#602](https://github.com/UseYourActive/timetable-pilot/issues/602))

On #571 (2026-12-28, run 52306556715) the `backend` job passed `maven-plugins.sh` and then failed on 429 for `surefire-junit-platform:3.7.0`, before the first test. Surefire picks its JUnit provider only while it runs tests, so `resolve-plugins` does not list it, and a cache saved by a job that runs no test (`e2e`, the mutation shards) lacks it ([#602](https://github.com/UseYourActive/timetable-pilot/issues/602)).
**Rule:** an artifact that a plugin chooses only while it runs is fetched explicitly too, with one `dependency:get -Dartifact` per Maven call: with two in one call the last option wins for both, and Maven still says BUILD SUCCESS.

The same gap showed again on 2026-12-30 (run 52765676350, PR #967, [#973](https://github.com/UseYourActive/timetable-pilot/issues/973)): all tests of the `backend` job had passed, then Central answered 429 for the pom of `sonar-maven-plugin`. Only the command line of two steps in `ci.yml` names that plugin, no `pom.xml`, so `resolve-plugins` cannot see it.
**Rule:** a plugin named only on a command line of a workflow is fetched explicitly too, by an execution of `dependency:get` in the root `pom.xml` that `maven-plugins.sh` calls; a test in `tools/ci/ci-workflow.test.mjs` compares the plugins and versions in `ci.yml` with what the script fetches.

The third gap, also on 2026-12-30 (run 52805114186, PR #985, [#987](https://github.com/UseYourActive/timetable-pilot/issues/987)): the script did not know the module `timetable-it`, so the `container` job failed on 429 for `maven-failsafe-plugin`. **Rule:** the script fetches for every backend module of the root `pom.xml`, which a test in `tools/ci/ci-workflow.test.mjs` compares in both directions; a fetch of the plugin alone is not enough, because libraries that only this module uses (Testcontainers for JUnit, `slf4j-simple`) are missing too.
