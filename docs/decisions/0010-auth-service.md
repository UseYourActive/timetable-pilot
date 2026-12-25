---
status: accepted
date: 2026-12-25
decision-makers: Alex Orozov
---

# Separate authentication service in front of Keycloak

## Context and Problem Statement

The annotation describes a separate Quarkus authentication module, integrated with Keycloak, that authenticates users, issues tokens and assigns roles.

## Considered Options

* The frontend talks to Keycloak directly
* A Quarkus auth service in front of Keycloak

## Decision Outcome

**A Quarkus auth service** (`timetable-auth`) handles login, token refresh and role assignment against Keycloak. Keycloak signs the tokens; other modules only verify them. Roles: `admin` and `staff`. Published timetables need no login.

### Consequences

* Good: matches the annotation; Keycloak can be replaced without touching the other modules.
* Bad: one more service, and it must be kept thin so it never handles more credentials than needed.
