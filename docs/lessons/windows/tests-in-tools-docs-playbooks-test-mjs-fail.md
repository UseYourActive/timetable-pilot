---
date: 2026-12-26
---
# Tests in `tools/docs/playbooks.test.mjs` fail locally

Three of them compare paths with `/`, and Windows gives `\`. They pass in CI, which runs on Linux.
**Rule:** compare with `main` before searching in your own change. New code turns paths into `/` before comparing.
