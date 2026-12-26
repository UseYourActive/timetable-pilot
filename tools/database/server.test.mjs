import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DB, DB_PORT, LARGE_OBJECT_WRITERS, NOTHING_LEFT, READER, READER_OPTIONS, READER_PASSWORD, ToolError, WRITE_PROBES,
  checkReader, clip, createTools, handle, psql, readerQuery, readerSql,
} from './server.mjs';
import { PgError } from './wire.mjs';

/** A fake reader: answers each query with the first rule whose pattern matches the SQL. */
function fakeReader(rules) {
  const calls = [];
  const query = async (sql) => {
    calls.push(sql);
    const rule = rules.find(([pattern]) => pattern.test(sql));
    if (!rule) return '';
    if (typeof rule[1] === 'string') return rule[1];
    throw new ToolError(rule[1].error);
  };
  return { query, calls };
}

const READ_ONLY = { error: 'ERROR:  cannot execute DELETE in a read-only transaction' };
const DENIED = { error: 'ERROR:  permission denied for schema public' };
const MULTIPLE = { error: 'ERROR:  cannot insert multiple commands into a prepared statement' };

test('the owner runs its SQL with psql through the socket, as the user postgres of the image', () => {
  const calls = [];
  const run = (cmd, args, opts) => (calls.push({ cmd, args, input: opts.input }), { status: 0, stdout: 'ok', stderr: '' });
  assert.equal(psql('SELECT 1', { run, csv: false }), 'ok');
  assert.equal(calls[0].cmd, 'docker');
  assert.deepEqual(calls[0].args.slice(0, 7), ['exec', '-i', '-u', 'postgres', '-e', 'PGPASSWORD=timetable', DB]);
  assert.ok(!calls[0].args.includes('127.0.0.1') && calls[0].args.includes('timetable') && !calls[0].args.includes('--csv'));
  assert.equal(calls[0].input, 'SELECT 1');
});

test('the reader may connect and read, its transactions are read-only and it may not create or write large objects', () => {
  const sql = readerSql();
  assert.match(sql, /CREATE ROLE timetable_reader LOGIN/);
  assert.match(sql, /ALTER ROLE timetable_reader SET default_transaction_read_only = on/);
  assert.match(sql, /GRANT pg_read_all_data TO timetable_reader/);
  assert.match(sql, /REVOKE CREATE ON SCHEMA public FROM PUBLIC/);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTION lo_creat\(integer\), lo_create\(oid\), lo_from_bytea\(oid, bytea\).* FROM PUBLIC;/);
  for (const f of ['lo_put', 'lo_unlink', 'lowrite', 'lo_truncate', 'lo_import']) assert.ok(LARGE_OBJECT_WRITERS.some((w) => w.startsWith(`${f}(`)), f);
  assert.doesNotMatch(sql, /GRANT (ALL|INSERT|UPDATE|DELETE|pg_write_all_data)/i);
});

test('the reader\'s SQL goes through the one-statement read-only client with the read-only options, never psql', async () => {
  const calls = [];
  const run = async (sql, opts) => (calls.push({ sql, opts }), { columns: ['count'], rows: [['251']] });
  assert.equal(await readerQuery('SELECT count(*) FROM lesson', { run }), 'count\n251\n');
  assert.equal(calls[0].sql, 'SELECT count(*) FROM lesson');
  assert.deepEqual(calls[0].opts, { port: DB_PORT, user: READER, password: READER_PASSWORD, database: 'timetable', options: READER_OPTIONS });
  assert.match(READER_OPTIONS, /-c default_transaction_read_only=on/);
  assert.match(READER_OPTIONS, /-c statement_timeout=30s/);
});

test('no database names the command that starts it; server errors reach the agent as they are', async () => {
  const refused = async () => { throw new PgError('could not reach the database (ECONNREFUSED)', { code: 'ECONNREFUSED' }); };
  await assert.rejects(readerQuery('SELECT 1', { run: refused }), (e) => e instanceof ToolError && /setup\.mjs --wait/.test(e.message));
  const denied = async () => { throw new PgError('ERROR:  cannot execute DELETE in a read-only transaction', { code: '25006', refused: true }); };
  await assert.rejects(readerQuery('DELETE FROM dataset', { run: denied }), { message: 'ERROR:  cannot execute DELETE in a read-only transaction' });
  const missing = { run: () => ({ status: 1, stdout: '', stderr: `Error response from daemon: No such container: ${DB}` }) };
  assert.throws(() => psql('SELECT 1', missing), (e) => e instanceof ToolError && /setup\.mjs --wait/.test(e.message));
  const broken = { run: () => ({ error: Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' }) }) };
  assert.throws(() => psql('SELECT 1', broken), /docker could not run psql \(ENOENT\)/);
});

test('list_tables lists the tables, and with a table its columns, constraints and indexes', async () => {
  const { query, calls } = fakeReader([
    [/FROM pg_class/, 'table,rows,size\ndataset,1,128 kB\n'],
    [/information_schema\.columns/, 'column,type,nullable,default\nid,uuid,NO,\n'],
    [/pg_constraint/, 'constraint,definition\ndataset_pkey,PRIMARY KEY (id)\n'],
    [/pg_indexes/, 'index,definition\ndataset_pkey,CREATE UNIQUE INDEX\n'],
  ]);
  const tools = createTools({ query });
  assert.match(await tools.list_tables.call({}), /dataset,1,128 kB/);
  const detail = await tools.list_tables.call({ table: 'Dataset' });
  assert.match(detail, /^Table dataset\ncolumn,type/);
  assert.match(detail, /Constraints\nconstraint,definition\ndataset_pkey,PRIMARY KEY/);
  assert.match(detail, /Indexes\nindex,definition/);
  assert.ok(calls.slice(1).every((sql) => !/Dataset/.test(sql)), 'the name is lower-cased');
  assert.ok(calls.every((sql) => !/;\s*$/.test(sql)), 'each is one statement');
});

test('list_tables refuses names that are not plain and tables that do not exist', async () => {
  const { query, calls } = fakeReader([[/information_schema/, 'column,type,nullable,default\n']]);
  const tools = createTools({ query });
  await assert.rejects(tools.list_tables.call({ table: "x'; DROP TABLE dataset; --" }), /must be a plain name/);
  assert.equal(calls.length, 0, 'nothing ran for a name that is not plain');
  await assert.rejects(tools.list_tables.call({ table: 'nope' }), /Unknown table "nope"/);
});

test('query returns the rows as CSV, says when there are none and passes refusals on', async () => {
  const { query } = fakeReader([[/count/, 'count\n251\n'], [/DELETE/, READ_ONLY], [/^SET/, '']]);
  const tools = createTools({ query });
  assert.equal(await tools.query.call({ sql: 'SELECT count(*) FROM lesson' }), 'count\n251');
  assert.equal(await tools.query.call({ sql: 'SET search_path = public' }), '(no rows)');
  await assert.rejects(tools.query.call({ sql: 'DELETE FROM dataset' }), /read-only transaction/);
  await assert.rejects(tools.query.call({ sql: '  ' }), /sql must be the SQL text/);
});

test('clip cuts long output at a line and says so', () => {
  assert.equal(clip('short', 10), 'short');
  const out = clip('aaaa\nbbbb\ncccc\n', 12);
  assert.match(out, /^aaaa\nbbbb\n… output cut after 10 of 15 characters; add LIMIT/);
});

const refusing = [[/^SELECT count/, ' count \n-------\n     1\n'], [/;/, MULTIPLE], [/^DELETE/, READ_ONLY], [/^\\/, { error: 'ERROR:  syntax error at or near "\\"' }],
  [/^(SELECT lo_|SELECT set_config|ALTER)/, READ_ONLY], [/^CREATE/, DENIED], [/AS unchanged$/, 'unchanged\nt\n']];

test('the setup check passes when the reader sees rows, every probe is refused and nothing is left', async () => {
  const { query, calls } = fakeReader(refusing);
  assert.equal(await checkReader({ query }), `reader sees 1 rows in dataset; writing is refused (${WRITE_PROBES.length} probes)`);
  assert.equal(calls.length, 1 + WRITE_PROBES.length + 1, 'count, the probes and the check that nothing is left');
  assert.equal(calls.at(-1), NOTHING_LEFT);
});

test('the probes cover turning read-only off, large objects, the role\'s own settings and meta-commands', () => {
  const all = WRITE_PROBES.join('\n');
  for (const p of [/SET transaction_read_only = off; SELECT lo_create\(0\)/, /lo_from_bytea/, /set_config\('transaction_read_only'/,
    /ALTER ROLE timetable_reader SET statement_timeout = 0/, /ALTER ROLE timetable_reader SET default_transaction_read_only = off/,
    /ALTER ROLE timetable_reader PASSWORD/, /BEGIN READ WRITE/, /^\\connect - timetable/m, /^\\! id/m]) {
    assert.match(all, p);
  }
  assert.match(NOTHING_LEFT, /pg_largeobject_metadata/);
  assert.match(NOTHING_LEFT, /rolconfig.*'\{default_transaction_read_only=on,statement_timeout=30s\}'/);
});

test('the setup check fails when a probe gets through or left something behind', async () => {
  for (const probe of ['SET transaction_read_only = off; SELECT lo_create(0)', 'ALTER ROLE timetable_reader SET statement_timeout = 0']) {
    const through = fakeReader([[new RegExp(`^${probe.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}$`), 'ok\n'], ...refusing]);
    await assert.rejects(checkReader({ query: through.query }), { message: `the reader could run: ${probe}` });
  }
  const left = fakeReader([[/AS unchanged$/, 'unchanged\nf\n'], ...refusing]);
  await assert.rejects(checkReader({ query: left.query }), /left a table, a large object, a default privilege or a changed role setting/);
});

test('the setup check fails when the reader sees nothing or a probe fails for another reason', async () => {
  const empty = fakeReader([[/^SELECT count/, '0\n']]);
  await assert.rejects(checkReader({ query: empty.query }), /sees no rows in dataset/);
  const other = fakeReader([[/^SELECT count/, '1\n'], [/^DELETE/, { error: 'The database timetable-agent-db is not running.' }]]);
  await assert.rejects(checkReader({ query: other.query }), /is not running/);
});

test('the server speaks MCP: initialize, tools/list, tools/call with errors as isError', async () => {
  const tools = createTools({ query: fakeReader([[/count/, 'count\n1\n']]).query });
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, tools);
  assert.equal(init.result.serverInfo.name, 'database');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools), null);
  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tools);
  assert.deepEqual(list.result.tools.map((t) => t.name), ['list_tables', 'query']);
  const ok = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'query', arguments: { sql: 'SELECT count(*) FROM dataset' } } }, tools);
  assert.equal(ok.result.content[0].text, 'count\n1');
  const extra = await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'query', arguments: { sql: 'x', limit: 5 } } }, tools);
  assert.match(extra.result.content[0].text, /Unknown argument limit. query takes: sql/);
  const unknown = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'write', arguments: {} } }, tools);
  assert.equal(unknown.result.isError, true);
  assert.equal((await handle({ jsonrpc: '2.0', id: 6, method: 'nope' }, tools)).error.code, -32601);
});

test('every builder gets the database tool, and every model step allows it', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/agent.yml', import.meta.url), 'utf8');
  const cases = [...workflow.matchAll(/^\s+([a-z|*-]+)\) file=(\w+) ;;/gm)].map((m) => ({ roles: m[1].split('|'), file: m[2] }));
  const fileOf = (role) => (cases.find((c) => c.roles.includes(role)) ?? cases.find((c) => c.roles.includes('*'))).file;
  for (const role of ['backend-developer', 'solver-engineer', 'debugger', 'test-writer']) {
    const config = JSON.parse(readFileSync(new URL(`../../agents/mcp/${fileOf(role)}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(config.mcpServers.database, { command: 'node', args: ['.control/tools/database/server.mjs'] }, role);
  }
  const allowed = [...workflow.matchAll(/^\s+tools: (.+)$/gm)].map((m) => m[1].split(','));
  assert.ok(allowed.length >= 2, 'the workflow has its model steps');
  // Every server of every config in agents/mcp is allowed in every model step, so none is given but refused.
  for (const file of ['build', 'docs', 'review', 'ui', 'none']) {
    const servers = Object.keys(JSON.parse(readFileSync(new URL(`../../agents/mcp/${file}.json`, import.meta.url), 'utf8')).mcpServers);
    for (const server of servers) assert.ok(allowed.every((t) => t.includes(`mcp__${server}`)), `${file}.json: mcp__${server} is allowed`);
  }
  // The builders' runs prepare the workspace, which starts the database and makes its reader.
  assert.match(workflow, /if: steps\.prepare\.outputs\.mode == 'build'.*\n(?:.*\n){0,4}?.*setup\.mjs/);
});

const running = spawnSync('docker', ['exec', DB, 'pg_isready', '-q'], { encoding: 'utf8' }).status === 0;

test('against the workspace database: the reader lists tables and reads the sample, writing fails', { skip: !running && 'no workspace database' }, async () => {
  const tools = createTools();
  const tables = await tools.list_tables.call({});
  assert.match(tables, /^table,rows,size\n/);
  assert.match(tables, /\nflyway_schema_history,[1-9]/, 'the schema comes from the Flyway scripts');
  assert.match(tables, /\ndataset,[1-9]/, 'the sample is imported');
  assert.match(await tools.query.call({ sql: "SELECT name FROM dataset WHERE name = 'ai-sit.json' LIMIT 1" }), /ai-sit\.json/);
  await assert.rejects(tools.query.call({ sql: 'DELETE FROM dataset' }), /read-only/);
  await assert.rejects(tools.query.call({ sql: 'SET transaction_read_only = off; SELECT lo_create(0)' }), /multiple commands/);
  await assert.rejects(tools.query.call({ sql: "SELECT lo_from_bytea(0, 'x')" }), /read-only|permission denied/);
  await assert.rejects(tools.query.call({ sql: 'ALTER ROLE timetable_reader SET statement_timeout = 0' }), /read-only/);
  await assert.rejects(tools.query.call({ sql: '\\connect - timetable\nDELETE FROM dataset;' }), /syntax error/);
  assert.equal(await tools.query.call({ sql: 'SET transaction_read_only = off' }), '(no rows)', 'alone it changes nothing');
  assert.match(await tools.query.call({ sql: 'SELECT current_user' }), /timetable_reader/);
  assert.match(await tools.query.call({ sql: 'EXPLAIN SELECT * FROM dataset' }), /^QUERY PLAN\n/);
  assert.match(await checkReader(), /writing is refused/);
});
