---
date: 2026-12-30
---
# The pre-fetch left out the plugin of the black-box tests (2026-12-30, [#951](https://github.com/UseYourActive/timetable-pilot/issues/951))

The `container` job passed `maven-plugins.sh`, then Central answered 429 for the pom of `maven-failsafe-plugin` and no black-box test ran (run 52805114186). Only `timetable-it` uses that plugin, and the list `modules` of the script leaves that module out. It is the gap of #602 and #973 again.
**Rule:** a plugin that only a module outside `modules` uses needs its own fetch in `maven-plugins.sh` too.
