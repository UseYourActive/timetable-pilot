---
date: 2026-12-26
---
# HTML comments that spanned lines ([#155](https://github.com/UseYourActive/timetable-pilot/issues/155), found by CodeQL)

The thesis tools removed comments with `<!--.*-->`, so a comment over two lines reached the document and the template check.
**Rule:** match a comment as `<!--[\s\S]*?--!?>`, over the whole text and not line by line, and test it with a comment over several lines.
