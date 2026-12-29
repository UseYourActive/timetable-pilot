---
date: 2026-12-28
---
# A listener of the runner on 127.0.0.2:443 stopped Caddy's wildcard publish (2026-12-28, [#416](https://github.com/UseYourActive/timetable-pilot/issues/416))

Some GitHub runners start an `outbound-proxy` on `127.0.0.2:443`. On Linux a wildcard bind (`0.0.0.0:443`, as Docker does for `"443:443"`) fails with `address already in use` while any socket listens on that port, even on another loopback address; `server-install.yml` went red at random.
**Rule:** never assume a port is free on a runner because nothing of ours uses it; in CI publish on the addresses the steps need (`TIMETABLE_LISTEN`, `TIMETABLE_LISTEN_2`) and leave the runner's own processes alone. `.github/scripts/caddy-ports-free.sh` fails only for real conflicts and names every holder; `caddy-ports-free.test.sh` tests it. A condition that only some runners have is reproduced in the job (a stand-in listener on `127.0.0.2:443`), so every run covers it.
