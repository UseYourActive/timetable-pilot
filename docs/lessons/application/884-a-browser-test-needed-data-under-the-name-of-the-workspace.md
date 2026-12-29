---
date: 2026-12-29
---
# A browser test chose a dataset by a name that only the workspace gives it ([#884](https://github.com/UseYourActive/timetable-pilot/issues/884), PR #909)

The test of the exam list chose `ai-sit.json` and passed in the workspace, whose setup imports the sample under this name. In the CI stack the main path had imported it as "E2E ...", and the global setup looks for the name only when no timetable is published. The test now imports the sample itself when it is missing.
**Rule:** a browser test makes the data it names, or reads the name from the server. What the workspace setup leaves behind is not there in CI.
