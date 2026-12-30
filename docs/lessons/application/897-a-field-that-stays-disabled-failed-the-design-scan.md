---
date: 2026-12-30
---
# A field that stays disabled failed the design scan ([#897](https://github.com/UseYourActive/timetable-pilot/issues/897))

„Започни от“ is disabled while there is no older import, which is the state of the sample. MUI draws the label of a disabled field at 2.7:1. axe leaves disabled controls out, so the browser tests were green, but the design scan counts them (`low-contrast`, needs 4.5:1).
**Rule:** when a field can stay disabled on a loaded page, give its label and value `text.secondary` (`READABLE_DISABLED` in `StartFromField.tsx`) and run `npm run design:scan` against the workspace client before the push.
