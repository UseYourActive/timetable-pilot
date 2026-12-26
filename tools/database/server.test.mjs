import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DB, META_PROBES, READER, ToolError, checkReader, clip, createTools, handle, psql, readerSql } from './server.mjs';

/** A fake docker: answers each psql call with the first rule whose pattern matches the SQL. */
function fakeDocker(rules) {
  const calls = [];
  const run = (cmd, args, opts) => {
    const c = args.indexOf('-c');
    const sql = c >= 0 ? args[c + 1] : opts.input;
    calls.push({ cmd, args, sql, input: opts.input });
    const rule = rules.find(([pattern]) => pattern.test(sql));
    if (!rule) return { status: 0, stdout: '', stderr: '' };
    const answer = rule[1];
    return typeof answer === 'string' ? { status: 0, stdout: answer, stderr: '' } : { status: 1, stdout: '', stderr: answer.error };
  };
  return { run, calls };
}

const READ_ONLY = { error: 'psql:<stdin>:1: ERROR:  cannot execute DELETE in a read-only transaction' };
const DENIED = { error: 'psql:<stdin>:1: ERROR:  permission denied for schema public' };

test('the reader logs in over TCP with its password, the owner through the socket', () => {
  const { run, calls } = fakeDocker([]);
  psql('SELECT 1', { run });
  psql('SELECT 1', { run, as: 'owner', csv: false });
  assert.equal(calls[0].cmd, 'docker');
  assert.deepEqual(calls[0].args.slice(0, 6), ['exec', '-u', 'postgres', '-e', `PGPASSWORD=${READER}`, DB]);
  assert.ok(calls[0].args.includes('127.0.0.1') && calls[0].args.includes(READER) && calls[0].args.includes('--csv'));
  assert.ok(!calls[1].args.includes('127.0.0.1') && calls[1].args.includes('timetable') && !calls[1].args.includes('--csv'));
});

test('the reader may connect and read, its transactions are read-only and it may not create', () => {
  const sql = readerSql();
  assert.match(sql, /CREATE ROLE timetable_reader LOGIN/);
  assert.match(sql, /ALTER ROLE timetable_reader SET default_transaction_read_only = on/);
  assert.match(sql, /GRANT pg_read_all_data TO timetable_reader/);
  assert.match(sql, /REVOKE CREATE ON SCHEMA public FROM PUBLIC/);
  assert.doesNotMatch(sql, /GRANT (ALL|INSERT|UPDATE|DELETE|pg_write_all_data)/i);
});

test('the reader\'s SQL goes to the server as one -c string, never through psql\'s input', () => {
  const { run, calls } = fakeDocker([]);
  psql('SELECT 1;\nSELECT 2', { run });
  assert.equal(calls[0].input, undefined, 'psql reads no input, so it runs no meta-commands');
  assert.deepEqual(calls[0].args.slice(-2), ['-c', 'SELECT 1;\nSELECT 2']);
  assert.ok(!calls[0].args.includes('-i'), 'no stdin is attached');
  assert.ok(calls[0].args.includes('-u') && calls[0].args[calls[0].args.indexOf('-u') + 1] === 'postgres', 'not as root');
});

test('meta-commands are refused before psql runs, so \\connect and \\! cannot get round the reader', async () => {
  const { run, calls } = fakeDocker([]);
  const tools = createTools({ run });
  for (const sql of ['\\connect - timetable\nDELETE FROM dataset;', '\\! id', '  \\c timetable timetable /var/run/postgresql\nSELECT 1', '\n\\copy dataset to x']) {
    await assert.rejects(tools.query.call({ sql }), /meta-commands such as \\connect, \\! or \\d are refused/, sql);
  }
  assert.equal(calls.length, 0, 'nothing ran');
});

test('a missing container names the command that starts it; psql errors lose their prefix', () => {
  const missing = { run: () => ({ status: 1, stdout: '', stderr: `Error response from daemon: No such container: ${DB}` }) };
  assert.throws(() => psql('SELECT 1', missing), (e) => e instanceof ToolError && /setup\.mjs --wait/.test(e.message));
  const { run } = fakeDocker([[/DELETE/, READ_ONLY]]);
  assert.throws(() => psql('DELETE FROM dataset', { run }), { message: 'ERROR:  cannot execute DELETE in a read-only transaction' });
  const broken = { run: () => ({ error: Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' }) }) };
  assert.throws(() => psql('SELECT 1', broken), /docker could not run psql \(ENOENT\)/);
});

test('list_tables lists the tables, and with a table its columns, constraints and indexes', async () => {
  const { run, calls } = fakeDocker([
    [/FROM pg_class/, 'table,rows,size\ndataset,1,128 kB\n'],
    [/information_schema\.columns/, 'column,type,nullable,default\nid,uuid,NO,\n'],
    [/pg_constraint/, 'constraint,definition\ndataset_pkey,PRIMARY KEY (id)\n'],
    [/pg_indexes/, 'index,definition\ndataset_pkey,CREATE UNIQUE INDEX\n'],
  ]);
  const tools = createTools({ run });
  assert.match(await tools.list_tables.call({}), /dataset,1,128 kB/);
  const detail = await tools.list_tables.call({ table: 'Dataset' });
  assert.match(detail, /^Table dataset\ncolumn,type/);
  assert.match(detail, /Constraints\nconstraint,definition\ndataset_pkey,PRIMARY KEY/);
  assert.match(detail, /Indexes\nindex,definition/);
  assert.ok(calls.slice(1).every((c) => !/Dataset/.test(c.sql)), 'the name is lower-cased');
});

test('list_tables refuses names that are not plain and tables that do not exist', async () => {
  const { run, calls } = fakeDocker([[/information_schema/, 'column,type,nullable,default\n']]);
  const tools = createTools({ run });
  await assert.rejects(tools.list_tables.call({ table: "x'; DROP TABLE dataset; --" }), /must be a plain name/);
  assert.equal(calls.length, 0, 'nothing ran for a name that is not plain');
  await assert.rejects(tools.list_tables.call({ table: 'nope' }), /Unknown table "nope"/);
});

test('query returns the rows as CSV, says when there are none and passes refusals on', async () => {
  const { run } = fakeDocker([[/count/, 'count\n251\n'], [/DELETE/, READ_ONLY], [/^SET/, '']]);
  const tools = createTools({ run });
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

test('the setup check passes when the reader sees rows and every write is refused', () => {
  const { run, calls } = fakeDocker([
    [/^SELECT count/, ' count \n-------\n     1\n'], [/^DELETE/, READ_ONLY], [/^SELECT 1;/, { error: 'ERROR:  syntax error at or near "\\"' }],
    [/CREATE TABLE/, DENIED], [/IS NULL/, 'gone\nt\n'],
  ]);
  assert.equal(checkReader({ run }), 'reader sees 1 rows in dataset; writing is refused');
  assert.equal(calls.length, 4 + 1 + 1, 'count, three writes, the meta-command after SQL and the table check');
  assert.match(calls[4].sql, /^SELECT 1;\n\\connect - timetable/);
});

test('the setup check fails when a meta-command gets through or a probe left its table', () => {
  const base = [[/^SELECT count/, '1\n'], [/^DELETE/, READ_ONLY], [/^(SET|CREATE) /, DENIED]];
  const hidden = fakeDocker([...base, [/reader_probe'\) IS NULL/, 'gone\nt\n']]);
  assert.throws(() => checkReader({ run: hidden.run }), /could run the meta-command: SELECT 1;\n\\connect - timetable/);
  const left = fakeDocker([...base, [/^SELECT 1;/, { error: 'ERROR:  syntax error at or near "\\"' }], [/IS NULL/, 'gone\nf\n']]);
  assert.throws(() => checkReader({ run: left.run }), /created the table reader_probe/);
  assert.equal(META_PROBES.length, 3);
});

test('the setup check fails when the reader sees nothing or may write', () => {
  const empty = fakeDocker([[/^SELECT count/, '0\n']]);
  assert.throws(() => checkReader({ run: empty.run }), /sees no rows in dataset/);
  const writes = fakeDocker([[/^SELECT count/, '1\n'], [/^DELETE/, READ_ONLY]]);
  assert.throws(() => checkReader({ run: writes.run }), /the reader could run: CREATE TABLE reader_probe/);
  const other = fakeDocker([[/^SELECT count/, '1\n'], [/^DELETE/, { error: 'ERROR:  syntax error' }]]);
  assert.throws(() => checkReader({ run: other.run }), /syntax error/);
});

test('the server speaks MCP: initialize, tools/list, tools/call with errors as isError', async () => {
  const tools = createTools({ run: fakeDocker([[/count/, 'count\n1\n']]).run });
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
  await assert.rejects(tools.query.call({ sql: 'BEGIN READ WRITE; DELETE FROM dataset; COMMIT;' }), /permission denied/);
  await assert.rejects(tools.query.call({ sql: '\\connect - timetable\nDELETE FROM dataset;' }), /meta-commands/);
  await assert.rejects(tools.query.call({ sql: 'SELECT 1;\n\\connect - timetable\nDELETE FROM dataset;' }), /syntax error/);
  assert.match(await tools.query.call({ sql: 'SELECT current_user' }), /timetable_reader/);
  assert.match(checkReader(), /writing is refused/);
});
