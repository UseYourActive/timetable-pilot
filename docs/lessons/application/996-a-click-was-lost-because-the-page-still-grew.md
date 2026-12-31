---
date: 2026-12-31
---
# A click was lost because the page still grew above the switch ([#996](https://github.com/UseYourActive/timetable-pilot/issues/996), run 52963866549)

`moved-class-server.spec.ts` clicked „Цял семестър“ while the answers for the filters arrived: their hints push the switch down by 240 px on a phone, so press and release met different places and the switch stayed off. Playwright reported the click as done.
The test now waits for the hints, the note about the data and the line with the changes first.
**Rule:** before a click on something below content that loads by itself, wait for everything above it that comes with an answer of its own; that the control is enabled does not mean that it stands still.
