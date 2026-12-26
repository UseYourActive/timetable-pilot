# Progress: #26 protect the REST API

## Done (run 1)
- `quarkus-oidc` in timetable-app: tokens of realm `timetable`, audience `timetable-api`, roles `realm_access/roles`;
  `quarkus.security.jaxrs.deny-unannotated-endpoints=true`; `%test.quarkus.oidc.public-key` (test keys in
  `src/test/resources/security`, `otherKey.pem` for badly signed tokens).
- `commons/boundary/Roles` (STAFF, ADMIN). Datasets, Rooms, Settings: class `@RolesAllowed({STAFF, ADMIN})`;
  Grid `@PermitAll`; TimetablesResource per method; published-only reads via `visible()`:
  anonymous → 401 for draft, cancelled AND unknown id (hides existence), other role → 403, staff → 404 for unknown.
  Exams `visible()` changed the same way (anonymous unknown id was 404, now 401; test line updated).
- Publish/cancel record the token's user (`TimetableService.publish(id, by)`); PublicationResourceTest expects "maria".
- Access table `docs/architecture/access.md` = source for tests: `AccessRulesTest` (unit, reflection over generated
  `*Api` + resource annotations), `AccessTest` (component, real signed tokens: anonymous/staff/admin/other role,
  expired, badly signed, other audience, garbage; published-only list and draft hiding).
- Existing component tests: class-level `@TestSecurity(user = "maria", roles = "staff")`.
- setup.mjs: generates key pair, `QUARKUS_OIDC_PUBLIC_KEY`, `.run/staff-token`/`.run/admin-token`, imports with token.

## Next
- Run AccessRulesTest, AccessTest and all component tests; fix.
- timetable-it `TimetableServiceIT` calls staff endpoints without token: give the app container
  QUARKUS_OIDC_PUBLIC_KEY + sign tokens (copy Tokens approach); compose.yaml server env
  QUARKUS_OIDC_AUTH_SERVER_URL=http://keycloak:8080/realms/timetable + depends_on keycloak.
- smoke.ps1 / frontend: frontend has no login yet (out of scope) → note in open-questions.
- Q004 status, ADR 0010 consequence, flows.md, CHANGELOG.

## Assumptions
- Admin has no server endpoint of its own; all non-public endpoints are staff+admin (settings chosen by staff, spec).
- Weekly violations and substitutions are staff only; exam violations of a published schedule stay public (ticket 25).
- 401 for every anonymous non-published/unknown id, so drafts are not revealed.
