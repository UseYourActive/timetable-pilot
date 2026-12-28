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
   It ends with `<tag> runs` after the HTTPS health check.
6. Restart the client, then open the site and log in: `docker restart timetable-client-1`
   Do this even when step 5 ended with `runs`. Steps 3 and 4 stop `server` and `auth`, and on the next start the two can
   swap addresses. The client's nginx looks them up only when it starts, so it sends requests to the wrong service: login
   and `/api` answer 404. The health check does not notice, because the auth service answers `/q/health/ready` with 200 too.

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

Then steps 3 to 6 with the copied dumps. Copying the file over the new one after the installation does not work: the
database volumes already have the new passwords, and Keycloak stops with `password authentication failed` (#118).

Tried: the CI job `Server installation` (`.github/workflows/server-install.yml`, step "A backup is saved and
restored") drops a table after a backup and finds its row again after the restore.
Both orders on a new server were tried by hand on empty Docker hosts (#118, `thesis/data/Б-manual-run.txt`).
Steps 3 to 6 were repeated six times on two such hosts: the addresses were swapped after step 5 in three of them, and step 6
repaired each one.
