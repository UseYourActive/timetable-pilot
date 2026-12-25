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
| `requirements.json` | The requirements ФИ and НФИ, actors and use cases. The tables of section 3.1 and the traceability in 5.5 are generated from it |
| `requirements.lock` | Every requirement number ever issued; append only |
| `diagrams/` | Diagrams as code |

`node tools/thesis/requirements.mjs` checks the requirements (every feature F1-F15 covered, every field filled, no number repeated or removed) and that section 3.1 matches them; `--write` regenerates its tables. CI runs it through `node --test tools/*/*.test.mjs`. A removed number is caught only against `requirements.lock`; deleting a requirement together with its lock line passes the check, so changes to the lock file are guarded by review.

The Word file is built from these files and is never edited by hand, except for the last personal changes of the author.

The open questions T1-T5 are in [`docs/open-questions.md`](../docs/open-questions.md).
