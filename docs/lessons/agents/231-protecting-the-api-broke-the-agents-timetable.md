---
date: 2026-12-26
---
# Protecting the API broke the agents' timetable tool without a red check ([#231](https://github.com/UseYourActive/timetable-pilot/issues/231))

#26 made the REST API check bearer tokens and gave `setup.mjs` token files for curl, but `tools/timetable/server.mjs` still sent none. Every `plan_sample` answered `HTTP 401`, and its unit tests stayed green because the fake server ignored headers.
**Rule:** when access to the API changes, change the agent tools that call it in the same ticket and run their check against the running server (`node tools/timetable/sample-check.mjs`). Fakes of the API check the `authorization` header where the real server does.
