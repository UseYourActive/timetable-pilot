---
date: 2026-12-26
---
# The site was full of dead links and nobody looked

All five main links of the home page led to a 404: `README.md` files become folder pages on the site, but the links kept the old name. The build was green, because its own check does not see this. The owner found it.
**Rule:** `npm run build` in `site` now checks every link, picture and heading of the finished pages (`tools/docs/site-links.mjs`). After changing a page, look at it in a browser. A new page goes into the menu in `site/.vitepress/config.mts`.
