## The whole picture
The application stands on many libraries, and each of them publishes new versions. Updating blindly breaks things; never updating leaves known security holes open and makes the later step bigger. So every update takes the same way: Dependabot opens a pull request, an agent reads the release notes and compares them with our code, and a ticket records the decision with its reasons.

## Goal
Libraries stay current. Every update is judged by its release notes, and the reasons for or against it are written down.

## Who benefits
- Users, because security repairs of libraries arrive quickly.
- The author, who can explain at the defence why a version was chosen.

## What it contains
- **Safe updates** are merged when all checks pass.
- **Updates that need work** get a ticket with the exact change. Open now: #68, where jsdom needs a newer Node version check.
- **Rejected updates** are held, with the reason. They are looked at again every week, because the reason can disappear.
- **The build itself:** #88 makes Maven refuse a download that was changed.

## Already there
Decisions that stay valid until their reason changes:
- Timefold stays at 1.x (#62), because the free edition of 2.x lacks the score analysis that F15 needs.
- Quarkus stays at 3.x (#63), TypeScript at 5.x (#69), and the Node types follow the Node version in use (#67).

## Not part of it
- Replacing one technology by another. The annotation fixes the technologies.
- New libraries for new features. Those are decided in the ticket of the feature.

## Done when
This epic never ends. It is in good order when:
- no library with a known serious hole is in use;
- every pull request of Dependabot is merged, held with a reason, or has a ticket.

## Depends on and affects
Every update runs all checks, so faster checks (#99) help here directly. A new Java or Quarkus version affects all server modules at once.

## Risks and open questions
- A library can change behaviour without saying so. The tests are the protection, not the release notes alone.
- Quarkus 4 and Timefold 2 belong together. Moving to one of them means looking at the other again.

## Where to read more
- [ADR 0001: Timefold 1.x]({main}/docs/decisions/0001-timefold-1x-for-open-score-analysis.md)
- [ADR 0004: frontend stack]({main}/docs/decisions/0004-frontend-stack.md)
- [ADR 0006: Java 21]({main}/docs/decisions/0006-java-21.md)
