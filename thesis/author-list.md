# List for the author

What is left before the thesis is printed, ordered by page. The pages are those of the PDF built on 2026-12-29 (265 pages, 232 of them
before the appendices and the list of sources); they move a little when text changes, so search for `[АВТОР`. Handing in: **2027-01-08**, printed and bound.

## Places in the text

| Page | Section | What is needed |
| ---: | --- | --- |
| 1 | Title page | Compare title, names, titles, faculty number and department with the signed assignment; the data is in `cover.json` |
| 2 | Оригинално задание за дипломна работа | Replace the page with the signed sheet. It stands alone, so nothing else moves |
| 8 | 1.2 | Mark: confirm or rewrite the personal motivation; say how УМО makes the timetable today (question T6) |
| 11 | 2.1.1 | Mark: do the departments send the perfokarta to УМО, and does УМО plan from it (the dashed arrow of figure 2.1)? With which tool, how many people, how long, how do changes arrive (T6)? |
| 60 | 3.1.2 | Mark: is the number of staff who work at the same time small, or which number is it (T8)? |
| 78 | 3.3.4 | Mark: which decision was the hardest and why, and what you would do differently today (T9) |
| 231 | 5.5.3 | Mark: will the calendars be imported by hand in Google Calendar and Outlook, and the client tried in Firefox and Edge, before the defence? With which result? If yes, ФИ-24, НФИ-12 and part of НФИ-13 change in `test-cases.json` |
| 232 | 6.4 | Mark: confirm your own contribution; decide on the declaration about help from tools (T1) |
| 233 | Използвани източници | The style of the entries (T5) |
| 244, 255 | Приложения Б and В | Keep them only if the supervisor wants them (T3) |

## Decisions that wait for the supervisor (#105)

- T1: must help from software tools with the text be declared, and how?
- T3: are appendices Б (manual) and В (abbreviations, summary, lists) wanted?
- T4: can the public draft on GitHub cause trouble in the plagiarism check?
- T5: which standard for the list of sources?
- T10: how long may the presentation take, and is the demonstration part of it? Used until answered: 10 minutes in all.

The questions with the values used meanwhile are in [`docs/open-questions.md`](../docs/open-questions.md).

## Last steps

1. Answer the marks in `chapters/`, then run `node tools/thesis/build.mjs --pdf --final`: it fails while a mark is left.
2. Open `out/thesis.docx` in Word, press Ctrl+A and F9 (twice) so that contents, lists and numbers are filled in, and page through it once: Word breaks some pages differently from the PDF.
3. Put in the signed assignment, export the PDF and print that file.

## Before the defence

1. Answer the two marks `[АВТОР` in `presentation/questions.md` (questions 29 and 30).
2. Speak the slides of `presentation/defence.pptx` with their notes and a watch, and rehearse `presentation/demo.md` on the computer of the defence.
3. Open `defence.pptx` once in PowerPoint on that computer; it was checked with the Open XML validator and LibreOffice.
