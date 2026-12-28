# 3. Context

LikeC4 view: [Context](https://useyouractive.github.io/timetable-pilot/c4/#/view/index/) (`index` in [model.c4](model.c4)).

```mermaid
flowchart LR
  staff([Staff]) -->|plans, publishes| sys[Timetable system]
  admin([Administrator]) -->|roles, settings| sys
  visitor([Student or teacher]) -->|looks up published timetables| sys
  cal[Calendar apps<br/>Google Calendar, Outlook, Teams] -->|subscribe to iCalendar files| sys
  perfo[(Perfokarta export<br/>JSON file)] -.->|uploaded by staff| sys
```

| Partner | Input | Output |
| --- | --- | --- |
| Staff | Perfokarta JSON, settings, moves and pins, publish | Timetables, exam schedules, explanations, HTML files |
| Administrator | Role assignments | — |
| Student or teacher | Filters, faculty number | Published timetables (no login, F14) |
| Calendar apps | `GET /api/calendars/{key}` | One iCalendar file (RFC 5545) per group or teacher |

## Technical context

All partners reach the system through one address: the `client` container. Its nginx serves the web pages and forwards
`/api` and `/q` to the server and `/auth` to the authentication service
([deployment](07-deployment.md)). The API is JSON over HTTP, described in
[`openapi.yaml`](../../timetable-api/src/main/openapi/openapi.yaml) (F13); the access rules are in [access](access.md).
The perfokarta fields are described in the [data dictionary](../data-dictionary.md).
