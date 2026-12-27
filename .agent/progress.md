# Progress #31 (edit the timetable in the grid)

## Plan
- SheetView: optional `editing` prop; classes draggable and focusable, cells are drop targets (event delegation on the table, nothing per cell), target cell marked good/bad.
- components/LessonEditor.tsx: hook useLessonEditor (select, target, preview via POST /moves preview, save with confirm on hard rule, undo = opposite move, pin/unpin, re-solve via POST /api/timetables fromTimetableId) and MovePanel UI.
- TimetablesPage: editing only for staff on a SOLVED DRAFT; weekly sheets only (part-time sheets have dated days).
- Keyboard: Enter/Space selects a class, arrows move the target (left/right = previous/next valid start, up/down = day), Escape cancels.

## Assumptions
- SheetEntry has no pinned flag; the panel offers both "Закрепи" and "Освободи".
- Undo covers the moves saved in this session (stack in memory, lost on reload).
- Playwright test is ticket #295 (needs #252).
- A 400 from `/moves` carries a Bulgarian `detail` (Moves.apply throws Bulgarian IllegalArgumentExceptions), so the editor shows it; other statuses keep `describeError`.
- Valid starts come from the contract (`TimeGrid.classStartHours`, `longClassStartHours`, optional); without them every hour that fits is offered.

## Done
- First round: SheetView editing, LessonEditor, TimetablesPage wiring, tests, docs.
- Review round 2 (designer + ui-tester on d5fb2cb):
  - ui-tester 1 (invalid starts → generic 400): contract lists valid starts; arrows, select and drop snap to them; a refused preview shows the server reason ("Това място не е допустимо: …") and marks the cell `target-refused`.
  - ui-tester 2 (stale pin message): message cleared on a new preview and at the start of every action.
  - D6.4: spinner (CircularProgress 16, aria-label „Изпълнява се“) on the button whose action runs; LinearProgress removed.
  - D6.2: „Запази преместването“ is the last, rightmost button of its row; cancel says „Отказ“ (also in the dialog).
  - D2.2: the start cell of the target shows a word: „✓ Допустимо“, „✕ Нарушава твърдо правило“, „✕ Недопустимо място“, „Проверка…“.
  - D10.1: panel sticky only from md, with maxHeight 50vh and its own scroll; on phones it is in the flow (also answers the 1440 remark about covering the grid).
  - Not changed: „Запази въпреки това“ stays color="error" (a warning that the timetable becomes infeasible; remark only).
- Review round 3 (designer D8.1 on 8776964, same as the ui-tester remark): a pin or unpin while a place is held changes the version, which re-ran the preview and that cleared the pin message. The preview no longer clears the message; a new place (moveTo: drop, arrows, select) and a new class (onSelect) do. Test 'shows the result of a pin while a place is held…' fails before the fix, passes after.
  - Remarks not acted on (no reason to reject): contrast check of the bad-target label, color="error" on „Запази въпреки това“, folding ViolationsList, focus to body while a button is disabled.
- Tests: LessonEditor.test.tsx 13 passed; full vitest 197 passed; check.mjs ok (incl. CatalogResourcesTest for the new grid fields).

## CI round (4d26542)
- ci-ok/mutation red only because the `exams-service` mutation shard was cancelled at 30 min in `tools/ci/maven-plugins.sh` (HTTP 429 for maven-dependency-plugin:3.8.1, lesson #170). No code fault; new commit (lesson entry) restarts CI.

## Next
- Nothing for the criteria. The workspace server was started before the contract change, so the new grid fields were not seen live.