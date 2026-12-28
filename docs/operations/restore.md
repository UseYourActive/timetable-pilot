# Restoring a database on the server

Playbook for #170 (ADR 0017). The dumps are in `/var/backups/timetable`, one pair per day (`*-daily-*`) and one pair
before every update (`*-before-<tag>-*`), kept 14 days. Copy them off the server now and then (`scp`): a reclaimed
machine takes its disk with it.

1. Log in with SSH and become root: `sudo -i`.
2. Pick the dump: `ls -lt /var/backups/timetable`.
3. Restore the timetable data (stops the server and the export service, recreates the database, loads the dump):
   `/opt/timetable/current/deploy/restore.sh /var/backups/timetable/<stamp>-daily-timetable.dump timetable`
4. For logins and roles as well:
   `/opt/timetable/current/deploy/restore.sh /var/backups/timetable/<stamp>-daily-keycloak.dump keycloak`
5. Start everything again and check it:
   `TIMETABLE_FORCE=1 /opt/timetable/current/deploy/update.sh "$(cat /opt/timetable/version)"`
   It restarts the client as well and ends with `<tag> runs` only when the server and the authentication service answer
   over HTTPS (#605). Then open the site and log in.

## On a new server

Keep a copy of `/etc/timetable/timetable.env` with the dumps, apart from the server and protected: it holds the
database passwords and the client secrets that belong to the Keycloak dump. The dumps of `keycloak` contain those
client secrets too.

Put the old file in place **before** the installation, so create the server without `deploy/cloud-init.yaml` (it would
install at once). `install.sh` keeps an existing file and creates the databases with its passwords:

```sh
install -d -m 700 /etc/timetable
install -m 600 /root/copy/timetable.env /etc/timetable/
git clone https://github.com/UseYourActive/timetable-pilot.git
TIMETABLE_DOMAIN=<the same domain> bash timetable-pilot/deploy/install.sh
```

Then steps 3 to 5 with the copied dumps. Copying the file over the new one after the installation does not work: the
database volumes already have the new passwords, and Keycloak stops with `password authentication failed` (#118).

Tried: the CI job `Server installation` (`.github/workflows/server-install.yml`, step "A backup is saved and
restored") drops a table after a backup, restores both databases and finds the row again; the administrator's login and
`/api/timetables` answer 200 afterwards. The next step forces the swapped addresses described below.
Both orders on a new server were tried by hand on empty Docker hosts (#118, `thesis/data/Б-manual-run.txt`).
Before #605, steps 3 to 5 were repeated six times on two such hosts: in three of them `server` and `auth` came back with
each other's address, the client's nginx kept the old ones, and login and `/api` answered 404 until the client was
restarted. `update.sh` now does that itself.
