---
date: 2026-12-28
---
# Issues of strangers could have started an agent through a label of the bot (#322 review)

The blocked step trusted `agent:blocked`, because only the bot and maintainers can set labels. Then the bot began to set it by itself on tickets that wait for each other, and anybody can open two issues that say so. The runs would have failed without end and kept real blocked tickets waiting.
The same in #864: the upkeep found the next part of an epic by its label and title, which anybody can give an issue through the form, so a stranger could have taken over its tickets.
**Rule:** a script that finds an issue by its title or label checks the author. When a script starts to set a label that starts an agent, it checks the author of the issue first, and so does the step that reads the label.
