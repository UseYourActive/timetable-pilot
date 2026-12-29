---
date: 2026-12-26
---
# The diagram check passed overlapping labels and icon visibility ([#110](https://github.com/UseYourActive/timetable-pilot/issues/110), found in review)

`tools/thesis/diagrams.mjs` reported 0 problems, but two role labels at `Timeslot` were drawn on top of each other, and PlantUML drew visibility as small icons while the text described `-` and `+`.
**Rule:** open the rendered image of every diagram you change, and compare the notation the text names with what is drawn. Smetana ignores edge directions; to separate two edges that end on one class, move the class to another rank with a `-[hidden]->` link.
