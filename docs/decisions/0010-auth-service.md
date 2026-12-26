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

* **Counted before Keycloak answers.** A login takes its slot under one lock before Keycloak is asked, so a burst of parallel guesses cannot all pass the check. A successful login gives the slot back; so does one Keycloak could not answer (`503`).
* **Client address.** The client's nginx **replaces** `X-Forwarded-For` with the address it sees (`$remote_addr`, never `$proxy_add_x_forwarded_for`), and the service believes the header only from the private ranges Compose uses (`quarkus.http.proxy.trusted-proxies`). A browser can therefore not pick a new address per request to escape the per-address limit. The service publishes no port of its own.
* **Accepted risk: lockout by others.** Anyone who knows a user name can block that account for 15 minutes with 5 wrong guesses, the administrator's included, and can keep it blocked by repeating this. This follows from the ticket ("429 even with the right password") and protects the password. For one university department with few accounts we accept it; an administrator can still sign in to the Keycloak console or wait the window out. A per-user limit that also checks the address would be the next step if it happens in practice.
* **Known risk: admin-API audience on every token.** The default scope `kc-admin-api` puts the Keycloak admin-API audience into every token, so a leaked administrator token can also call the admin API directly with `manage-users` (for example to reset a password), not only assign `admin`/`staff`. Tokens stay in memory, live 5 minutes and are never logged. Making the scope optional and getting an admin-API token by token exchange only for role calls is a follow-up (`docs/open-questions.md`).

### How the other modules check tokens (ticket 26)

* The server verifies every bearer token itself (`quarkus-oidc`, realm `timetable`, audience `timetable-api`, roles from `realm_access/roles`) and denies every endpoint without a rule; the rules are in `docs/architecture/access.md`.
* The export service is a client of its own, `timetable-export`, with client credentials only. Its tokens get the realm role `staff` from a hardcoded-role mapper, so the realm file still holds no user and no secret. It keeps reading the server over REST (ADR 0009) instead of reading drafts from the database.
* Keycloak has one public address, `KEYCLOAK_URL` (`KC_HOSTNAME`, default `http://localhost:8180`), and the token and key endpoints follow the caller's address (`KC_HOSTNAME_BACKCHANNEL_DYNAMIC`). A token fetched on the host and one fetched inside the Compose network carry the same issuer, and that issuer is the one the server reads from the realm's discovery document. Without the fixed address, a token from `localhost:8180` was refused by a server that knows Keycloak as `keycloak:8080`.

### Consequences

* Good: matches the annotation; Keycloak can be replaced without touching the other modules.
* Bad: one more service, and it must be kept thin so it never handles more credentials than needed.
* Bad: the stack has a second client secret (`EXPORT_CLIENT_SECRET`) to copy from the console after the first start.
