---
date: 2026-12-29
---
# A browser test looked for a class that only some plans have ([#295](https://github.com/UseYourActive/timetable-pilot/issues/295))

The editing test needed a class that one arrow key moves onto another class. The first draft had one, the next had none: every plan of a few seconds is different.
**Rule:** a test on a fresh plan asks the server for a fitting class (`firstMove` in `editing.spec.ts`) among enough moves, and never relies on what the last plan looked like. Run it several times before trusting it.

It came back with the room test of #867 (PR of #852, run 52591456524). Asking the server was not enough, because the choice was too small: the ten sheets drawn first hold four weekly classes of the sample, and only two of those have a second room. With the changed search one plan had both rooms taken; all sheets together had about 130 fitting classes. In another plan no move of these few classes broke a hard rule.
**Rule:** search all sheets and press „Покажи още“ up to the one found (`weeklyClasses` and `openDraft` in `editing.spec.ts`). Count how many candidates the search has before you trust it.
