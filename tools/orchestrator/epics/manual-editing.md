## The whole picture
No solver knows everything. A teacher calls on Monday, a room gets a broken projector, or two colleagues agree to swap. Then the planner wants to change one thing and keep the rest. Doing it on paper loses the checks; generating again changes everything. This epic gives the planner both: free hands for single changes, with the consequences shown at once, and a solver that repairs the rest around them.

## Goal
Staff move and pin single classes, see at once which rule is broken, and let the system plan the rest again (F2, F3, F15).

## Who benefits
- **Planners**, who correct a timetable in minutes instead of starting again.
- **Teachers and students**, because a small change stays small.

## What it contains
1. **Move one class** in the server, with the score before and after (#28).
2. **Pin classes and plan the rest again**, moving as little as possible (#30, rule R15).
3. **The grid in the browser** (#31): drag and drop, the same with the keyboard, good and bad places marked, undo, pin and plan again. It uses the two steps above.
4. **The rules on one page** (#32): level, weight and meaning of each, so that a planner understands why a place is bad.

## Already there
The server can do everything that is needed: preview and save a move, refuse to overwrite the change of a colleague, pin, and plan again from an existing timetable. The client still shows timetables read-only.

## Not part of it
- Changing rules or weights in the browser. They come from the configuration file, as the annotation says.
- Editing a published timetable. Only drafts can be changed.
- Editing exam schedules by hand.
- Two people editing the same view live.

## Done when
- A planner moves a class with the mouse or the keyboard and sees every rule that gets better or worse before saving.
- A move that breaks a hard rule is possible only after a clear confirmation.
- After planning again, pinned classes are where they were, and the number of moved classes is shown.
- The page stays fast with the sheets of the whole university.

## Depends on and affects
Needs the login and roles (#26, #27), because only staff may edit. The browser tests (#82) should cover the main path of editing.

## Risks and open questions
- The timetable view once froze on large data (#12). The grid must stay as light as it is now.
- Drag and drop alone excludes people who use the keyboard, so both ways are required.

## Where to read more
- [Moving a class, pinning and re-solving]({main}/docs/spec.md)
- [Flows]({main}/docs/architecture/flows.md)
- [Q002 Explainability]({main}/docs/quality/Q002-explainability.md)
