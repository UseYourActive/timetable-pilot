---
date: 2026-12-29
---
# A placeholder in angle brackets broke the site build (2026-12-29, [#556](https://github.com/UseYourActive/timetable-pilot/issues/556), docs check)

`docs/spec.md` described a text of the client with a placeholder like `<date and time>` outside of inline code. Vue read it as an HTML element, and the `docs` job ended with "Element is missing end tag"; the quick check does not build the site. It happened again with `<number>` in #383.
**Rule:** in Markdown, name a placeholder in words or write it as inline code, never in bare angle brackets. After a change of `docs/`, run `npm run build` in `site/`.
