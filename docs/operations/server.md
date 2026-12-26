# The server

How the online version is installed and kept running (#170, ADR 0016).

## Installation
Paste `deploy/cloud-init.yaml` as user data when the Ubuntu server is created, with `TIMETABLE_DOMAIN` set to a name
whose DNS record points at it. Only ports 22, 80 and 443 have to be open in the provider's firewall.
The installation log is `/var/log/timetable-install.log`; the passwords and the first administrator are in
`/etc/timetable/timetable.env` (root only).

## Updates and backups
- `timetable-update.timer`, hourly: newest release, dump, start, HTTPS health check, return to the old release on failure
  (`journalctl -u timetable-update`). A failed tag is written to `/opt/timetable/failed` and not tried again.
- `timetable-backup.timer`, daily 03:30 UTC: dumps in `/var/backups/timetable`; restoring is in [restore.md](restore.md).

## Server size
Measured on the agent workspace with `docker stats --no-stream`, the stack of `compose.server.yaml` idle after start:

| Container | Memory |
| --- | --- |
| keycloak | 501 MiB |
| server | 265 MiB |
| export | 171 MiB |
| auth | 134 MiB |
| keycloak-db | 52 MiB |
| db | 39 MiB |
| proxy | 13 MiB |
| client | 5 MiB |

The measurement while the sample timetable is planned is still open (see `.agent/progress.md` of #170).
