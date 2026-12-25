# Thesis annotation: what must be delivered

English summary of the signed annotation "Автоматизирано генериране на учебни разписи и изпитни графици за висше учебно заведение". It is fixed.

## Technology
Java 21, Quarkus, Timefold Solver Community (Constraint Streams), Jakarta REST + JSON, Hibernate ORM with Panache, React, Material UI, PostgreSQL, Keycloak (OIDC/OAuth 2.0, JWT) through a separate authentication service, Docker and Docker Compose, Maven, Git and GitHub, JUnit 5 and ConstraintVerifier, iCalendar (RFC 5545). A vector database is foreseen only if AI features are added.

## Architecture
Client-server, split into loosely coupled modules, each shipped as its own container:
- **Client** (React + MUI): enter and view input data, start generation, show the timetable as a table, filter and search. Uses only the REST API.
- **Authentication** (Quarkus + Keycloak): authenticates users, issues tokens, assigns roles. Other modules verify the token.
- **Server** (Quarkus): REST, application, domain and infrastructure layers.
- **Solver**: a distinct part of the server. Each constraint is a Strategy component; level and weight come from a configuration file.
- **Export**: HTML and calendar format. Observer pattern: exporters subscribe to a "planning finished" event.
- **Storage** (PostgreSQL): input data and generated timetables.

## Features
| ID | Feature |
| --- | --- |
| F1 | Generate the timetable from input data and constraints |
| F2 | Edit and cancel an existing timetable |
| F3 | Central constraint configuration: mandatory, recommended or off, with a weight |
| F4 | Weekly rhythm: every, even or odd week |
| F5 | Room capacity and type |
| F6 | Teacher availability and preferences; nothing planned on non-teaching days |
| F7 | Minimise gaps for every subgroup and teacher |
| F8 | Regular and resit exams, with minimum days between exams per group, set separately for full-time and part-time |
| F9 | Teachers' preferences for exam days and hours |
| F10 | Find a personal timetable by faculty number |
| F11 | Filter by specialty, course, study form, academic year, teacher, department and faculty |
| F12 | Export to HTML and to calendars (Google Calendar, Outlook, Teams) |
| F13 | JSON over a REST API |
| F14 | Roles: administrator and staff; published timetables are public |
| F15 | Explain the result: violated constraints and their effect on the score |
