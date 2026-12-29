---
date: 2026-12-29
---
# A table of hosts built from the sources was incomplete, and the job summary showed none (2026-12-29, [#429](https://github.com/UseYourActive/timetable-pilot/issues/429))

ADR 0019 listed the hosts of the release from the sources of its steps. The first real run also called six repositories declared in POMs of dependencies, the second CDN of Docker Hub and the Sigstore root of Docker 29; an allowlist from the table could have stopped the release. The job summary of Harden-Runner said "No network connections were detected" for the same run.
**Rule:** take a list of hosts from the log of a real run (`gh run view <id> --log`, lines `domain resolved` and `endpoint called`), never from the sources of the steps or from an empty summary, and look for unknown Maven hosts in the POMs under `~/.m2/repository` before calling them foreign.
