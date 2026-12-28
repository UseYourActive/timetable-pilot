# The server

How the online version is installed and kept running (#170, ADR 0017).

## Installation
Paste `deploy/cloud-init.yaml` as user data when the Ubuntu server is created, with `TIMETABLE_DOMAIN` set to a name
whose DNS record points at it. Only ports 22, 80 and 443 have to be open in the provider's firewall.
The installation log is `/var/log/timetable-install.log`; the passwords and the first administrator are in
`/etc/timetable/timetable.env` (root only).

## Updates and backups
- `timetable-update.timer`, at most 56 minutes apart (50 min + 5 min random delay + 1 min accuracy): newest release, dump, start, HTTPS health check, return to the old release on failure
  (`journalctl -u timetable-update`). A failed tag is written to `/opt/timetable/failed` and not tried again.
- `timetable-backup.timer`, daily 03:30 UTC: dumps in `/var/backups/timetable`; restoring is in [restore.md](restore.md).

## Alerts
With the Compose profile `monitoring`, Prometheus evaluates the alert rules of `monitoring/prometheus/rules`
(#317): a service down, many errors, slow answers, planning that fails or takes too long, export events that wait,
many failed logins, little disk or memory. What each means and what to do is in [alerts.md](alerts.md);
`node tools/monitoring/alert-status.mjs` prints the names of the firing alerts as JSON. The alerts are not sent
anywhere yet; turning them into tickets is #319, monitoring on the server #318.

## Server size
Measured on the agent workspace (4 cores, x86) on the stack of `compose.server.yaml` installed by `deploy/install.sh`,
2026-12-26: the sample `data/ai-sit.json` (251 weekly classes, 364 lessons) imported through `https://localhost/api/datasets`
as the first administrator and planned for 60 s, with `docker stats --no-stream` every 2 s.

| Container | Idle after start | Peak while planning |
| --- | --- | --- |
| keycloak | 488 MiB | 490 MiB |
| server | 291 MiB | 365 MiB |
| export | 172 MiB | 205 MiB |
| auth | 118 MiB | 119 MiB |
| keycloak-db | 52 MiB | 53 MiB |
| db | 47 MiB | 50 MiB |
| proxy | 13 MiB | 13 MiB |
| client | 5 MiB | 5 MiB |
| **sum** | **1.19 GB** | **1.30 GB** |

**Needed server size:** 2 GB of memory is the least that works, without room for the operating system and Docker
to spare. Use **4 GB or more**, 1 to 2 CPU cores and 20 GB of disk (images about 2 GB, dumps a few MB each).
On Oracle Cloud Always Free this is an Ampere A1 machine with 1 OCPU and 6 GB, well within its free limit
(4 OCPU, 24 GB). The memory limits in `compose.server.yaml` (server 2 GB, Keycloak 768 MB) leave room for larger data.

To measure again on the server: `docker stats --no-stream` while a run started in the client is solving.

## Fallback: the owner's computer behind a free tunnel
If no free server is available, run the same images on the owner's computer for the defence, as described in
ADR 0017: `docker compose -f compose.yaml up -d --wait` with own passwords in `.env`, then
`cloudflared tunnel --url http://localhost:8088`. The printed `https://<random>.trycloudflare.com` address lasts
while the command runs and changes on every start.

## Sample data
The server starts empty. The owner allows publishing the sample of `data/` there, with made-up students only
(questions P3 and D1 in [open-questions.md](../open-questions.md)). Until an installation does it by itself, import it by hand.
