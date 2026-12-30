# Playbook: a REST endpoint

Open this when a ticket adds or changes an operation of the server API. The contract comes first:
the JAX-RS interfaces, the Java DTOs and the TypeScript client are all generated from it.

## Steps
1. Change `timetable-api/src/main/openapi/openapi.yaml`: path, `operationId` (becomes the Java
   method and the client call), the `tags` entry (one tag is one interface: tag `settings` gives
   `SettingsApi`), request body, every response with its schema, and the error responses
   (`'400'` with `Problem`, `'404'` with `$ref: '#/components/responses/NotFound'`). Put new schemas
   in the `schemas` section of `components` with `required` and a `description` on fields that are not obvious.
2. Build the contract module so the interface exists (the command below). Read the generated
   signature (`SettingsApi.java` and the others, in the build output of `timetable-api`, folder
   `generated-sources`) before writing code.
3. Implement the interface in `<component>/boundary/<Tag>Resource.java`, in
   `timetable-app/src/main/java/bg/tuvarna/timetable/`. Do not repeat `@Path`, `@GET` or `@Produces`:
   they are on the interface. The resource only maps DTOs to the records in `entity` and calls
   `control`; logic goes into `control`.
4. A status other than 200: put `@SuccessStatus(201)` (or 202, 204) on the method; `@ResponseStatus`
   is ignored on methods of a generated interface.
5. Errors: throw `IllegalArgumentException` for 400 and `NotFoundException` for 404. Both become a
   `Problem` in `timetable-app/src/main/java/bg/tuvarna/timetable/commons/boundary/ProblemMappers.java`.
   The message is shown in the UI, so it is in Bulgarian.
   Limits of the contract (`required`, `minimum`, `maximum`, lengths, `pattern`) need no code: the same class
   answers 400 with a Bulgarian `detail` such as „Грешно поле year: липсва задължително поле.“, so mark
   a needed parameter `required: true` and do not check it for null again.
   An unknown value of a query parameter is refused in the resource with a `BadRequestException` around
   `ProblemMappers.problem`: SonarQube counts an entity that throws for it as a bug (#883).
6. Write one component test per endpoint in `timetable-app/src/test/java/bg/tuvarna/timetable/<component>/boundary/`
   with `@QuarkusTest` and `@Tag("component")`, using RestAssured: the success case, each error
   status from the contract, and the body fields the client reads.
7. Regenerate the client (`npm run gen` in `frontend`); `frontend/src/api/schema.d.ts` is generated and
   not committed, CI builds it from the contract. Add a type alias to `frontend/src/api/client.ts` when the client uses the new schema.
8. A new component (a new package in `timetable-app/src/main/java/bg/tuvarna/timetable/`) also needs its node in
   `docs/architecture/model.c4`.

## Commands
```bash
./mvnw -B -ntp -o -q -pl timetable-api install          # generates the interfaces and DTOs
find timetable-api -name SettingsApi.java                # the generated interface
# A component test: needs Docker; -Pfast would skip it and stay green, so look for "Tests run:" above 0
./mvnw -B -ntp -o -pl timetable-app test -Dtest=SettingsResourceTest
(cd frontend && npm run -s gen && npx tsc --noEmit -p tsconfig.json)
# The running server (old code until restarted); staff and published paths want the token of the setup
curl -s -H "Authorization: Bearer $(cat .run/staff-token)" localhost:8095/api/settings | jq .
```
The served contract is the file itself (`mp.openapi.scan.disable=true`), at
`http://localhost:8095/q/openapi` and in Swagger UI at `/q/swagger-ui`.

## Example
Settings, `GET` and `PUT /api/settings`:
- contract: `/api/settings` and the schema `Settings` in `timetable-api/src/main/openapi/openapi.yaml`
  (`termStartDefault` is `readOnly`, so the client never sends it);
- resource: `timetable-app/src/main/java/bg/tuvarna/timetable/settings/boundary/SettingsResource.java`,
  which implements the generated `SettingsApi` and throws `IllegalArgumentException` for a missing date;
- test: `timetable-app/src/test/java/bg/tuvarna/timetable/settings/boundary/SettingsResourceTest.java`
  (`a_missing_date_is_rejected` expects 400).

A created resource with 201: `importDataset` in
`timetable-app/src/main/java/bg/tuvarna/timetable/datasets/boundary/DatasetsResource.java`.
An HTML response: `exportHtml` in
`timetable-app/src/main/java/bg/tuvarna/timetable/planning/boundary/TimetablesResource.java`.

## Known mistakes
- Writing the resource first and the contract after: the build fails because the method does not
  override anything, or the client and the server disagree.
- Changing the contract without regenerating `frontend/src/api/schema.d.ts`: CI job `frontend`
  regenerates it and the type check fails on the client.
- Returning `Response` or adding JAX-RS annotations in the resource: the generator is configured
  with `returnResponse=false`, so return the DTO.
- Forgetting `required` in a schema: every field becomes optional in TypeScript and `@Nullable` work
  spreads through the client.
- Calling another component's `boundary` from a resource: `ArchitectureTest`
  (`no_boundary_to_boundary_calls_between_components`) fails; go through its `control`.
- A component test that depends on data from another test: tests share one Dev Services database.
- Leaving out the error responses: the client cannot show the `detail` text (`unwrap` in
  `frontend/src/api/client.ts` reads it).

## Check
`node tools/workspace/check.mjs`: with `timetable-api/` changed it builds both server modules,
regenerates the client, type-checks it and runs all client tests. Then call the endpoint with
`curl` and the token as above, after `node tools/workspace/setup.mjs --stop` and `node tools/workspace/setup.mjs`.
