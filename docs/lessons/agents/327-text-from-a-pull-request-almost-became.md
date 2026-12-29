---
date: 2026-12-28
---
# Text from a pull request almost became a trusted ticket (#327 review)

`unreliable.mjs` copied the test name and message from the `test-results-*` artifacts into the title and body of an `agent:ready` ticket opened by the app bot. Those artifacts are written by the code of the pull request, also from a fork, and agents read a bot ticket as their task. Code spans only change how GitHub shows the text.
**Rule:** a workflow that writes tickets, comments or files with a write token puts no free text of a run of a pull request into them: only values from the event, fixed lists, paths checked against `main`, and hashes. Leave out runs of forks as well.
