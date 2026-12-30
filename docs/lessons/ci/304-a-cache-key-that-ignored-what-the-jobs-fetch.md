---
date: 2026-12-28
---
# A cache key that ignored what the jobs fetch (2026-12-28, [#304](https://github.com/UseYourActive/timetable-pilot/issues/304))

On 2026-12-27 four branches (PR 267, #114, #259, #31) each lost a job that was cancelled at 30 minutes inside `tools/ci/maven-plugins.sh`, always on HTTP 429 for `maven-dependency-plugin:3.8.1`; run 52206713764 (PR #212) showed it again on 2026-12-28. The cause was the key, not Central alone: setup-java keyed the cache on the hash of the `pom.xml` files only and never replaces an entry whose key exists, so main's entries (`setup-java-Linux-x64-maven-c5604f4a…` and `…-8e216b40…`) were saved on 2026-12-26, before the script existed, and every job of every PR downloaded that plugin again.
**Rule:** a cache key covers every file that decides what goes into the cache, not only the build files. Every job of `ci.yml` with `cache: maven` (`backend`, `container`, `mutation-shard` and, since #357, `e2e`) lists `**/pom.xml` and `tools/ci/maven-plugins.sh` in `cache-dependency-path` (tested in `tools/ci/ci-workflow.test.mjs`); a new file that decides what is fetched joins that list.
