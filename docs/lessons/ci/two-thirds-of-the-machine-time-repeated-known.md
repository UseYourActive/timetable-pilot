---
date: 2026-12-28
---
# Two thirds of the machine time repeated known results (2026-12-28)

The mutation tests ran for every commit whose files could not be proven unrelated, such as `.gitignore` or any line of `ci.yml`, and again on `main` for the code that had just passed.
**Rule:** a slow check whose result depends only on files is remembered by a fingerprint of those files. Unknown files count as read.
