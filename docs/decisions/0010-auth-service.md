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

### How the browser keeps the tokens (ticket 24)

* `POST /auth/login` returns the **access token in the JSON body**; the client keeps it **in memory only** (never in `localStorage` or `sessionStorage`) and sends it as `Authorization: Bearer` to the other modules. It lives 5 minutes (realm `accessTokenLifespan`).
* The **refresh token never reaches page scripts**: it is set as the cookie `timetable_refresh` with `HttpOnly`, `SameSite=Strict`, `Path=/auth` and, behind HTTPS, `Secure`. After a page reload the client calls `POST /auth/refresh`, which rotates the cookie and returns a new access token. `POST /auth/logout` ends the Keycloak session and clears the cookie.
* `SameSite=Strict` plus the narrow path keep the cookie out of cross-site requests; the client and `/auth` share one origin through the client's nginx, so no CORS is needed.

### Role assignment

`PUT`/`DELETE /auth/users/{username}/roles/{role}` (role `admin` or `staff`) is allowed for the realm role `admin` only. The service calls the Keycloak admin API **with the administrator's own token**: the realm role `admin` is a composite of the realm-management roles `view-users` and `manage-users`, and the client `timetable-auth` adds the `kc-admin-api` audience. The service has no service account and no admin credentials of its own; Keycloak checks the rights a second time.

### Failed logins

Wrong user name and wrong password give the same `401` problem. After 5 failures for one user name or 20 from one client address within 15 minutes (`timetable.auth.limit.*`) the answer is `429` with `Retry-After`, even with the right password. The counters live in memory of the single instance; Keycloak's own brute-force detection stays on behind them. Request and response bodies are never logged; the user name is logged only on success.

### Consequences

* Good: matches the annotation; Keycloak can be replaced without touching the other modules.
* Bad: one more service, and it must be kept thin so it never handles more credentials than needed.
