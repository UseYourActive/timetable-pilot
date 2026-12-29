---
date: 2026-12-26
---
# A rate limit of Maven Central turned a PR red (#231)

The `tools` job downloads the PlantUML jar for `tools/thesis/diagrams.test.mjs`. Maven Central answered `429` once, and a ticket that never touched the thesis failed. Four tries within 7 s were still not enough on #170.
**Rule:** a tool that downloads from the network tries again on `429`, `5xx` and lost connections, with growing waits (`download` in `tools/thesis/diagrams.mjs`), and a test proves it with a stand-in `fetch`. Keep a downloaded tool in the Actions cache (`tools/thesis/.cache` in the `tools` and `thesis` jobs of `ci.yml`), so Maven Central is asked once per version, and spread the tries over half a minute (six tries, 1 to 16 s).
The Maven wrapper has the same weakness: it fetches Maven itself into `~/.m2/wrapper` (in no cache) and stops after 3 tries in 3 s, which failed the `install` job of #170. That job now runs `./mvnw -v` first with waits of 15, 45 and 90 s.
On run 52321560554 (`backend-services`, PR #491) the same 429 passed `tools/ci/maven-plugins.sh`: it searched the log for the words of Maven (`[ERROR]`, `Could not transfer`), but the wrapper writes `Error: Failed to download ...` and `Failed to install the Maven distribution`. The script ended with exit code 0 and an empty reason, and the next step failed (#635).
**Rule:** a script that decides by the text of a log knows the words of every program that can fail in it, here the wrapper as well as Maven, and its tests use the exact lines of each.
