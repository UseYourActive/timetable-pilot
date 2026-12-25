# Rules for the thesis

Short form of `template.docx`. When in doubt, read the place in `template.md`.

## Size
- **120 pages** for a master's degree, without appendices. Appendix А (source code) has at most 30 pages.
- Introduction 1-1.5 pages. Comparison of technologies (2.5) 3-4 pages, never more. Chapter 5 at least 4 pages. Conclusion 0.5-1 page.
- Pages come from content: models, requirements, decisions, results. Never from repetition, long quotations or general textbook knowledge.

## Language
- Bulgarian, third person singular, historical present („Системата проверява…“, „Разработва се…“), exact terms, one name per thing everywhere.
- Foreign abbreviations are explained at first use and listed in appendix В.
- Plain sentences that say something about this system. A paragraph that would fit any other thesis is deleted.

## Structure
- Six chapters; their titles must equal the points of the approved assignment (question T2).
- Requirements `ФИ-01`, `НФИ-01` and test cases `ТС-01` keep their number for ever and are used in design, implementation and tests.
- All 14 UML diagram types of UML 2.5.1, each with scope, notation, related requirements and an explanation. A Chen diagram for the data. Mockups of the main screens.
- The table in 5.5 connects requirement, design decision, component, test case and result. Requirements that were not met or not tested are named with the reason.

## Figures, tables, listings, formulas
- Numbered per chapter in separate sequences: `Фиг. 3.1` (caption below), `Таблица 2.1` and `Листинг 4.1` (caption above), `(5.1)`.
- Each one is mentioned and explained in the text, and readable at printed size. Own diagrams say so; borrowed ones name the source.
- A figure is added when it shows something that no other figure shows.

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

`sources` lists the files of this repository that the section describes. When one of them changes, the section has to be read again.
