---
date: 2026-12-26
---
# A stand-in `fetch` in Vitest never got called

`openapi-fetch` takes `globalThis.fetch` when the client is created, at import time, and builds a `Request` from `/api/...`, which Node refuses ("Failed to parse URL") although a browser accepts it. Every call failed before it reached the stub.
**Rule:** replace `fetch` and `Request` inside `vi.hoisted` before the imports, and resolve relative URLs against `globalThis.location` (see `frontend/src/App.test.tsx`). For a single page, `vi.spyOn(api, 'GET')` stays simpler.
