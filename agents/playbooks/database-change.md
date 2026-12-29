# Playbook: a database change

Open this when a ticket adds or changes a table, a column or seed data. Fragile work: follow the
steps exactly. Decision records: [ADR 0007](../../docs/decisions/0007-hibernate-panache.md)
(Panache, Flyway owns the schema) and [ADR 0003](../../docs/decisions/0003-store-assignments-not-solutions.md).

## Steps
1. Write a new migration in `timetable-app/src/main/resources/db/migration/` named
   `V<next number>__<what>.sql` (two underscores; the next number after the highest one there).
   Never edit an applied migration: Flyway checks its checksum and the server no longer starts on
   any database that ran the old one. A fix is a further migration.
2. Start the file with a comment that says what the table or column holds. Use PostgreSQL types the
   mapping can name: `VARCHAR(n)`, `TEXT`, `INTEGER`, `BOOLEAN`, `UUID`, `TIMESTAMPTZ`, `JSONB`.
3. Map the table in the `control` package of its component, next to its store, never in `entity`
   (`ArchitectureTest` keeps persistence out of the domain records):
   - a JPA class `<Name>Row` with `@Entity`, `@Table(name = ...)`, one `@Column` per column with
     the same name, `length` for `VARCHAR`, `nullable = false` for `NOT NULL`, `@Nullable` from
     JSpecify on nullable fields, and a protected no-argument constructor for Hibernate;
   - a repository `<Name>Repository implements PanacheRepositoryBase<<Name>Row, <Id type>>`,
     `@ApplicationScoped`, package-private.
4. The store (`<Name>Store`, public) maps rows to the records in `entity` and is the only class the
   boundary calls. Write methods carry `@Transactional`.
5. A changed column of a table still read through jOOQ (`dataset`, `timetable`): jOOQ classes are
   generated from the migrations at build time, so the compiler shows every use that breaks.
6. Write a component test (`@QuarkusTest`, `@Tag("component")`) for the store that writes and reads
   back, and cleans up in `@AfterEach`, because the tests share one database.
7. Regenerate the database diagram and commit it with the migration (CI job `docs` fails otherwise):
   `docs/architecture/database.md` comes from `tools/docs/generate.mjs`.
8. A new kind of data: describe it in `docs/spec.md`, and in `docs/data-dictionary.md` when it comes
   from the perfokarta export.

## Commands
```bash
ls timetable-app/src/main/resources/db/migration/          # the next number
node tools/docs/generate.mjs                               # the database diagram and the ADR index
# Your store test, a component test: needs Docker; -Pfast would skip it and stay green, so look for "Tests run:" above 0
./mvnw -B -ntp -o -pl timetable-app test -Dtest=SettingsStoreTest
# The schema the running server has (setup database, port 55432)
docker exec timetable-agent-db psql -U timetable -d timetable -c '\d app_setting'
docker exec timetable-agent-db psql -U timetable -d timetable -c 'select version, script, success from flyway_schema_history'
```
The setup's server migrated at its start. To try a new migration there, run
`node tools/workspace/setup.mjs --stop` and then `node tools/workspace/setup.mjs`, which starts from
an empty database.

## Example
The settings table, #15 (PR #61):
- migration `timetable-app/src/main/resources/db/migration/V4__settings.sql`:
  ```sql
  CREATE TABLE app_setting (
      setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
      value       TEXT         NOT NULL
  );
  ```
- mapping `timetable-app/src/main/java/bg/tuvarna/timetable/settings/control/AppSettingRow.java`
  (`@Column(name = "setting_key", length = 100)`),
- repository `timetable-app/src/main/java/bg/tuvarna/timetable/settings/control/AppSettingRepository.java`,
- store `timetable-app/src/main/java/bg/tuvarna/timetable/settings/control/SettingsStore.java`,
- test `timetable-app/src/test/java/bg/tuvarna/timetable/settings/control/SettingsStoreTest.java`.

Seed data is a migration too: `timetable-app/src/main/resources/db/migration/V2__room_catalog.sql`
fills the room catalogue (ADR 0002), mapped read-only by
`timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/RoomRow.java`.

## Known mistakes
- A column name or length in the mapping that differs from the migration. Hibernate runs in
  `validate` mode, so the server does not start and every `@QuarkusTest` fails with
  `Schema-validation: wrong column type` or `missing column`. Compare both files line by line.
- `TEXT` is reported as `VARCHAR` by PostgreSQL: map it as a plain `String` without `length`.
- A reserved word as a column name (`key`, `user`, `order`): `app_setting` uses `setting_key`.
- A JPA class in `entity`: `ArchitectureTest` fails. A public repository called from `boundary`
  skips the store; keep repositories package-private so the compiler stops it.
- Data written by one test and read by another: clean up, or the order of the tests decides.
- Forgetting the diagram: `docs` fails with a diff of `docs/architecture/database.md`.
- Renaming or dropping a column in one step while code still reads it: add, move, then drop in a
  later migration.

## Check
`node tools/workspace/check.mjs` compiles with the jOOQ classes generated from your migration and
runs the unit tests of the changed classes. It only names component tests, so run your store test
with the command above. Then confirm the schema with the `psql` commands above after a fresh
`node tools/workspace/setup.mjs`.
