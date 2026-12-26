// The Keycloak realm kept as code (ticket 23): the production realm defines roles and clients but no
// user and no secret; the development users live in their own file that only the local override mounts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const realmFiles = readdirSync(join(root, 'keycloak/realm')).filter((f) => f.endsWith('.json'));

/** Every key in a JSON value, at any depth. */
function keysOf(value, found = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, found));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      found.add(k);
      keysOf(v, found);
    }
  }
  return found;
}

test('the production realm defines the roles admin and staff', () => {
  const realm = json('keycloak/realm/timetable-realm.json');
  assert.equal(realm.realm, 'timetable');
  assert.deepEqual(realm.roles.realm.map((r) => r.name).sort(), ['admin', 'staff']);
});

test('the production realm file contains no user', () => {
  assert.ok(realmFiles.length > 0);
  for (const file of realmFiles) {
    const keys = keysOf(json(`keycloak/realm/${file}`));
    for (const key of ['users', 'federatedUsers', 'credentials', 'username']) {
      assert.ok(!keys.has(key), `${file} has "${key}"`);
    }
  }
});

test('the production realm file contains no password or client secret', () => {
  for (const file of realmFiles) {
    const keys = keysOf(json(`keycloak/realm/${file}`));
    for (const key of ['secret', 'password', 'value', 'smtpServer', 'identityProviders']) {
      assert.ok(!keys.has(key), `${file} has "${key}"`);
    }
  }
});

test('the clients of the auth service and the API are defined, the API only verifies tokens', () => {
  const clients = json('keycloak/realm/timetable-realm.json').clients;
  const auth = clients.find((c) => c.clientId === 'timetable-auth');
  const api = clients.find((c) => c.clientId === 'timetable-api');
  assert.equal(auth.publicClient, false);
  assert.equal(auth.directAccessGrantsEnabled, true);
  assert.ok(auth.protocolMappers.some((m) => m.config['included.client.audience'] === 'timetable-api'));
  assert.equal(api.bearerOnly, true);
});

test('every description fits the 255 characters of the Keycloak database', () => {
  const realm = json('keycloak/realm/timetable-realm.json');
  for (const item of [...realm.clients, ...realm.roles.realm]) {
    assert.ok((item.description ?? '').length <= 255, `${item.clientId ?? item.name}: description too long`);
  }
});

test('the export service logs in with client credentials and gets the role staff only (#26)', () => {
  const exporter = json('keycloak/realm/timetable-realm.json').clients.find((c) => c.clientId === 'timetable-export');
  assert.equal(exporter.publicClient, false);
  assert.equal(exporter.serviceAccountsEnabled, true);
  assert.equal(exporter.standardFlowEnabled, false);
  assert.equal(exporter.directAccessGrantsEnabled, false);
  assert.ok(exporter.protocolMappers.some((m) => m.config['included.client.audience'] === 'timetable-api'));
  const roles = exporter.protocolMappers.filter((m) => m.protocolMapper === 'oidc-hardcoded-role-mapper');
  assert.deepEqual(roles.map((m) => m.config.role), ['staff']);
});

test('the realm role admin carries the user-management rights the auth service uses (ticket 24)', () => {
  const realm = json('keycloak/realm/timetable-realm.json');
  const admin = realm.roles.realm.find((r) => r.name === 'admin');
  const staff = realm.roles.realm.find((r) => r.name === 'staff');
  assert.equal(admin.composite, true);
  assert.deepEqual([...admin.composites.client['realm-management']].sort(), ['manage-users', 'view-users']);
  assert.ok(!staff.composite, 'staff gets no admin rights');
  const auth = realm.clients.find((c) => c.clientId === 'timetable-auth');
  assert.equal(auth.serviceAccountsEnabled, false, 'the auth service holds no admin rights of its own');
  assert.ok(auth.defaultClientScopes.includes('kc-admin-api'));
  assert.ok(auth.defaultClientScopes.includes('basic'));
});

test('the development users belong to the timetable realm and use only its roles', () => {
  const dev = json('keycloak/dev/timetable-users-0.json');
  assert.equal(dev.realm, 'timetable');
  const roles = new Set(json('keycloak/realm/timetable-realm.json').roles.realm.map((r) => r.name));
  assert.deepEqual(dev.users.map((u) => u.username).sort(), ['admin.dev', 'staff.dev']);
  for (const user of dev.users) {
    assert.ok(user.username.endsWith('.dev'), user.username);
    assert.ok(user.email.endsWith('.localhost'), user.email);
    for (const role of user.realmRoles) assert.ok(roles.has(role), role);
  }
});

test('only the local override mounts the development users', () => {
  const base = read('compose.yaml');
  const override = read('compose.override.yaml');
  assert.match(base, /keycloak\/realm\/timetable-realm\.json:\/opt\/keycloak\/data\/import\//);
  assert.doesNotMatch(base, /keycloak\/dev\//);
  assert.doesNotMatch(base, /BOOTSTRAP_ADMIN/);
  assert.match(override, /keycloak\/dev\/timetable-users-0\.json:\/opt\/keycloak\/data\/import\/timetable-users-0\.json/);
});
