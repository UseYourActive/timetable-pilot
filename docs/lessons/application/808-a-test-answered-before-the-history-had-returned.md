---
date: 2026-12-29
---
# A test answered a question before the history had moved back ([#808](https://github.com/UseYourActive/timetable-pilot/issues/808), run 52486439647)

`history.go()` only asks for a move; it ends later. With unsaved hours the client asks its question and moves back to the page at the same time, and the test of „back“ sometimes answered in between. The moves then overlapped: the tab „Преподаватели“ was selected for a moment while the address went on to `#settings`.
**Rule:** in a test, wait for the address that a move of the history leads to before the next click or move; a dialog or a tab on the screen does not prove that the move has ended. `askedAndReturned` in `App.test.tsx` does it.
