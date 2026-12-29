---
date: 2026-12-27
---
# A harmless `|| true` in ci.yml failed the gate guard (2026-12-27, [#196](https://github.com/UseYourActive/timetable-pilot/issues/196))

A background pre-pull of the Keycloak image was written `(docker pull ... || true) &`. The gate guard (`tools/guard/guard.mjs`) counts every `|| true`, `continue-on-error: true` and `if: false` in `ci.yml` and fails when there are more than on `main`, whatever the step does.
**Rule:** never write those three in `ci.yml`. A job started with `&` already cannot fail its step; a step whose failure must not count gets its exit code written down and judged later. Check with the guard function on the diff before you push.
