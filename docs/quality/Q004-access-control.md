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

Met for the server (#26). The server verifies Keycloak tokens and denies every endpoint without a rule; the rule of every operation is in `docs/architecture/access.md`. `AccessRulesTest` fails when an operation of the contract has no row there or its annotation differs; `AccessTest` calls every endpoint as anonymous, staff, admin and another role, refuses expired, badly signed and wrong-audience tokens, and checks that a draft without login gives the same `401` as an unknown id and that lists show anonymous visitors published timetables only. `TimetableServiceIT` runs the realm in Keycloak and the export service with its own client `timetable-export`. The web client has no login yet (open question S3). The lookup by faculty number (ticket #42) is public: it returns only published timetables, answers unknown numbers like numbers without a timetable, and limits lookups per client address with 429 (`StudentsResourceTest`); the import of the list is for staff.

History: Keycloak runs in the stack with the roles `admin` and `staff` (realm in `keycloak/realm`, ticket 23). The exam endpoints check roles (`staff`, `admin`) and are tested for anonymous, staff, admin and another role in `ExamSchedulesResourceTest`; weekly timetable endpoints are still open to everyone. The authentication service `timetable-auth` (ticket 24, ADR 0010) logs users in against Keycloak and issues the tokens; its role endpoints accept only `admin` and are tested for anonymous, forged token, no role, staff and admin in `RolesResourceTest`. Its failed-login limit counts by user name, by user name with the client address, and by the client address that the client's nginx sets; a forged `X-Forwarded-For` does not escape it (`SessionResourceTest`). Since #352 a name locked by failures from other addresses still lets an administrator in, while staff and unknown names stay locked; Keycloak's own brute-force detection is off, because it would lock administrators too (`LoginAttemptLimiterTest`, `SessionResourceTest`). Accepted and known risks are in ADR 0010.
