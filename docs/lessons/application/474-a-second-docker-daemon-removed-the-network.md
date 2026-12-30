---
date: 2026-12-29
---
# A second Docker daemon removed the network of the first ([#474](https://github.com/UseYourActive/timetable-pilot/issues/474))

To test `daemon.json` without restarting Docker, a second `dockerd` ran with its own data directory and `--bridge=none`. That option deletes the interface `docker0`, which both daemons share: the workspace database lost its connection and no container could start. Creating `docker0` again with its old address and attaching the container's interface repaired it.
**Rule:** never start a second `dockerd` in the network of the machine; give it a network namespace of its own (`unshare --net`), or leave the test to `server-install.yml`.
