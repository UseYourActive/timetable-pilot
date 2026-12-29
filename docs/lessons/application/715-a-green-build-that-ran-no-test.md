---
date: 2026-12-29
---
# A green build that ran no test (2026-12-29, [#715](https://github.com/UseYourActive/timetable-pilot/issues/715))

Two playbooks ran a component test with `-Pfast -Dtest=SettingsResourceTest`. The profile leaves out `@Tag("component")` even when `-Dtest` names the class, Maven still says `BUILD SUCCESS`, and `-q` hid the line `Tests run: 0`. The quick check listed such classes as if they had passed.
**Rule:** a green build with `-Dtest` proves nothing until `Tests run:` is above 0 for the class you named: run component tests without `-Pfast` and without `-q`. `tools/docs/playbooks.test.mjs` refuses such a command in a playbook, and the quick check names component tests as left to CI.
