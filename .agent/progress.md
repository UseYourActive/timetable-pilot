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

- AccessRulesTest (3) and AccessTest (157) green locally (`-Dtest='AccessRulesTest,AccessTest'`).
- `%test.quarkus.oidc.auth-server-url=` (empty) is REQUIRED: when a server URL is set, quarkus-oidc ignores
  public-key and tries discovery (dead end: requests hung / "OIDC Server is not available").
  setup.mjs therefore must also pass `QUARKUS_OIDC_AUTH_SERVER_URL: ''` (NOT DONE yet, see Next).
- Dead end: rest-assured GET with a body hangs against the server → AccessTest sends `{}` only for POST/PUT.

## Done (run 2)
- Workspace: empty QUARKUS_OIDC_AUTH_SERVER_URL does NOT clear the URL (dead end, confirmed). Profile
  `%standalone` clears it; setup.mjs runs `QUARKUS_PROFILE=prod,standalone` + QUARKUS_OIDC_PUBLIC_KEY.
  `node tools/workspace/setup.mjs` OK (import 201, anon /api/datasets 401, staff token 200).
- Export blocker solved with option (a): `quarkus-rest-client-oidc-filter`, `@OidcClientFilter` on ServerClient,
  Keycloak client `timetable-export` (client credentials, audience mapper, `oidc-hardcoded-role-mapper` role staff;
  realm.test.mjs forbids users in the realm file, so no service-account user entry). Export unit tests green.
- compose.yaml: server QUARKUS_OIDC_AUTH_SERVER_URL + depends_on keycloak; export QUARKUS_OIDC_CLIENT_* with
  EXPORT_CLIENT_SECRET (.env.example, README). smoke.ps1 -Persist uses the staff.dev token.
- TimetableServiceIT: Keycloak 26.8.4 container (start-dev --import-realm, KC_HOSTNAME=http://keycloak:8080 so the
  issuer matches), realm copy with fixed secret for timetable-export; test fetches a staff token by client
  credentials; new test `input_data_needs_a_token_of_the_realm` (anon 401).
  First IT run found: Keycloak client description max 255 chars → shortened + realm test added.
- Docs: access.md (services, standalone), ADR 0010 section "How the other modules check tokens", Q004 met,
  open-questions S3 (web client has no login), CHANGELOG.

## Next
- DONE: TimetableServiceIT green locally (3 tests, 0 failures) with Keycloak + export client. Command:
  -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=TimetableServiceIT -Djacoco.skip=true` (log /tmp/it.log); fix what fails
  (watch: KC_HOSTNAME issuer vs token from mapped port; export oidc-client with secret).
- Read CI on the PR; then return done with criteria proofs: AccessTest (role matrix), AccessRulesTest (missing rule),
  AccessTest published-only/draft-hiding tests.

## Assumptions
- Admin has no server endpoint of its own; all non-public endpoints are staff+admin (settings chosen by staff, spec).
- Weekly violations and substitutions are staff only; exam violations of a published schedule stay public (ticket 25).
- 401 for every anonymous non-published/unknown id, so drafts are not revealed.
