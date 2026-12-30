# Design guide of the client

How every page of the web client looks and behaves, so that pages built for different tickets look
like one application. The values live in one Material UI theme,
[`frontend/src/theme.ts`](../frontend/src/theme.ts); this page says what the theme cannot say.
A review that rejects a page names the rule it breaks (for example "D7.2"); everything else is a remark.

Each rule has an **example** and a **check**: a question a reviewer answers with yes or no by looking
at the page or its code. A page that keeps a rule on purpose not, names the rule and the reason in a
comment next to the code (`// design D5.1 exception: ...`).

The one fixed exception is the **timetable sheet** (`frontend/src/components/SheetView.tsx`). It
follows the official layout ([example](reference/example-timetable.png)), the same as the HTML
export and the print: Times New Roman, black lines, grey even weeks. The theme does not reach it,
and `SheetView.test.tsx` proves that it renders the same under the theme as before it.

## D1. Who uses the pages and for what

| Who | What they do | How | What follows |
| --- | --- | --- | --- |
| Planners and staff of the faculty | import teaching loads, generate, compare, correct and publish timetables | for hours, on a desktop screen, with mouse and keyboard | dense pages, nothing that moves or blinks, every action by keyboard too |
| Students and teachers (visitors) | find and read their published timetable | for a minute, often on a phone | the timetable page works at 360 px width, filters before the sheets |
| Examiners of the thesis | judge the application within minutes | desktop, once | the main path of each page is visible without scrolling |

- **D1.1** A page has one purpose that its title says. *Example:* "Генериране на разпис (редовно и
  задочно обучение)". *Check:* does the first card start with a title that names the task?
- **D1.2** Staff pages are shown only to the roles staff and admin; a visitor sees only "Моят разпис",
  "Разписи" and "Изпити".
  *Check:* is the tab inside `staff && ...` in `App.tsx`?

## D2. Colours

All colours come from `colors` and the palette in `theme.ts`. A page never writes a colour of its own
(`#…`, `rgb(…)`, `red`); it uses `color="primary"`, `color="text.secondary"`, `severity="error"` or
`colors.…`. Every pair below reaches WCAG 2.2 AA, proven by `frontend/src/theme.test.ts`.

| Name | Value | Used for | Contrast (on) |
| --- | --- | --- | --- |
| primary | `#1f3a68` | header, contained buttons, links, focus | 11.3:1 with white |
| secondary | `#f2b705` | marker of the selected tab only | 6.2:1 on primary |
| text | `#1b1f24` | all text | 16.6:1 on paper |
| textSecondary | `#4b5563` | hints, helper texts, counts | 7.6:1 on paper |
| page | `#f5f6f8` | behind the cards | – |
| paper | `#ffffff` | cards, tables, dialogs | – |
| tableHead | `#eef1f5` | head row of a table | text 14.6:1 |
| divider | `#d0d5dd` | lines that only separate | – (no control) |
| controlBorder | `#6b7280` | border of a text field or a select | 4.8:1 on paper (≥ 3:1, WCAG 1.4.11) |
| error / warning / info / success | `#b3261e` / `#8a5300` / `#0b5cad` / `#1e6b34` | messages, chips, destructive buttons | 6.3–6.7:1 with white |
| availability | `#e57373` / `#ffb74d` / `#81c784` | cells "unavailable / unwanted / preferred" of a teacher | text 5.5–9.6:1 |

- **D2.1** No colour literal outside `theme.ts` and `SheetView.tsx`. *Example:* the availability grid
  takes `colors.availability`. *Check:* `grep -nE "#[0-9a-fA-F]{3,6}\b" frontend/src --include=*.tsx`
  finds nothing else.
- **D2.2** Colour never carries a meaning alone: a coloured state also has a word or an icon.
  *Example:* the chip "твърдо" next to a broken hard rule, the label "Неудобно" in an availability
  cell. *Check:* would the page still be understood in greyscale?
- **D2.3** A new colour pair goes into `theme.ts` and into the list of `theme.test.ts` in the same PR.
  *Check:* does the test list the pair?

## D3. Type

One family (`FONT_FAMILY`: Segoe UI, Roboto, Noto Sans; all have Cyrillic), base 14 px. Sizes come
only from a Typography variant:

| Variant | Size / weight | Used for |
| --- | --- | --- |
| `h5` | 22 px / 600 | title of a page that stands alone (login) |
| `h6` | 18 px / 600 | title of a card; the name of the application in the header |
| `subtitle1` | 16 px / 600 | title of an item inside a card (a dataset in Import) |
| `body1` | 16 px | text of fields and sentences |
| `body2` | 14 px | table cells, hints under a title, counts |
| `caption` | 13 px | the smallest text; helper texts of fields |
| `button` | 14 px / 600, sentence case | buttons and tabs |

- **D3.1** No `fontSize` in `sx` or `style`; choose a variant. *Check:* `grep -rn fontSize frontend/src/pages frontend/src/components`
  finds nothing outside `SheetView.tsx`.
- **D3.2** Nothing smaller than 13 px outside the timetable sheet. *Check:* the smallest variant used is `caption`.
- **D3.3** Buttons and tabs keep sentence case (the theme turns capitals off); Bulgarian in capitals
  is hard to read. *Example:* "Генерирай", not "ГЕНЕРИРАЙ". *Check:* no `textTransform` in a page.

## D4. Spacing

One step is 8 px (`theme.spacing(1)`). Distances are written as steps (`p: 2`, `gap: 1`), never in pixels.

- **D4.1** A card has `p: 2` (16 px); cards on a page are 3 steps apart (`Stack spacing={3}`);
  fields in a row are 2 steps apart. *Example:* `GeneratePage.tsx`. *Check:* are all distances
  steps of the theme, and are the cards of a page equally apart?
- **D4.2** The page has the width of the window (`Container maxWidth={false}`, `py: 3`); a form on
  its own is at most 640 px wide (`maxWidth: 640`). *Example:* the settings card. *Check:* does a
  short form stretch over a wide screen?

## D5. Tables

The theme makes every `Table` small (rows of 33 px) with a grey head row in bold.

- **D5.1** A list of many things is a `Table`, not a list of cards. *Example:* "Генерирани разписи".
  *Check:* do more than five similar items appear as cards?
- **D5.2** Numbers align right, text left; the unit is in the head, not in each cell. *Example:*
  "Неразпределени" in the run table. *Check:* look at a column of numbers.
- **D5.3** More than 50 rows or 10 sheets render in pages with "Покажи още" (`PAGE` in
  `TimetablesPage.tsx`), so a large run stays fast (Q005). *Check:* does the page render every row at once?
- **D5.4** A table wider than the screen scrolls inside its card (`overflowX: 'auto'`), the page
  never scrolls sideways. *Check:* at 360 px, does the window scroll horizontally?

## D6. Buttons

| Kind | When | Example |
| --- | --- | --- |
| `variant="contained"` (primary) | the one main action of a card | "Генерирай", "Запази", "Публикувай" |
| `variant="outlined"` | a second action that is still frequent | "HTML експорт", "Покажи още" |
| `variant="text"` (default) | small actions inside a table row or a message | "Спри", "Опитай отново" |
| `color="error"` | an action that removes or withdraws; always with a confirmation dialog | "Отмени публикуването" |

- **D6.1** At most one contained button per card. *Check:* count them.
- **D6.2** Order: the main action comes last in a row of fields, right after the fields it uses; in
  a dialog the buttons are right-aligned, "Отказ" first, the action last. *Example:* the publish
  dialog in `PublicationActions.tsx`. *Check:* is the main action the rightmost button?
- **D6.3** A button says what it does as a verb ("Запази", "Импортирай"), not "OK" or "Да".
  An icon only goes in front of the word (`startIcon`), never alone without `aria-label`.
  *Check:* read the labels aloud.
- **D6.4** While an action runs, its button is disabled and shows a `CircularProgress` of 16 px;
  it is never hidden. *Check:* click and look at the button.

## D7. Forms

- **D7.1** Every field has a visible `label` in Bulgarian; a hint goes into `helperText`, not into the
  placeholder. *Example:* "Първи учебен ден на семестъра" with the hint about week 1. *Check:* is
  every field named while it holds a value?
- **D7.2** Fields are small (`size="small"`, the theme's default) and arranged in the order the user
  fills them. Enter in the last field triggers the main action (`<form onSubmit>`). *Example:* the
  login page. *Check:* can the form be filled and sent with Tab and Enter only?
- **D7.3** A field that is wrong shows `error` and a `helperText` that says how to fix it; the main
  action stays disabled until the form is valid. *Check:* enter a wrong value.
- **D7.4** Dates are shown as `ДД.ММ.ГГГГ г.` with the helpers of `frontend/src/lib/format.ts`, never as ISO.

## D8. Messages

- **D8.1** A message is an `Alert` in the card where it belongs, under the action that caused it.
  `success` after a save, `error` with the server's `detail` (`describeError`), `warning` for a result
  that works but is not good, `info` for a state the user should know. *Example:*
  "Всички задължителни правила са спазени." *Check:* does each server call show success or error?
- **D8.2** An error says what happened and what to do, in full sentences, without codes or stack traces.
  The number of the request at the end („Номер на заявката: …“, #383) is the exception: the user reports the failure with it.
  *Example:* "Разписите не могат да бъдат заредени. …" *Check:* can a planner act on it?
- **D8.3** No snackbar that disappears by itself for errors; the user must be able to read it.

## D9. Empty and loading states

- **D9.1** Empty: an `Alert severity="info"` with one sentence that says what to do next.
  *Example:* "Няма генерирани разписи. Импортирайте данни и стартирайте генериране." *Check:*
  open the page with no data: is there a next step?
- **D9.2** Loading of a page or a list: `LinearProgress` at the top of its card, or a
  `CircularProgress` with an `aria-label` when it replaces the content. Fields keep their place,
  so the page does not jump. *Check:* slow the network: does anything move when the data arrives?
- **D9.3** A solver that runs shows its progress in the table (`LinearProgress variant="determinate"`)
  and its best result so far, not a spinner.

## D10. Layout on a phone

- **D10.1** Every page works at 360 px width: rows of fields wrap into one column
  (a `Stack` whose `direction` is `column` below the breakpoint `md` and `row` from it), the header tabs scroll. *Example:*
  [the timetables page on a phone](design/timetables-phone.png). *Check:* at 360 px, is every
  control reachable without zooming?
- **D10.2** Touch targets are at least 24 × 24 px (WCAG 2.5.8); the small fields and buttons of the
  theme are 36–40 px high. *Check:* measure the smallest control.
- **D10.3** The timetable sheet keeps its official layout and scrolls sideways inside its card (D5.4).
  While it is wider than the card, it can be reached with Tab, shows a focus ring of 2 px in the primary colour and
  scrolls with the arrow keys; a sheet that fits is no Tab stop (`ScrollArea.tsx`, WCAG 2.1.1 and 2.4.7). *Check:*
  at 390 px, do Tab and the right arrow key show the last hours of the day?

## Good examples for each kind of page

Taken with the sample data (`data/ai-sit.json`) at 1366 × 900 px and the theme of this guide.

| Kind of page | Example | What to copy |
| --- | --- | --- |
| Reading large results: filters, then content | ![Разписи](design/timetables.png) | filters in one card, a count sentence, sheets in pages |
| An action with its runs | ![Генериране](design/generate.png) | fields and the one main button in a row, a dense table under it |
| Upload and a list of what came in | ![Импорт](design/import.png) | one upload button, one card per dataset with a small table |
| A short form | ![Настройки](design/settings.png) | at most 640 px, labels and hints, the save button last, a message under it |
| Choose, then edit in a grid | ![Преподаватели](design/teachers.png) | the choice first; the grid appears only when something is chosen |
| The same on a phone | ![Разписи на телефон](design/timetables-phone.png) | fields in one column, the sheet scrolls inside its card |

## What differs today without a reason

Found while taking the pictures; the pass over the pages (#218) brings them in line. Pictures of every page
before and after, at 1280 and 390 px, are in [`design/pass-218/`](design/pass-218/)
(`DESIGN_SCREENSHOTS=<dir> npm run design:scan` takes them); `states/` there shows the messages of failed and empty
answers in their cards.

Repaired by #218:
- `ImportPage.tsx` `fontSize: 13` and `AvailabilityGrid.tsx` `fontSize: 12` are now `body2` and `caption` (D3.1).
- `SettingsPage.tsx` has a loading bar, an error with "Опитай отново", dates as `ДД.ММ.ГГГГ`, a form of at most
  640 px and one card per task (D4, D6.1, D7.4, D8.1, D9.2).
- `ImportPage.tsx` has loading, empty and error states in Bulgarian, and its tables scroll inside their card at
  390 px (D5.4, D8.2, D9.1).
- The loading bar of every card lies over its top edge (`CardProgress.tsx`), so nothing moves (D9.2).
- "Разписи" and "Изпити" say that there is nothing only after the server has answered (D9.1, D9.2).
- The messages of "Разписи", "Изпити" and "Моят разпис" are in the card they belong to, none lies on the page
  between the cards: a run that still generates, a failed load, a search without a match, no published timetable,
  the note about the example (D8.1).
- An error lies under the button that caused it: a failed "Спри" in the card of the runs ("Генериране", "Изпити"),
  scrolled into view when the list is long (`ActionError.tsx`), a failed "Закрепи" under the buttons of the class,
  a refused login under "Вход" (D8.1).
- A failed load of the substitutions on "Генериране" and of the calendar addresses on "Моят разпис" is an error
  message, not a missing card or link, and every load error names what could not be loaded (D8.1, D8.2).
- Every button that calls the server is disabled and shows a spinner of 16 px while it runs (D6.4).
- A wrong date, a missing name or an end before the start is marked at its field in Settings, and the save stays
  off until it is right (D7.3). "Генерирай" and the non-teaching days also answer Enter (D7.2).
- Tables of more than 50 rows come in pages with "Покажи още" (`ShowMore.tsx`), also the exams of a schedule (D5.3).
- Text columns and their heads align left, "Неразпределени" and "Седм." right (D5.2).
- Cards are 3 steps apart and fields 2 steps on every page, the login card has `p: 2` (D4.1), and rows of fields
  become one column below `md` (D10.1).
- "Разписи" has a title, and the cards of "Моят разпис" use `h6` (D1.1, D3). Substitutions show Bulgarian dates (D7.4).
- Accordions and alerts no longer take the outline of a card (`theme.ts`), and the exam days are sections, not
  cards (detector rule `nested-cards`, D4.1); long hints are at most 640 px wide (`line-length`).

- The non-teaching days are typed as `ДД.ММ.ГГГГ`, not in the date field of the browser, and an empty list is an
  info message (D7.4, D9.1).
- The explanation of a run on Generate shows a loading bar and, when it fails, an error in Bulgarian (D8, D9.2).

- An edit conflict on "Разписи" shows the server's reason and the button "Зареди отново" (#557), a failed
  run says what to do instead of the text of the exception, and no error shows an HTTP code (D8.2).
- Every empty message names a next step, also "Изпити" for a visitor and a search or filter without a match (D9.1).
- Dates inside the texts of the server (examples of a broken rule, ignored wishes, refusals) are written as `ДД.ММ.ГГГГ г.`
  (`withReadableDates`, D7.4).
- The button for the session file is a verb, "Избери файл на сесия" (D6.3), and the built-in texts of the selection
  lists ("Няма съвпадения", "Изчисти") are Bulgarian through `theme.ts`.
- The week switcher of "Моят разпис" holds its place while the term loads, and the sheets wait for it (D9.2, #483).
- The week on "Преподаватели" waits for the list "От перфокартата" above it, and stays when that list is loaded again after a failure (D9.2, #900).
- A switch with the keyboard focus has a ring in `primary` (`theme.ts`); the built-in circle is white on white.

Kept on purpose:
- Titles: the login page uses `h5`, all other cards `h6`, and Import uses `subtitle1` for its items; this
  is the order of D3, kept. The public search ("Моят разпис") has an `h5` above its cards, as a start page.
- The non-teaching days (`NonTeachingDays.tsx`): the head of the column is the visible label of its fields and one
  sentence above the table gives the date format (D7.1), because a label and a hint in each of about thirty rows
  would double the height of the table. All rows are shown (D5.3), because the list is checked and saved as a whole.
- The exams of a schedule and "Моите изпити" are a list by date, not a table (D5.1): a day has few exams, and it reads better on a phone.
- "Покажи разписа" of the public search stays enabled while the field is empty (D7.3): a visitor who presses it
  reads at the field what is missing.
- Five failed calls show no message (D8.1): without `/api/term` (`SearchPage.tsx`, also after 5 s) the public search shows the whole
  term instead of one week, and nothing blocks the search. With the others the user misses nothing: without
  `/api/time-grid` (`App.tsx`) the client uses the same official grid it has built in, and `/example.json` (`SearchPage.tsx`) exists only on the
  online version with sample data, so anywhere else its absence is normal. The publish dialog
  leaves out the time of the timetable it compares with (`ChangeSummary.tsx`), and a logout without a connection
  (`session.ts`) ends the session in the browser anyway.
- An error shows the sentence of the client for its HTTP status (`describeError`), not every `detail` of the server
  (D8.1): some details are in English or name versions and ids, which D8.2 forbids. A `detail` is shown where the
  server writes it for the user: a refused place of a class or an exam, an edit conflict (its version numbers
  are accepted, #557), the non-teaching days and the wishes of a teacher. A refused session from the imported data
  (`ExamSessionForm.tsx`, #884) shows only a `detail` that is Bulgarian throughout (`isBulgarian`), such as a period
  that is too long; an English one gets a sentence of the client.
- "В тези данни няма курсови проекти.", "Няма отсъствия с дати.", "Няма предстоящи изпити.", "Няма седмични заетости от перфокартата."
  and "Няма нарушени правила." name no next step (D9.1):
  they are results, and there is nothing to do.
- The dialogs of publishing say "Назад", not "Отказ" (D6.2): next to "Отмени публикуването" "Отказ" could mean either.
- "Вход", "Изход", "HTML експорт", "Отказ" and "Назад" are not verbs (D6.3): they are the usual names of these actions.
  "Към публикуваните разписи" on the login page and "Към генериране" in the message after an import name the page
  they lead to.

## What a script measures

The job `design` of `ci.yml` scans the rendered pages with the Impeccable detector on every PR that changes the
client and comments its findings ([Q009](quality/Q009-design-detector.md)). All four useful rules
block the merge: low contrast (`low-contrast`, D2), too small text (`tiny-text`, D3.2), a card inside a card
(`nested-cards`, D4.1) and too long lines (`line-length`, D4.2). A case that this guide allows on purpose is written
above under "Kept on purpose" and in `EXCUSED` of `tools/design/rules.mjs`; there is none now. Taste stays with the
reviewer.

## How the guide changes

A value changes in `theme.ts` and in the tables above in the same PR; a new colour also in
`theme.test.ts`. A new rule gets the next number of its section, an example and a check.
