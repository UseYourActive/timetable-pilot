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

While the sample timetable is planned (`data/ai-sit.json`, 251 weekly classes, 364 lessons, 90 s), the resident
memory of the server process rose from 347 MiB to a peak of 393 MiB; the Java heap stayed below 133 MiB committed
(`ps -o rss=` every 2 s and `jcmd <pid> GC.heap_info`, workspace of #170, 2026-12-26). The other containers do not
work during planning, so the stack needs about **1.3 GB** at peak.

**Needed server size:** 2 GB of memory is the least that works, without room for the operating system and Docker
to spare. Use **4 GB or more**, 1 to 2 CPU cores and 20 GB of disk (images about 2 GB, dumps a few MB each).
On Oracle Cloud Always Free this is an Ampere A1 machine with 1 OCPU and 6 GB, well within its free limit
(4 OCPU, 24 GB). The memory limits in `compose.server.yaml` (server 2 GB, Keycloak 768 MB) leave room for larger data.

To measure again on the server: `docker stats --no-stream` while a run started in the client is solving.

## Fallback: the owner's computer behind a free tunnel
If no free server is available, run the same images on the owner's computer for the defence, as described in
ADR 0016: `docker compose -f compose.yaml up -d --wait` with own passwords in `.env`, then
`cloudflared tunnel --url http://localhost:8088`. The printed `https://<random>.trycloudflare.com` address lasts
while the command runs and changes on every start.

## Sample data
The server starts empty. Whether the sample of `data/` may be published there is question P3 in
[open-questions.md](../open-questions.md).
