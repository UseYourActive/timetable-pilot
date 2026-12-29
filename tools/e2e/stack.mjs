#!/usr/bin/env node
// Starts the whole stack of compose.yaml with the development users of compose.override.yaml: the start
// command of README.md, also used by the browser tests (#82). Keycloak generates the secrets of the clients timetable-auth and
// timetable-export when it imports the realm, so they are read from its admin API after Keycloak is
// up and handed to the auth and export containers; nothing secret is kept in Git.
//   node tools/e2e/stack.mjs          start, or start again (images built from the local target folders)
//   node tools/e2e/stack.mjs --down   stop and remove the volumes, so the data is deleted
// Settings come from the shell and from .env in the repository root, as Compose reads them.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Where Keycloak answers and who its administrator is. As in Compose, a variable of the shell wins over the
 * one in the file, and an empty value means the default. Compose reads the file itself for everything else.
 */
export function settings(env = process.env, file = `${root}/.env`) {
  const all = { ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}), ...env };
  return {
    keycloak: `http://localhost:${all.KEYCLOAK_PORT || '8180'}`,
    username: all.KEYCLOAK_ADMIN || 'admin',
    password: all.KEYCLOAK_ADMIN_PASSWORD || 'admin',
  };
}

function compose(args, env = {}) {
  const result = spawnSync('docker', ['compose', ...args], { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.status !== 0) throw new Error(`docker compose ${args.join(' ')} failed with ${result.status}`);
}

async function json(url, init) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${url}: ${response.status} ${await response.text()}`);
  return response.json();
}

/** The secret of a confidential client of the timetable realm, read with the master administrator. */
export async function clientSecret(base, headers, clientId) {
  const [client] = await json(`${base}/admin/realms/timetable/clients?clientId=${clientId}`, { headers });
  if (!client) throw new Error(`The realm has no client ${clientId}`);
  return (await json(`${base}/admin/realms/timetable/clients/${client.id}/client-secret`, { headers })).value;
}

async function secrets({ keycloak, username, password }) {
  const token = await json(`${keycloak}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username,
      password,
    }),
  });
  const headers = { Authorization: `Bearer ${token.access_token}` };
  return {
    AUTH_CLIENT_SECRET: await clientSecret(keycloak, headers, 'timetable-auth'),
    EXPORT_CLIENT_SECRET: await clientSecret(keycloak, headers, 'timetable-export'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--down')) {
    compose(['down', '-v']);
  } else {
    compose(['up', '-d', '--wait', '--wait-timeout', '300', 'keycloak']);
    compose(['up', '-d', '--build', '--wait', '--wait-timeout', '300'], await secrets(settings()));
  }
}
