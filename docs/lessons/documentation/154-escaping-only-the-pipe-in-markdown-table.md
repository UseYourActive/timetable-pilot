---
date: 2026-12-26
---
# Escaping only the pipe in Markdown table cells ([#154](https://github.com/UseYourActive/timetable-pilot/issues/154), CodeQL)

Two table writers changed `|` to `\|` but left `\` alone, so a text with `\|` became `\\|`: an escaped backslash and a bare pipe, which splits the cell. CodeQL reported it as `js/incomplete-sanitization`.
**Rule:** an escape escapes its own escape character too, in one pass: `.replace(/[\\|]/g, '\\$&')`.
