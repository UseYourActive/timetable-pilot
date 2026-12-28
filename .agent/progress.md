# Progress #117
- [x] chapter 1: thesis/chapters/1-introduction.md (1.1-1.4, estimate 1.45 p., PDF ≈1.3 p.: page 7 full + 12 lines of page 8)
- [x] chapter 6: thesis/chapters/6-conclusion.md (6.1-6.4, estimate 0.997 p., PDF one page, 31 of 38 lines)
- [x] build `node tools/thesis/build.mjs --pdf`: 0 errors; tests of tools/thesis 103 pass; check.mjs ok
Assumptions:
- Subsections follow template.md (1.1-1.4, 6.1-6.4).
- Section references in the conclusion are given as bare numbers in brackets, e.g. (5.4).
- Motivation and personal contribution: a draft sentence followed by an [АВТОР: …] mark.
- The concrete situation of the intro is the note „Добрич-Варна до 9:15“ from data/ai-sit.json; how УМО works today stays open (T6).
Dead ends: none. PDF needs `sudo apt-get install libreoffice-writer-nogui python3-uno poppler-utils` (after apt-get update).
