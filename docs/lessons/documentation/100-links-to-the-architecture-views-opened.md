---
date: 2026-12-28
---
# Links to the architecture views opened the 404 page (#100)

The arc42 chapters linked the LikeC4 views as `…/c4/view/containers/`. GitHub Pages has no fallback for the paths of a single-page app, so it answered 404 with the page "not found" of VitePress; the check of the built site skipped `c4/` and nobody noticed. The first check of every markdown link against the live site found all eight.
**Rule:** a single-page app below the site is built with hash links (`likec4 build --use-hash-history`, links `c4/#/view/<id>/`), and links to it are checked like any other page, not left out.
