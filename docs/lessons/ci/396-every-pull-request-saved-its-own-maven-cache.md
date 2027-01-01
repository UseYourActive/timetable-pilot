---
date: 2027-01-01
---
# Every open pull request saved its own copy of the Maven cache ([#396](https://github.com/UseYourActive/timetable-pilot/issues/396))

On 2026-12-29 the caches rose from 4.3 GB to 8.6 GB in 17 minutes, above the limit of 8 GB. A pull request reads its own caches and those of `main`, never those of another pull request, so each one saves a copy of 0.3 GB of a key that `main` does not have. That happened twice at once. `design.yml` ran only on pull requests and used `cache: maven` without the key files of the other jobs, so `main` never had its key, and 39 pull requests saved it that day; #806 had already moved the job into `ci.yml`. And after a change of the pom files, nine pull requests saved the new key before or just after `main` did, and these copies stayed until each closed.
**Rule:** a job that saves a cache uses a key that a job on `main` saves too. `caches.mjs` removes the copy of an open pull request when `main` has the same key and version, but only at the next cleaning: a burst between two cleanings still counts.
