---
date: 2026-12-26
---
# A CSV endpoint answered 415 instead of 401 (#42)

`AccessTest` sends every endpoint a JSON body. The CSV import refused it with `415` before the role check ran, so the test saw no `401`.
**Rule:** an access test sends each operation the media type its contract consumes; otherwise it tests the content negotiation, not the rule.
