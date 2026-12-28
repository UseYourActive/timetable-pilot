#!/usr/bin/env node
// Starts the whole stack of compose.yaml (with the development users of compose.override.yaml) for the
// browser tests of #82. Keycloak generates the secrets of the clients timetable-auth and
// timetable-export when it imports the realm, so they are read from its admin API after Keycloak is
// up and handed to the auth and export containers; nothing secret is kept in Git.
//   node tools/e2e/stack.mjs          start (images built from the local target folders)
//   node tools/e2e/stack.mjs --down   stop and remove the volumes
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const keycloak = `http://localhost:${process.env.KEYCLOAK_PORT ?? '8180'}`;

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

async function secrets() {
  const token = await json(`${keycloak}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: process.env.KEYCLOAK_ADMIN ?? 'admin',
      password: process.env.KEYCLOAK_ADMIN_PASSWORD ?? 'admin',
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
    compose(['up', '-d', '--build', '--wait', '--wait-timeout', '300'], await secrets());
  }
}
