---
date: 2026-12-29
---
# A right word missing in thesis/words.txt turned two jobs red ([#891](https://github.com/UseYourActive/timetable-pilot/issues/891))

A new form of a listed word („непоставено“ beside „непоставени“) failed `tools` and `thesis`. The quick check had passed: it does not run the spell check, and without Hunspell the build only warns.
**Rule:** after a change in `thesis/`, run `sudo apt-get install -y hunspell hunspell-bg` and `node --test tools/thesis/spelling.test.mjs`. Put a right word into `thesis/words.txt` in every form you use.
