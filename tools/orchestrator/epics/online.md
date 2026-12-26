## The whole picture
Today the application runs only on the computer of a developer. A supervisor, an examiner or the planning office has to believe pictures. With a public address everybody can try it, and the defence does not depend on one laptop. A public system also has to be kept alive: it needs updates, backups and somebody who notices when it is down. Agents do that, so the author has to act only once, to create the account.

## Goal
Everyone can open the whole application at a public address: client, server, database and login. It costs nothing, updates itself, and is checked every day.

## Who benefits
- **Supervisor and examiners** can try the application before and during the defence.
- **The planning office** can judge it with real data.
- **The author** shows a running system instead of screenshots.

## What it contains
1. **Installation** (#170): one text to paste that installs everything, with encrypted access, own passwords, updates from the newest release, a way back to the old version, and daily backups.
2. **The server** (#171): one account and one server. Only the author can do this, after #170 has recommended where.
3. **The check from outside** (#172): regularly and after every update, with a ticket when something is wrong.

## Already there
One Compose file starts all containers, and every release will publish finished images. The passwords in it are meant for local use and must not reach a public server.

## Not part of it
- Anything that costs money, including trials that end and offers for students. The author cannot use those.
- A guarantee that it is always reachable, or room for many users at the same time.
- Replacing the systems of the university.

## Done when
- The public address shows published timetables without an account, and staff can log in and generate one.
- A new release arrives without anyone logging in to the server, and a broken one is replaced by the version before.
- A backup was restored once as a test.
- An outage leads to a ticket within a day.
- The monthly cost is zero.

## Depends on and affects
Needs a protected API first (#26, #27); otherwise everybody could change data. Needs a first release with images. The presentation (#120) uses the address.

## Risks and open questions
- Free servers are small. Keycloak, the database and the solver need memory at the same time; #170 measures how much.
- Free offers change or end. The installation must work on any small Linux server, so that moving is easy.

## Where to read more
- [Releases]({main}/docs/agents/README.md)
- [ADR 0005: ports and local services]({main}/docs/decisions/0005-local-ports-and-dev-services.md)
- [ADR 0010: authentication service]({main}/docs/decisions/0010-auth-service.md)
