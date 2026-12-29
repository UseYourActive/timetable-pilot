---
status: accepted
date: 2026-12-25
decision-makers: backend developer (ticket #106)
---

# Thesis build: WordprocessingML written into a copy of the template

## Context and Problem Statement

The thesis has more than 120 pages and some 40 figures. Its Word file must use the styles of the official
`thesis/template.docx`, number figures, tables, listings and formulas per chapter, and keep cross-references,
contents and lists as Word fields, so that the text can change until the last day. A PDF is needed on Linux.

## Considered Options

1. **Pandoc** with `template.docx` as reference document.
2. **Own writer**: copy the template package and write `word/document.xml` directly (Node, no dependencies).

## Decision Outcome

Chosen option 2, because:

- Pandoc takes only the style definitions of a reference document. Captions per chapter
  (`STYLEREF 1 \s` + `SEQ … \s 1`), the `TOC` fields with `Appendix Heading` and `References Heading`, the title
  page and the lists of figures and tables would need Lua filters and raw OpenXML anyway; the custom styles of the
  template (`Figure Caption`, `Table Caption`, `Listing Caption`, `Code Example`, …) are not used by Pandoc.
- The own writer reuses the template: `styles.xml`, footer, font table, theme and the section properties are copied
  unchanged, the title page paragraphs are taken from the template and filled from `cover.json`. Styles are
  referenced by their names and resolved to the template's ids, so no setting is copied. Two parts get one addition
  each and are therefore not byte-identical: `numbering.xml` gets a `<w:num>` on the template's bullet
  `abstractNum`, because the template's own `List Bullet` numbering renders as "Глава 1", and `settings.xml` gets
  `<w:updateFields>`, so that Word updates the fields when the file is opened. The equality test leaves these two
  parts out.
- It runs with Node 26 alone, like the other `tools/`, and its tests run in the existing `tools` CI job.

The writer supports the Markdown that `thesis/rules.md` describes, nothing more.

Table columns get `240 + 140 × longest word` twips and share the rest of the page (`columnWidths`); the check warns
about a word only when it is longer than the column the build gives it, with the same letter width, margin and words
(#454), so its warnings point at words Word really breaks.

### PDF

LibreOffice (headless, `tools/thesis/pdf.py` through UNO) updates the contents and lists and exports the PDF.
LibreOffice cannot evaluate `STYLEREF 1` and ignores the restart of `SEQ … \s 1`, so the PDF is made from a copy in
which the chapter numbers are plain text and each sequence has an explicit value (`\r`). The `.docx` keeps the fields.

Fonts: Liberation Serif has the widths of Times New Roman, so normal text breaks into the same lines.
No free font has the widths of Consolas; fontconfig falls back to DejaVu Sans Mono (about 0.60 em instead of
0.55 em), so long code lines wrap earlier. Cambria Math falls back to DejaVu Math TeX Gyre (formulas only).

The page count of the PDF is expected to differ from Word by line and page breaks only: at most about 2 % of the pages
(2 of 120), more where many listings fill whole lines. This is an estimate, not a measurement; it is checked against
Word with the first full draft. The page targets of the check are based on Word's layout.

### Figures

Charts and own drawings are SVG written by `tools/thesis/charts.mjs` from the data in the repository and turned into
PNG with resvg (no browser, no LibreOffice), so that their numbers can be made again and tested against the text.
Official sheets are cut and marked in the same script; the original PNG stays in `docs/reference/`.

### Spelling

The Bulgarian text is checked with Hunspell and the dictionary `bg_BG` of LibreOffice (Debian package
`hunspell-bg`, GPL-2), offline, in `tools/thesis/spelling.mjs` (ticket #211). LanguageTool would check grammar as
well, but needs Java and a large download, and grammar and style are judged by the reviewer. Only prose is checked:
code, formulas, comments, marks of the author, citations, references, addresses, file names, words with digits or
Latin letters and abbreviations in capitals are left out. Right words that the dictionary lacks are in
`thesis/words.txt`. Without Hunspell the build warns; with `CI=true` it fails, so CI always checks. On the text of
chapters 2-4 (28 files) the dictionary found 2 real mistakes and 63 right terms or names, which went into the list.

### Publishing (#212)

The steps that build and check the thesis are written once, in the composite action `.github/actions/thesis`, and
used by the `thesis` job of `ci.yml` and by `pages.yml`. The site is published after every change of `thesis/` or
`tools/thesis/` on `main`; its step builds the thesis with `continue-on-error`, then `tools/docs/thesis.mjs` copies
`thesis.pdf` and `thesis.docx` to `docs/public/thesis/` and writes the page `thesis.md`. The PDF is therefore always at
`/timetable-pilot/thesis/thesis.pdf` on the public site. A file that was not built is not linked, and the page says
that it is missing; the rest of the site is published all the same. The numbers of the page come from `thesisState`
of `tools/thesis/check.mjs`, the same function the check uses, and the link check of the site covers both files.
Branches are not published. The author agreed to publish the draft on the public site.

### Consequences

- Good: Word updates every number, reference, the contents and the lists (`updateFields` is set, Word asks on opening).
- Good: equal input gives an equal file; tests compare the structure and the template parts byte for byte.
- Bad: formulas are a single run of text in an OMML block, not a full math layout; complex formulas are images.
- Bad: captions inside appendices count with the chapter number of the last chapter (`STYLEREF 1`), as in Word.
