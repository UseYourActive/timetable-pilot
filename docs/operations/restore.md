# Restoring a database on the server

Playbook for #170 (ADR 0016). The dumps are in `/var/backups/timetable`, one pair per day (`*-daily-*`) and one pair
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

On a new server: run `deploy/cloud-init.yaml` first, copy the old `/etc/timetable/timetable.env` over the new one
before the dumps are restored (the passwords of the Keycloak clients live in the Keycloak dump), then steps 3 to 5.

Tried: the CI job `Server installation` (`.github/workflows/server-install.yml`, step "A backup is saved and
restored") drops a table after a backup and finds its row again after the restore.
