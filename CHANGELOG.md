# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/) and Conventional Commits.

## [Unreleased]

## [0.1.0] - 2026-12-28

The first release. It contains everything built since the first slice: a weekly and part-time timetable, an exam
schedule, publishing with login, a public search for students and a calendar for every group and teacher.

### Before you update
- Log in through Keycloak. Set `AUTH_CLIENT_SECRET` (client `timetable-auth`) and `EXPORT_CLIENT_SECRET` (client
  `timetable-export`) in `.env`, copied from the Keycloak console after the first start; see `.env.example`.
- Set `KEYCLOAK_URL` to the public address of Keycloak and `AUTH_COOKIE_SECURE=true` when the client is served over HTTPS.
- Monitoring is optional: `docker compose --profile monitoring up -d --wait`, with your own `GRAFANA_ADMIN_PASSWORD`.
- Images are published for amd64 and arm64; choose one with `TIMETABLE_VERSION` (for example `0.1.0`) in `.env`.

### Added
- Timetables
  - Draft, published and cancelled timetables; only published ones are visible without login (#140).
  - Move a class by hand in the grid with a preview of the rules it breaks, confirmation, undo, pinning and a new run
    for the rest (#143, #145, #31).
  - Part-time classes planned on dates between a chosen start and end date (#148).
  - Teacher availability and wishes entered by staff (#198), and a daily-hours limit per specialty and course (#213).
  - Compare two timetables of a dataset: which classes, teachers and groups changed (#183); the publish confirmation
    shows how many of them change (#337).
  - Score the official timetable with the same rules and compare it with a generated one (#89).
  - The import warns about weekly overloads and classes without a fitting room (#195).
  - Settings show every planning rule with its level and weight (#32), and an academic calendar of non-teaching days
    that part-time planning, exams and calendar files use (#47).
- Exam schedules
  - Generate an exam schedule with session settings, show it by date with its broken rules, and publish it (#103, #265).
  - Teacher preferences for exam days and hours (#136).
  - Calendar files (iCalendar) of an exam schedule per group and examiner, with subscription addresses (#258, #259).
- Viewing and export
  - A public search page: find your timetable by faculty number, share the filters, see a single day, and add it to
    your calendar (#45, #193).
  - Calendar files per group and teacher with a stable subscription address (#152).
  - Filters by study form, academic year, department and faculty on the timetables page and in the sheets (#226, #271).
  - HTML export of the sheets made by a separate export service when planning ends (#142).
- Login and security
  - Login, roles and publishing in the client (#197); administrators assign roles (#24).
  - Every server operation checks the login token; access rules in `docs/architecture/access.md` (#26).
  - Failed logins are limited, and wrong passwords typed by somebody else never lock an administrator out (#369).
- Running the application
  - Installation on one server that updates itself to the newest release (#229); the online version shows the sample
    timetable with made-up students and an example exam schedule (#404, #414).
  - Optional monitoring with Prometheus and Grafana: dashboards for overview, planning, export and login, and alert
    rules (#343, #347, #408, #409).
  - Structured JSON logs with one request number across server, export and authentication service (#381).
  - Every image comes with a proof of origin and a list of its contents (#413).
- A consistent look of the client from one Material UI theme (#237).
- `CONTRIBUTING.md`, `SECURITY.md` with private reporting of vulnerabilities, and architecture documentation (#22, #100).

### Changed
- Searching and reading the sheets of a finished timetable answer faster: the sheets are built once (#431).
- Java 21 instead of 25; all storage through Hibernate ORM with Panache (ADR 0007).

### Fixed
- The HTML export opens again after login (#373).
- A run stopped while it waited for a free solver ends as solved with its input instead of staying "solving" (#139).

## Slice 1

### Added
- Import of perfokarta exports (union streams, lecture streams, room/week/group normalization, memberships, optional sport input).
- Full-time weekly timetable generation with Timefold (rules R1–R8, R10–R13), progress, stop, score explanation.
- Sheets in the official layout with filters by teacher, specialty, course, group and free-text search; HTML export.
- React + Material UI frontend with a client generated from the OpenAPI contract.
- Flyway schema and seeded room catalog; jOOQ classes generated from the migrations.
- Unit, ConstraintVerifier, @QuarkusTest component and Testcontainers black-box tests; coverage and mutation gates.
- `scripts/` contract: bootstrap, up, down, run, gen, test, db, doctor, smoke.
