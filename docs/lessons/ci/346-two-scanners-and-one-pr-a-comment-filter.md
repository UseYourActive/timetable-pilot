---
date: 2026-12-27
---
# Two scanners and one PR: a comment filter and a checkout of main (2026-12-27, [#346](https://github.com/UseYourActive/timetable-pilot/pull/346))

CodeQL flagged `xml.replace(/<!--[\s\S]*?-->/g, '')` as an incomplete sanitization: from `<!<!---->--` it leaves `<!--`. SonarQube failed the gate on `actions/checkout` with `ref: main` in a `workflow_run` workflow (githubactions:S7631), although no code of the fork ran; it cannot see the ref.
**Rule:** remove markup with a left-to-right scan that leaves a separator, not a regex `replace`. A `workflow_run` workflow fetches `main` with plain git (`git fetch --depth 1 ... main; git checkout FETCH_HEAD`, as in `orchestrator.yml`), never with `actions/checkout`.
