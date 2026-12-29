---
date: 2026-12-28
---
# Nobody could import through the client container (#82)

The client's nginx passed `Host $host` (no port) and `X-Forwarded-Proto`, so the server, which trusts forwarded headers, rebuilt the origin as `http://localhost` and refused every browser POST from `http://localhost:8088` with "403 CORS Rejected - Invalid origin". The smoke checks use curl, which sends no `Origin`, and the client's unit tests mock the server, so only a browser against the containers saw it.
**Rule:** a proxy in front of the server passes `Host $http_host` and `X-Forwarded-Port`; a change of the proxy or of the CORS settings is checked by the browser tests (`npm run e2e:stack` in `frontend`, CI job `e2e`), not by curl alone.
