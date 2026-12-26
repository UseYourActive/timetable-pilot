---
status: accepted
date: 2026-12-13
decision-makers: pilot team
---

# Frontend: Vite, React, Material UI and a client generated from OpenAPI

## Decision Outcome

* Vite + React 19 + TypeScript 5.9 + Material UI 9. TypeScript 7 is not used yet because
  `openapi-typescript` declares a `typescript ^5` peer dependency.
* `openapi-typescript` generates `src/api/schema.d.ts` from the contract (`npm run gen`,
  part of `scripts/gen.ps1` and `scripts/test.ps1`); `openapi-fetch` is the typed client.
  The generated file is not committed.
* The sheet grid layout (cells, spans, shading) is computed once by the backend
  (`SheetLayout`) and rendered by both the React view and the HTML export, so they cannot drift.
* The client of the authentication service is generated the same way from
  `timetable-auth/src/main/openapi/auth.yaml` into `src/api/auth.d.ts` (`npm run gen`, not committed).
* The session lives in `src/auth/session.ts` (ADR 0010): the access token only in memory, renewed
  30 seconds before it runs out and after every page load with the refresh cookie. A middleware on
  the typed client adds `Authorization: Bearer`; a `401` to a signed-in user tries one renewal, and
  when that fails the client shows the login and goes back to the same page afterwards. Hiding
  tabs and buttons by role is only for the user: the server refuses the calls anyway
  (`docs/architecture/access.md`).
