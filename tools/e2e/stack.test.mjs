// The settings of tools/e2e/stack.mjs (#514): .env and the shell, in the order Compose uses. Needs no Docker.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { settings } from './stack.mjs';

const DEFAULTS = { keycloak: 'http://localhost:8180', username: 'admin', password: 'admin' };

/** Calls `use` with the path of a .env file of this content, or of no file when it is undefined. */
function withEnvFile(content, use) {
  const dir = mkdtempSync(join(tmpdir(), 'stack-'));
  try {
    const file = join(dir, '.env');
    if (content !== undefined) writeFileSync(file, content);
    return use(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('without .env the defaults of compose.yaml hold, and the shell can change them', () => {
  withEnvFile(undefined, (file) => {
    assert.deepEqual(settings({}, file), DEFAULTS);
    assert.equal(settings({ KEYCLOAK_PORT: '8282' }, file).keycloak, 'http://localhost:8282');
  });
});

test('.env changes the port and the administrator of Keycloak', () => {
  withEnvFile('# local\nKEYCLOAK_PORT=8181\nKEYCLOAK_ADMIN=boss\nKEYCLOAK_ADMIN_PASSWORD="se cret"\n', (file) => {
    assert.deepEqual(settings({}, file), { keycloak: 'http://localhost:8181', username: 'boss', password: 'se cret' });
  });
});

test('a variable of the shell wins over .env', () => {
  withEnvFile('KEYCLOAK_PORT=8181\nKEYCLOAK_ADMIN=boss\n', (file) => {
    const read = settings({ KEYCLOAK_PORT: '8282' }, file);
    assert.equal(read.keycloak, 'http://localhost:8282');
    assert.equal(read.username, 'boss');
  });
});

test('an empty value means the default, as ${NAME:-default} does in compose.yaml', () => {
  withEnvFile('KEYCLOAK_PORT=\n', (file) => assert.deepEqual(settings({}, file), DEFAULTS));
  withEnvFile('KEYCLOAK_PORT=8181\n', (file) => assert.deepEqual(settings({ KEYCLOAK_PORT: '' }, file), DEFAULTS));
});
