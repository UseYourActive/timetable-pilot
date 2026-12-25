---
status: accepted
date: 2026-12-25
characteristic: Security
---

# Access control

| Part | Scenario |
| --- | --- |
| Source | Anonymous visitor |
| Stimulus | Requests any endpoint |
| Artifact | REST API |
| Environment | Production configuration |
| Response | Only published timetables are returned |
| Measure | Every endpoint has a test for anonymous, staff and admin; unpublished data returns 401 or 403 |

## Status

Not met yet: there is no login.
