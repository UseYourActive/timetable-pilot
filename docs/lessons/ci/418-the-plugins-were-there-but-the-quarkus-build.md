---
date: 2026-12-28
---
# The plugins were there, but the Quarkus build still downloaded (2026-12-28, [#418](https://github.com/UseYourActive/timetable-pilot/issues/418))

In the e2e matrix of PR #357 (runs 52240522655 and 52242186870) one job in ten passed `tools/ci/maven-plugins.sh` and then failed on HTTP 429 for `quarkus-rest-client-jackson-deployment:3.40.2.1`. The Quarkus build resolves the `*-deployment` artifacts only while it runs, no goal of the dependency plugin fetches them, and the job that had saved the cache builds neither export nor auth. The annotation processors of the compiler (Error Prone, NullAway) were missing in the same way.
**Rule:** a pre-fetch also resolves what the Quarkus build resolves (`*-deployment`), not only plugins. The script calls `go-offline` of the Quarkus plugin and gets every path of `annotationProcessorPaths` (tested in `tools/ci/ci.test.mjs`). Prove a pre-fetch with an empty `-Dmaven.repo.local` and an offline build (`./mvnw -o ... verify -DskipTests`).
Quarkus words a missing `*-deployment` artifact differently from Maven (`either its POM could not be resolved`, not `in offline mode`), so the quick check took it for broken code ([#759](https://github.com/UseYourActive/timetable-pilot/issues/759)); code that reads Maven output must know both (tested in `tools/workspace/workspace.test.mjs`).
