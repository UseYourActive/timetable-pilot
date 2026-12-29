---
date: 2026-12-28
---
# axe measured a button in the middle of its colour fade (#82, run 52233237497)

On Настройки the button „Запази“ turns enabled once the date has loaded, and MUI fades its background and text colours for 250 ms. The accessibility test waited only for the loading bars to go, so axe sometimes read #cbcfd6 on #536788 (3.66:1) and reported a contrast problem that the finished page does not have.
**Rule:** before an axe scan, wait for the data and also until every finite animation has ended (`document.getAnimations()`, leaving out endless ones). Never wait a fixed time.
