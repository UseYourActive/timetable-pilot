---
date: 2026-12-26
---
# A rate limit of Maven Central turned a PR red (#231)

The `tools` job downloads the PlantUML jar for `tools/thesis/diagrams.test.mjs`. Maven Central answered `429` once, and a ticket that never touched the thesis failed.
**Rule:** a tool that downloads from the network tries again on `429`, `5xx` and lost connections, with growing waits (`download` in `tools/thesis/diagrams.mjs`), and a test proves it with a stand-in `fetch`.
Four tries within 7 s were still not enough on #170: the same job failed with `429` after the last try.
**Rule:** keep a downloaded tool in the Actions cache (`tools/thesis/.cache` in the `tools` and `thesis` jobs of `ci.yml`), so Maven Central is asked once per version, and spread the tries over half a minute (six tries, 1 to 16 s).
The Maven wrapper has the same weakness: it fetches Maven itself into `~/.m2/wrapper` (in no cache) and stops after 3 tries in 3 s, which failed the `install` job of #170. That job now runs `./mvnw -v` first with waits of 15, 45 and 90 s.
