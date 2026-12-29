---
date: 2026-12-29
---
# A merge brought in a sentence that cites replaced numbers ([#591](https://github.com/UseYourActive/timetable-pilot/issues/591), found in review)

`main` gained a sentence in 3.1 that quoted the medians of 5.4, while the branch replaced them. The merge had no conflict there, so 3.1 and 5.4 contradicted each other.
**Rule:** after changing a measurement, and again after each merge of `main`, search all of `thesis/` (also `requirements.json` and `test-cases.json`) for the old value and for „раздел“ with the number of the changed section.
