## The whole picture
Planning a term takes days: staff try variants, compare them and correct details. Students must not see these drafts, or they would follow a timetable that is never used. When one variant is ready, everybody should see it without an account. So the system needs to know who somebody is, what this person may do, and which state a timetable is in. These three things belong together and only protect anything when all of them work.

## Goal
Staff log in, plan and publish. Visitors see published timetables without an account, and nothing else (F2, F14).

## Who benefits
- **Staff** plan in peace and decide when a timetable becomes official.
- **Administrators** give and take away roles.
- **Students and teachers** can rely on what they see.

## What it contains
1. **Accounts and roles:** Keycloak with the roles administrator and staff (#23), and the authentication service that issues and renews tokens (#24).
2. **States of a timetable:** draft, published, cancelled (#25).
3. **Protection in the server:** every endpoint has a rule for who may use it (#26). This is the real protection.
4. **The client:** login, pages by role, publish and cancel with a confirmation (#27). It depends on #26 and only hides what the server refuses anyway.

## Already there
Keycloak with its roles, the authentication service, and the three states. The exam endpoints already check roles; the weekly timetable endpoints get their protection with #26.

## Not part of it
- Accounts for students. They see published timetables without one.
- Login with the accounts of the university.
- Editing a timetable: that is the epic about changes by hand.

## Done when
- Every endpoint is tested for visitor, staff and administrator (Q004).
- A visitor who guesses the address of a draft gets no data, not even that it exists.
- Staff can log in, publish and cancel in the browser, and the session renews itself while they work.
- Publishing a new timetable replaces the older one of the same data, and both steps record who did it.

## Depends on and affects
Before a public server makes sense (#170, #171), this must be finished. The search page for visitors (#45), the screens for exams (#39) and editing (#31) build on the roles.

## Risks and open questions
- One forgotten endpoint is enough to leak drafts, so a test goes through all of them.
- S1 and S2 (scope of the tokens, blocking after wrong passwords) and P1 and P2 (several published timetables, publishing again) have a working answer and wait for a final one.

## Where to read more
- [ADR 0010: authentication service]({main}/docs/decisions/0010-auth-service.md)
- [Life of a timetable]({main}/docs/architecture/flows.md)
- [Q004 Access control]({main}/docs/quality/Q004-access-control.md)
- [Open questions]({main}/docs/open-questions.md)
