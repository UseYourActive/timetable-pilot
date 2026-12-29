---
date: 2026-12-26
---
# Issue titles would have run as code on the site ([#191](https://github.com/UseYourActive/timetable-pilot/pull/191), found in review)

The status page wrote issue titles into Markdown and escaped `|`, `<` and `>`, but not `{` and `}`. VitePress compiles every page as a Vue template, so a title with an expression in double braces would run in the build, holding the token, and in every visitor's browser; one that does not parse stops the deploy. Anyone can open an issue on a public repository.
**Rule:** text from GitHub or any other outside source that goes into a page passes through `escape` in `tools/docs/status.mjs`, which also turns braces into `&#123;` and `&#125;`. Test it with a title that holds `1+1` in double braces. Docs themselves never write double braces, not even in inline code: VitePress compiles inline code too, so `npm run build` in `site/` fails.
