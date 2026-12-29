---
date: 2026-12-26
---
# The client image missed a new contract (#27, container check)

`frontend/Dockerfile` copied `auth.yaml`, but the root `.dockerignore` lets only listed files into the build context, so the copy failed in CI while local `npm run gen` worked.
**Rule:** a new file the client image reads is also listed in `.dockerignore`; try `docker build -f frontend/Dockerfile .` before pushing.
