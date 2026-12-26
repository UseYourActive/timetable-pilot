# 11. Risks and technical debt

| Risk or debt | Effect | Measure |
| --- | --- | --- |
| Documents age when the structure changes | The thesis describes a system that no longer exists | A PR that changes structure updates these chapters; `tools/docs/architecture.test.mjs` fails when a Compose service is missing from the model or the chapters |
| Data the university has not confirmed | Rules may be wider or narrower than the real ones | Values in use are listed in [open questions](../open-questions.md); [lessons](../lessons.md) |
| Whole-university data is larger than the sample | Solving takes longer, hidden conflicts appear | [Q001](../quality/Q001-solver-quality.md) with a time limit; `Feasibility` reports findings before solving |
| Timefold 1.x instead of 2.x | No new features of 2.x | Chosen for the open score analysis ([ADR 0001](../decisions/0001-timefold-1x-for-open-score-analysis.md)) |
| Export runs after the event, not with it | A file may be missing for a short time | The server renders on request until the stored file exists ([flows](flows.md)) |
| Keycloak as a separate container | Login fails when it is down | Health checks; the auth service answers `503` (`KeycloakUnavailable`) |
| Development users in `compose.override.yaml` | Known passwords on a server | Started only for local work; a real installation uses `-f compose.yaml` |
| No rights per department or faculty | Every staff member can change every timetable | Out of scope ([access](access.md)) |
