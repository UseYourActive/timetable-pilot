# Diploma thesis

The text of the thesis, in Bulgarian, and everything needed to turn it into the Word file that is handed in.

| File | Content |
| --- | --- |
| `template.docx` | The official template with instructions. Its styles are used for the final file. It decides whenever something else disagrees |
| `template.md` | The same text, for reading and searching |
| `outline.md` | Chapters with page targets, facts to use, and when each can be written |
| `rules.md` | The rules of the template in short, and how we write |
| `cover.json` | Details for the title page |
| `chapters/` | One Markdown file per section |
| `diagrams/` | Diagrams as code |
| `sources.md` | The list of sources, `- [key] entry`; created with the first citation |
| `out/` | The built `thesis.docx` and `thesis.pdf` (not committed) |

Build: `node tools/thesis/build.mjs --pdf` (the PDF needs LibreOffice and `python3-uno`). CI builds it for every PR
that changes `thesis/` and offers it as the artifact `thesis`. The markup is in [`rules.md`](rules.md#markup),
the reasons in [ADR 0013](../docs/decisions/0013-thesis-build.md). Rendered pages of the template and of the sample text:
[`docs/thesis-build/`](../docs/thesis-build/).

The Word file is built from these files and is never edited by hand, except for the last personal changes of the author.

The open questions T1-T5 are in [`docs/open-questions.md`](../docs/open-questions.md).
