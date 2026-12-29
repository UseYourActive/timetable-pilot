# Presentation for the defence

| File | Content |
| --- | --- |
| `defence.pptx` | The slides with the notes of the speaker. Built from `slides.md`; not edited by hand |
| `slides.md` | Titles, points, figures, times and notes of the slides |
| `demo.md` | The demonstration of two minutes: preparation, steps, and what to do when it fails |
| `questions.md` | Likely questions with answers, each with its section and file |

Planned for 10 minutes with the demonstration inside, until the allowed time is known (question T10 in
[`docs/open-questions.md`](../../docs/open-questions.md)). Slides 14 and 15 are a reserve and are not part of the time.

`node tools/thesis/slides.mjs` builds the file again, `--check` says whether it is up to date. A slide starts with `## title`, then
`time: m:ss`, optionally `layout: side | wide | text | cover`, `figure: <name>` (a figure of the thesis from `diagrams/`; its number is
added by the build), `crop: left top right bottom` in percent, the points (`- `) and the notes (`> `).
`tools/thesis/slides.test.mjs` checks that the file is up to date, that there are 10 to 15 slides, that every number of the slides and
answers is in the thesis, that the notes can be spoken in the planned time, and that every answer names sections and files that exist.

After a change, look at each slide: `soffice --headless --convert-to pdf thesis/presentation/defence.pptx`.

`node tools/thesis/demo.mjs` prepares the data of the demonstration on a running system, `--rehearse` goes through its steps.
