// The numbers of the databases and of Keycloak (#316): what Compose starts with and without the profile `monitoring`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

/** The services as Compose reads them, with nothing from the shell or a local .env. */
function services(profiles, files = ['compose.yaml', 'compose.override.yaml'], env = {}) {
  const args = ['compose', '--env-file', '/dev/null', ...files.flatMap((f) => ['-f', f]), 'config', '--format', 'json'];
  const out = execFileSync('docker', args, { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, COMPOSE_PROFILES: profiles, ...env } });
  return JSON.parse(out).services;
}
const keycloakMetrics = (s) => Object.keys(s.keycloak.environment).filter((k) => /METRICS/.test(k));

test('without the profile nothing changes: the same services, PostgreSQL and Keycloak with their own defaults', () => {
  const off = services('');
  assert.deepEqual(Object.keys(off).sort(), ['auth', 'client', 'db', 'export', 'keycloak', 'keycloak-db', 'server']);
  assert.deepEqual(off.db.command, ['postgres'], 'the command of the image itself');
  assert.deepEqual(keycloakMetrics(off), []);
  assert.doesNotMatch(JSON.stringify(off), /statistics/i);
});

test('with the profile only db and Keycloak get more settings, and the queries are counted without commands', () => {
  const off = services('');
  const on = services('monitoring');
  for (const name of Object.keys(off)) if (!['db', 'keycloak'].includes(name)) assert.deepEqual(on[name], off[name], name);
  assert.deepEqual(on.db, { ...off.db, command: ['postgres', '-c', 'shared_preload_libraries=pg_stat_statements', '-c', 'pg_stat_statements.track_utility=off'] });
  assert.equal(on.keycloak.environment.KC_METRICS_ENABLED, 'true');
  assert.equal(on.keycloak.environment.KC_EVENT_METRICS_USER_TAGS, 'realm', 'no user or client in a label');
});

test('no port leads to the exporters or to the management port of Keycloak, locally and on a server', () => {
  const required = Object.fromEntries([...read('deploy/compose.server.yaml').matchAll(/\$\{(\w+):\?/g)].map((m) => [m[1], 'x']));
  const local = services('monitoring');
  const server = services('monitoring', ['compose.yaml', 'deploy/compose.server.yaml'], required);
  for (const stack of [local, server]) {
    for (const name of ['db', 'keycloak-db', 'db-exporter', 'keycloak-db-exporter', 'statistics-user']) assert.equal(stack[name].ports, undefined, name);
  }
  assert.deepEqual(local.keycloak.ports.map((p) => p.target), [8080]);
  assert.equal(server.keycloak.ports, undefined);
  assert.doesNotMatch(read('frontend/docker/default.conf.template') + read('deploy/compose.server.yaml'), /keycloak:9000/);
});

test('the exporters log in as the statistics user; its only known password is the local default', () => {
  const local = services('monitoring');
  const installed = services('monitoring', ['compose.yaml']);
  for (const name of ['db-exporter', 'keycloak-db-exporter']) {
    assert.equal(local[name].environment.DATA_SOURCE_USER, 'statistics');
    assert.equal(local[name].environment.DATA_SOURCE_PASS, local['statistics-user'].environment.STATISTICS_PASSWORD);
    assert.equal(installed[name].environment.DATA_SOURCE_PASS, '');
  }
  const script = read('monitoring/postgres/statistics-user.sh');
  assert.deepEqual([...script.matchAll(/^GRANT (.*);$/gm)].map((m) => m[1]), ['pg_read_all_stats TO statistics']);
});
