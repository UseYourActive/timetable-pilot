# Rules for the thesis

Short form of `template.docx`. When in doubt, read the place in `template.md`.

## Size
- **At least 120 pages** for a master's degree, without appendices. This is the minimum; the plan in `outline.md` is higher. Appendix А (source code) has at most 30 pages.
- Introduction 1-1.5 pages. Comparison of technologies (2.5) 3-4 pages, never more. Chapter 5 at least 4 pages. Conclusion 0.5-1 page.
- Pages come from content: models, requirements, decisions, results. Never from repetition, long quotations or general textbook knowledge.

## Language
- Bulgarian, third person singular, historical present („Системата проверява…“, „Разработва се…“), exact terms, one name per thing everywhere.
- Foreign abbreviations are explained at first use and listed in appendix В.
- Plain sentences that say something about this system. A paragraph that would fit any other thesis is deleted.
- Spelling is checked by the build against the Bulgarian dictionary (Hunspell `bg_BG`). Correct the word; only a right name or term goes into `words.txt`, sorted. Style and grammar are not checked.

## Structure
- Six chapters; their titles must equal the points of the approved assignment (question T2).
- Requirements `ФИ-01`, `НФИ-01` and test cases `ТС-01` keep their number for ever and are used in design, implementation and tests.
- All 14 UML diagram types of UML 2.5.1, each with scope, notation, related requirements and an explanation. A Chen diagram for the data. Mockups of the main screens.
- The table in 5.5 connects requirement, design decision, component, test case and result. Requirements that were not met or not tested are named with the reason.

## Figures, tables, listings, formulas
- Numbered per chapter in separate sequences: `Фиг. 3.1` (caption below), `Таблица 2.1` and `Листинг 4.1` (caption above), `(5.1)`.
- Each one is mentioned and explained in the text, and readable at printed size. Own diagrams say so; borrowed ones name the source.
- The least number of figures per part is in `outline.md`. A process, a structure, a comparison of numbers or a screen is shown, not only described. Every figure shows something that no other figure shows.
- UML diagrams are PlantUML files in `diagrams/` that include `style.iuml`: black on white, Bulgarian text (UML keywords and names from code stay as they are), at most 650 px wide and 930 px high so the text prints at 9 pt or more, and no border cuts through a text. Copy the notation from the example of the type in `diagrams/examples/` (ADR 0016).

## Sources
- One numbered list, cited as `[3]` or `[1; 2]`. Web sources with visible address and date of access.
- Only sources that were opened and that say what the text claims. Nothing is invented: no page number, year, author or quotation.

## Facts
- Every statement about the system matches the code on `main`. Every number comes from a run or a file that is named in the section's `sources`.
- What is not built is not described as built. Weaknesses are reported.
- What only the author can say (motivation, own contribution, personal conclusions) is drafted and marked `[АВТОР: …]`. The final check fails while a mark is left.
- The way of working is described truthfully. Whether help with the text has to be declared is question T1.

## Section files
`chapters/<number>-<name>.md` starts with:

```yaml
---
section: '3.2'
title: Архитектура на системата
pages: 6
sources: [docs/architecture/README.md, docs/architecture/model.c4]
---
```

`sources` lists the files of this repository that the section describes. When one of them changes, the section has to be read again. `checked: 2026-12-29` is the day on which the whole section was last compared with its sources; renew it after reading, also when no word had to change. When `main` was merged on the same day, add its commit (`checked: 2026-12-29 1cfa4b48`).

One name per thing: „решател“ (solver), „задължително“ and „препоръчително“ (HARD, SOFT), „прозорец“ (gap in a day), „отменен“ (cancelled), „ADR 0001“ (decision record), „услуга за удостоверяване“ (`timetable-auth`), „услуга за експорт“ (`timetable-export`), „клиент“ (`frontend`), „журнал“ (log), „учебен разпис“ (the „учебно разписание“ of the assignment). The dash between words is „–“, a negative number has „−“ outside code, and a space stands before „%“. Section 3.1 says once which other words the client shows.

## Markup
The build (`node tools/thesis/build.mjs [--pdf] [--final]`, ADR 0013) understands this Markdown and nothing more:

| Write | Becomes |
| --- | --- |
| `#`, `##`, `###` | Heading 1-3 (numbered by Word); in an appendix (`section: 'А'`) `#` is Appendix Heading |
| `####` | Supplement Heading |
| `- item`, `1. item` | List Bullet, List Number |
| `**bold**`, `*italic*` | bold, italic |
| `![Caption](diagrams/x.png){#fig:name}` | Figure Image and Figure Caption `Фиг. 3.1` below (PNG or JPEG) |
| `Table: Caption {#tbl:name}` and a pipe table | Table Caption `Таблица 2.1` above, header row repeated |
| `Listing: Caption {#lst:name}` and a fenced code block | Listing Caption `Листинг 4.1` above, Code Example |
| `Listing: Caption {#lst:name}` and an empty fence `` ```java include=path from="text" to="text" `` | a listing copied by the build from the file of the repository, from the first line containing `from` to the next containing `to`; at most 60 lines (`LISTING_LINES`), because a `to` that moved copies far too much; a missing file or line and a longer listing fail the build and `tools/thesis/thesis.test.mjs` |
| `$$ P = N / M $$ {#eq:name}` | Example Equation with `(5.1)` on the right |
| `@fig:name`, `@tbl:name`, `@lst:name`, `@eq:name` | a cross-reference field (`Фиг. 3.1`; for formulas only `5.1`) |
| `[@key]`, `[@a; @b]` | `[3]`, `[1; 2]` from `sources.md` (`- [key] entry`), numbered by first citation |
| `<!-- note -->` on lines of its own | nothing; it ends the paragraph, list or table before it, also when it follows that text without an empty line. Inside a fenced code block it is code and is printed. A comment with text on the same line is printed, so the check reports it as an error with file and line |

The output goes to `thesis/out/` (not committed). The check prints `file:line: level: message`; errors fail
the build. `--final` turns the marks `[АВТОР: …]`, the placeholders of `cover.json` and overlong sections into errors.
