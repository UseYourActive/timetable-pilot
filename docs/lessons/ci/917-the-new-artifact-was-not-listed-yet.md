---
date: 2026-12-29
---
# The new artifact was not listed yet, and the re-run met the same gap (2026-12-29, [#917](https://github.com/UseYourActive/timetable-pilot/issues/917))

"Docs site" built and uploaded the site, but `deploy-pages` asks for the artifacts of the run only once, 0.3 to 0.5 s after the upload. In both attempts of run 52602588003, as in run 52275766761 the day before, GitHub did not list the new artifact yet: "No artifacts named github-pages-1 were found". Later the API showed both artifacts.
**Rule:** what a service has just accepted may be missing from its next answer; a step that reads it at once needs a wait and a second try, and the last try decides.
`pages.yml` now waits a minute after a failed deployment and tries once more; `tools/github/workflows.test.mjs` checks it.
