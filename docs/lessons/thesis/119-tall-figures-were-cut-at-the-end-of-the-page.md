---
date: 2026-12-29
---
# Tall figures were cut at the end of the page and every check was green ([#119](https://github.com/UseYourActive/timetable-pilot/issues/119), found on the page images)

The build limited the width of a figure but not its height, so eight diagrams ran out of the page, and LibreOffice drew the `hsl()` colours of one chart black. No test looked at the height or at the PDF.
**Rule:** `docx.mjs` limits the height too, `diagrams.mjs` counts it for the 9 pt, and charts write colours as hex. After a change of figures or layout, look at every page of the PDF as an image.
