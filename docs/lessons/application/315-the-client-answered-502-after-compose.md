---
date: 2026-12-28
---
# The client answered 502 after Compose recreated the server (2026-12-28, #315)

The monitoring smoke started the stack a second time with `TRACING_OFF=false`. Compose recreated `server`, `auth` and `export` with the new setting, but left `client` running; its nginx had looked up `server` once at start and sent the first request to the old address (`connect() failed (111)`, 502).
**Rule:** a service that keeps the address of another (nginx `proxy_pass` with a fixed host) has `restart: true` on that `depends_on`, so Compose restarts it whenever it recreates the other.
