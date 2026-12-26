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

Not met yet: Keycloak runs in the stack with the roles `admin` and `staff` (realm in `keycloak/realm`, ticket 23), but no endpoint checks a token yet.
