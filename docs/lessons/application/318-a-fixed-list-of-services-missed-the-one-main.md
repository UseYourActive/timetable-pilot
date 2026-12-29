---
date: 2026-12-28
---
# A fixed list of services missed the one `main` had just gained ([#318](https://github.com/UseYourActive/timetable-pilot/issues/318), found in review)

`deploy/update.sh` removed the monitoring by five names, and `server-install.yml` looked for the same five. Meanwhile #315 added Tempo to the profile on `main`: the merge was clean, CI was green, and switching the monitoring off left Tempo running, with a volume without a limit.
**Rule:** read the members of a Compose profile from `docker compose config`, never from a list, and let the check fail for a member it does not know. Test a switch on a running installation, not only on an empty one.
