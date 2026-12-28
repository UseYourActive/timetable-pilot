# Security policy

## Report a problem privately

Please do not open a ticket, a pull request or a discussion for a security problem: they are public, and agents read them.

Report it privately through GitHub instead:

1. Open the tab [Security](https://github.com/UseYourActive/timetable-pilot/security) of the repository.
2. Choose [Report a vulnerability](https://github.com/UseYourActive/timetable-pilot/security/advisories/new). Private vulnerability reporting is switched on for this repository, so you need only a GitHub account.
3. Describe what is affected (module, endpoint or file and the version or commit), how to reproduce it, and what an attacker gains.

The report creates a draft security advisory that only you and the owner of the repository can see. The agents work only on tickets and pull requests, never on advisories. The owner answers in the advisory, repairs the problem in a private fork of the advisory or on `main`, and publishes the advisory once a release with the repair exists. If you wish, you are named in it.

This is the master's thesis project of one person, so there is no fixed time to answer; a repaired security problem is released at once, without waiting for other changes.

## Supported versions

Only the newest release and `main` get repairs. The images of compose.yaml are published with each release and as `latest`.

## What is already checked

CodeQL checks every pull request and `main`, trivy scans the npm packages, the secrets and the container images, Dependabot proposes updates of libraries with known holes, and SonarQube Cloud reports further findings. Alerts on `main` become tickets ([how](docs/agents/README.md#security-alerts)). The access rules of the API are in [docs/architecture/access.md](docs/architecture/access.md) and the quality target [Q004](docs/quality/Q004-access-control.md).

The development users and passwords in `keycloak/dev/` and `compose.override.yaml` are public on purpose and valid only in a local stack; reporting them is not needed.
