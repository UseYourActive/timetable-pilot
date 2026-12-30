---
date: 2026-12-30
---
# A Maven cache that seven jobs never found, because its path was written differently ([#977](https://github.com/UseYourActive/timetable-pilot/issues/977))

Seven steps with `actions/cache/restore` logged "Cache not found for input keys" in every run and downloaded everything from Maven Central, although `main` had an entry with the prefix of their `restore-keys`. GitHub finds an entry only when its key and its *version* fit, and the version is a SHA-256 over the text of the path, the compression and a constant: `setup-java` saves `/home/runner/.m2/repository`, the steps asked for `~/.m2/repository`, the same directory with another version. Nothing failed, so nobody saw it.
**Rule:** a step that restores a cache writes the path exactly as the step that saved it, and builds the key from the same files. After adding one, look for "Cache restored from key" in the log of its job; a green job proves nothing.
To compare, print the version of the saved entries with `gh api 'repos/{owner}/{repo}/actions/caches?key=<prefix>' --jq '.actions_caches[]|[.key,.version]|@tsv'` and that of a path with `node -e 'console.log(require("node:crypto").createHash("sha256").update(["<path>","zstd-without-long","1.0"].join("|")).digest("hex"))'`.
For the Maven cache `tools/github/workflows.test.mjs` now compares path, key and `restore-keys` in every workflow.
