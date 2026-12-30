# Diploma thesis

The text of the thesis, in Bulgarian, and everything needed to turn it into the Word file that is handed in.

| File | Content |
| --- | --- |
| `template.docx` | The official template with instructions. Its styles are used for the final file. It decides whenever something else disagrees |
| `template.md` | The same text, for reading and searching |
| `outline.md` | Chapters with page targets, facts to use, and when each can be written |
| `author-list.md` | What only the author can write or decide before printing, ordered by page |
| `rules.md` | The rules of the template in short, and how we write |
| `cover.json` | Details for the title page |
| `chapters/` | One Markdown file per section |
| `requirements.json` | The requirements ФИ and НФИ, actors and use cases. The tables of section 3.1 and the traceability in 5.5 are generated from it |
| `requirements.lock` | Every requirement number ever issued; append only |
| `diagrams/` | UML diagrams as PlantUML code, shared style `style.iuml`, one example per type in `examples/` |
| `sources.md` | The list of sources, `- [key] entry`; created with the first citation |
| `words.txt` | Right words that the Bulgarian dictionary lacks: names, terms, abbreviations with a dot; one per line, sorted |
| `presentation/` | The slides of the defence with notes, the plan of the demonstration, likely questions; see [its README](presentation/README.md) |
| `out/` | The built `thesis.docx` and `thesis.pdf` (not committed) |

Build: `node tools/thesis/build.mjs --pdf` (the PDF needs LibreOffice and `python3-uno`). CI builds it for every PR
that changes `thesis/` and offers it as the artifact `thesis`. The version of `main` is on the
[thesis page](https://useyouractive.github.io/timetable-pilot/thesis) of the site: the PDF always at
<https://useyouractive.github.io/timetable-pilot/thesis/thesis.pdf> and the Word file at `…/thesis/thesis.docx`, with the
date and commit, the estimated pages against the minimum of 120, the figures against the outline and the parts not yet
written (`tools/docs/thesis.mjs`, with the numbers of `thesisState` in `tools/thesis/check.mjs`). The site is published
again after every change of `thesis/` or `tools/thesis/` on `main`; when the PDF cannot be built, the rest of the site is
still published and the page says that the file is missing. Both workflows build with the same steps,
[`.github/actions/thesis`](../.github/actions/thesis/action.yml). The markup is in [`rules.md`](rules.md#markup),
the reasons in [ADR 0013](../docs/decisions/0013-thesis-build.md). Rendered pages of the template and of the sample text:
[`docs/thesis-build/`](../docs/thesis-build/).

`node tools/thesis/requirements.mjs` checks the requirements (every feature F1-F15 covered, every field filled, no number repeated or removed) and that section 3.1 matches them; `--write` regenerates its tables. CI runs it through `node --test tools/*/*.test.mjs`. To run only the tests of the thesis tools, use `node --test "tools/thesis/*.test.mjs"` (quoted, so Node expands the glob, in bash and PowerShell alike); a directory such as `tools/thesis/` as the argument fails on Node 24 with `Cannot find module` before any test runs, and `tools/docs/node-test.mjs` rejects that form in the docs. A removed number is caught only against `requirements.lock`; deleting a requirement together with its lock line passes the check, so changes to the lock file are guarded by review.

`tools/thesis/use-case-diagrams.test.mjs` compares the use case and traceability diagrams of 3.1 (`diagrams/3.1-*.puml`) with `requirements.json`: actors, numbers and titles of the use cases, associations, the same `<<include>>`/`<<extend>>` in every diagram, and the groups of requirements per feature and use case. A change of the requirements therefore needs the diagrams drawn again.

`node tools/thesis/charts.mjs` makes the charts and own drawings of chapter 2 and the score chart of 4.3 (`diagrams/4.3-score-run`, from `data/4.3-score-run.txt`) again from the files of the repository (`data/umo/zimen/cells.json`, `docs/quality/Q001-solver-quality.md`, the official sheets in `docs/reference/`) into `diagrams/2.*.svg` and `.png`; `--numbers` prints the numbers the text quotes. The PNG needs `@resvg/resvg-js` (`npm install --prefix ~/.cache/thesis-resvg @resvg/resvg-js`, outside the repository in a directory of the user). Its test compares the numbers with those of the text.

`node tools/thesis/schema.mjs --write` generates the tables of section 4.1 and the diagrams `diagrams/4.1-schema-*.puml` from the Flyway migrations; `tools/thesis/schema.test.mjs` fails when a migration was added without generating them again. A listing is copied from the code by the build when its fence names the file (`include=`, see [`rules.md`](rules.md#markup)); a removed file or line, or more than 60 copied lines, fails the build and the test `thesis.test.mjs`.

`tools/thesis/rules-table.test.mjs` compares the rules table of 3.4.1 with `Rule.java` (class, id, number of the spec and level) and the numbers of rule classes in 3.3, 3.4.1, 4.3 and the class diagram with `META-INF/services`. It fails when a rule is added, removed or changed without the text; correct the table and the numbers by hand.

`tools/thesis/counts.test.mjs` compares the numbers of paths and operations in 3.2 and 4.2 with `openapi.yaml`, and the numbers of files that depend on Timefold in 3.4.5 with the imports. Correct the number by hand and read the sentence around it.

`node tools/thesis/screens.mjs` takes the 17 pictures of 4.4 from the running client and records the planned timetable they show in `data/4.4-screens.txt` (commit, seconds, score, broken hard rules with their causes). `tools/thesis/runs.test.mjs` compares the numbers in the text of 4.4 with that file, and the score in appendix Б with the newest 30 s run in `data/Б-manual-run.txt`. After taking new pictures, correct the text by hand. A branch that adds or changes a rule takes only `4.4-rules.png` again, with `--rules`.

The build checks the spelling of the Bulgarian text with Hunspell and the dictionary `bg_BG` (`sudo apt-get install hunspell hunspell-bg`; the dictionary of LibreOffice, GPL-2, works offline). Checked are headings, paragraphs, lists, table cells and captions; left out are the front matter, code, formulas, comments, marks `[АВТОР: …]`, citations, cross-references, web addresses, file names, words with digits or Latin letters (`ФИ-01`, `Quarkus`), abbreviations in capitals and single letters. A word that is not in the dictionary is an error with file, line and suggestions. When the word is right, add it to `words.txt` in its sorted place, each form that the text uses (`решател`, `решателя`); a word in lower case also allows it with a capital first letter. `tools/thesis/spelling.test.mjs` fails when the list is not sorted or has a word the text no longer uses. Without Hunspell the build works and warns that spelling was not checked; in CI (`CI=true`) that is an error, and the jobs `tools` and `thesis` install it.

The check names a written part that has fewer figures than the column Figures of `outline.md` plans (an error in the final build), and warns when a word of a table is longer than its column holds (Word would break it in the middle).

`node tools/thesis/diagrams.mjs` renders every `.puml` below `diagrams/` to SVG and PNG (PlantUML, downloaded and checked on first use, needs Java) and fails when one does not render, when text would print below 9 pt, when a colour other than black or white is used, when a word is not Bulgarian, when a border cuts through a text or when a start or end symbol is not filled; CI runs it before the build. A figure names the PNG; the build embeds the SVG next to it as vector. The reasons and the alternatives for the types PlantUML lacks are in [ADR 0016](../docs/decisions/0016-thesis-uml-diagrams.md).

The Word file is built from these files and is never edited by hand, except for the last personal changes of the author.

The open questions T1-T10 are in [`docs/open-questions.md`](../docs/open-questions.md).
