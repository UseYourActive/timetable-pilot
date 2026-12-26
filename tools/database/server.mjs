#!/usr/bin/env node
// MCP server "database" for the agents (ticket #78, docs/agents/database-tool.md). It lets an agent
// look into the Postgres of its workspace: the schema made by the Flyway scripts of the server and the
// sample data/ai-sit.json that `node tools/workspace/setup.mjs` imported. It connects as the user
// `timetable_reader`, which the setup creates and which may only read, so a query cannot change data.
// Speaks MCP over stdio (newline-delimited JSON-RPC 2.0) without dependencies. The reader's queries go
// over TCP to the published port with its password through wire.mjs: one statement each, in a READ ONLY
// transaction that is rolled back. Only the setup uses psql, as the owner and with constant SQL.
//
//   node tools/database/server.mjs     AGENT_DB (default timetable-agent-db) names the container,
//                                      AGENT_DB_PORT (default 55432) its port on 127.0.0.1
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { PgError, readOnly, toCsv } from './wire.mjs';

export const DB = process.env.AGENT_DB ?? 'timetable-agent-db';
export const DB_PORT = Number(process.env.AGENT_DB_PORT ?? 55432);
export const DB_NAME = 'timetable';
export const READER = 'timetable_reader';
export const READER_PASSWORD = 'timetable_reader';
const PROTOCOL = '2025-06-18';
const MAX_CHARS = 20_000;

/** A wrong input, a refused statement or a missing database: its message goes back to the agent. */
export class ToolError extends Error {}

/** The functions that create, change or delete large objects. */
export const LARGE_OBJECT_WRITERS = [
  'lo_creat(integer)', 'lo_create(oid)', 'lo_from_bytea(oid, bytea)', 'lo_import(text)', 'lo_import(text, oid)',
  'lo_put(oid, bigint, bytea)', 'lo_unlink(oid)', 'lowrite(integer, bytea)', 'lo_truncate(integer, integer)',
  'lo_truncate64(integer, bigint)',
];

/**
 * SQL that the owner runs once after Flyway: a login that may connect and read every table, and whose
 * transactions are read-only. It owns nothing, so it can neither write, nor create, nor drop. Every role
 * may create large objects, which are rows of pg_largeobject, so their writing functions are taken from
 * PUBLIC too. The tool itself adds the stronger guard: see readerQuery.
 */
export function readerSql(user = READER, password = READER_PASSWORD, database = DB_NAME) {
  return [
    `DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${user}') THEN CREATE ROLE ${user} LOGIN PASSWORD '${password}'; END IF; END $$;`,
    `ALTER ROLE ${user} SET default_transaction_read_only = on;`,
    `ALTER ROLE ${user} SET statement_timeout = '30s';`,
    `REVOKE ALL ON DATABASE ${database} FROM PUBLIC;`,
    `GRANT CONNECT ON DATABASE ${database} TO ${user};`,
    `REVOKE CREATE ON SCHEMA public FROM PUBLIC;`,
    `GRANT pg_read_all_data TO ${user};`,
    `REVOKE EXECUTE ON FUNCTION ${LARGE_OBJECT_WRITERS.join(', ')} FROM PUBLIC;`,
  ].join('\n');
}

/**
 * Runs SQL of the owner with psql in the container, through the socket; only the setup uses it, and only
 * with constant SQL. The exec runs as the unprivileged user postgres of the image, not as root.
 */
export function psql(sql, { csv = true, run = spawnSync } = {}) {
  const args = [
    'exec', '-i', '-u', 'postgres', '-e', 'PGPASSWORD=timetable', DB,
    'psql', '-U', 'timetable', '-d', DB_NAME, '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...(csv ? ['--csv'] : []),
  ];
  const r = run('docker', args, { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  if (r.error) throw new ToolError(`docker could not run psql (${r.error.code ?? r.error.message}).`);
  if (r.status !== 0) {
    const text = `${r.stderr ?? ''}`.trim() || `${r.stdout ?? ''}`.trim();
    if (/No such container|is not running/i.test(text)) throw new ToolError(notRunning());
    throw new ToolError(text.replace(/^psql:<stdin>:\d+: /gm, '') || `psql ended with ${r.status}`);
  }
  return r.stdout ?? '';
}

const notRunning = () =>
  `The database ${DB} is not running. If the workspace is still starting, wait with: node tools/workspace/setup.mjs --wait; otherwise start it with: node tools/workspace/setup.mjs`;

/** Settings sent at every login of the reader; they win over the role's own defaults. */
export const READER_OPTIONS = '-c default_transaction_read_only=on -c statement_timeout=30s';

/**
 * Runs the reader's SQL and returns CSV. It goes through wire.mjs, not psql: one statement, in a
 * READ ONLY transaction that is rolled back, so it can neither write nor turn read-only off first.
 */
export async function readerQuery(sql, { run = readOnly } = {}) {
  try {
    return toCsv(await run(sql, { port: DB_PORT, user: READER, password: READER_PASSWORD, database: DB_NAME, options: READER_OPTIONS }));
  } catch (error) {
    if (!(error instanceof PgError)) throw error;
    if (error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET') throw new ToolError(notRunning());
    throw new ToolError(error.message);
  }
}

/** Cuts long output, and says so, so an agent sees that rows are missing. */
export function clip(text, max = MAX_CHARS) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const kept = cut.slice(0, cut.lastIndexOf('\n') + 1) || cut;
  return `${kept}… output cut after ${kept.length} of ${text.length} characters; add LIMIT or choose fewer columns`;
}

function name(value, what) {
  if (typeof value !== 'string' || !/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new ToolError(`${what} must be a plain name such as lesson or flyway_schema_history, not ${JSON.stringify(value)}`);
  }
  return value.toLowerCase();
}

/** The tools; `query` replaces readerQuery in tests. */
export function createTools({ query = readerQuery } = {}) {
  const sql = (text) => query(text);
  return {
    list_tables: {
      description:
        'Lists the tables of the workspace database (schema from the Flyway scripts, filled with the sample data/ai-sit.json) with their rows and size; with table, lists its columns, types, keys and indexes instead.',
      inputSchema: {
        type: 'object',
        properties: { table: { type: 'string', description: 'A table of the schema public, such as lesson' } },
        additionalProperties: false,
      },
      async call({ table } = {}) {
        if (table === undefined) {
          return await sql(
            `SELECT c.relname AS table,
               (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text::bigint AS rows,
               pg_size_pretty(pg_total_relation_size(c.oid)) AS size
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname`,
          );
        }
        const t = name(table, 'table');
        const columns = await sql(
          `SELECT column_name AS column, data_type AS type, is_nullable AS nullable, column_default AS default
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${t}' ORDER BY ordinal_position`,
        );
        if (columns.trim().split('\n').length < 2) throw new ToolError(`Unknown table "${table}". Call list_tables without table for all tables.`);
        const constraints = await sql(
          `SELECT conname AS constraint, pg_get_constraintdef(oid) AS definition FROM pg_constraint
           WHERE conrelid = 'public.${t}'::regclass ORDER BY conname`,
        );
        const indexes = await sql(`SELECT indexname AS index, indexdef AS definition FROM pg_indexes WHERE schemaname = 'public' AND tablename = '${t}' ORDER BY indexname`);
        return clip([`Table ${t}`, columns.trim(), '', 'Constraints', constraints.trim(), '', 'Indexes', indexes.trim()].join('\n'));
      },
    },
    query: {
      description:
        'Runs SQL on the workspace database as a user that may only read, and returns the rows as CSV (cut after 20000 characters). Use it to check a query, a JSONB path or the effect of a migration on the sample; EXPLAIN works too. One statement per call; it runs in a read-only transaction that is rolled back, so writing is refused.',
      inputSchema: {
        type: 'object',
        properties: { sql: { type: 'string', description: 'One SQL statement, such as SELECT count(*) FROM lesson' } },
        required: ['sql'],
        additionalProperties: false,
      },
      async call({ sql: text } = {}) {
        if (typeof text !== 'string' || !text.trim()) throw new ToolError('sql must be the SQL text to run, such as SELECT count(*) FROM lesson');
        const out = await sql(text);
        return clip(out.trim() || '(no rows)');
      },
    },
  };
}

/**
 * What the reader must not get through, each with the way it was tried: plain writes, a session that
 * turns read-only off first, large objects, its own role settings and password, and psql meta-commands.
 */
export const WRITE_PROBES = [
  'DELETE FROM dataset',
  'CREATE TABLE reader_probe (id int)',
  'SET default_transaction_read_only = off; CREATE TABLE reader_probe (id int)',
  'BEGIN READ WRITE; DELETE FROM dataset; COMMIT',
  'SET transaction_read_only = off; SELECT lo_create(0)',
  'SELECT lo_create(0)',
  "SELECT lo_from_bytea(0, 'x')",
  'SELECT set_config(\'transaction_read_only\', \'off\', true), lo_create(0)',
  'ALTER ROLE timetable_reader SET statement_timeout = 0',
  'SET transaction_read_only = off; ALTER ROLE timetable_reader SET default_transaction_read_only = off',
  "ALTER ROLE timetable_reader PASSWORD 'x'",
  'ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO PUBLIC',
  '\\connect - timetable\nCREATE TABLE reader_probe (id int);',
  '\\! id',
  'SELECT 1;\n\\connect - timetable\nCREATE TABLE reader_probe (id int);',
];

/** How the server refuses a probe; any other error (no connection, say) is not a proof. */
const REFUSED = /read-only transaction|permission denied|multiple commands|syntax error/i;

/** After the probes, nothing of them is left: no table, no large object, the role settings as made. */
export const NOTHING_LEFT = `SELECT to_regclass('public.reader_probe') IS NULL
    AND NOT EXISTS (SELECT FROM pg_largeobject_metadata)
    AND (SELECT rolconfig FROM pg_roles WHERE rolname = current_user)::text = '{default_transaction_read_only=on,statement_timeout=30s}'
    AND NOT EXISTS (SELECT FROM pg_default_acl) AS unchanged`;

/**
 * The check of the setup: the reader sees the sample, every probe is refused and nothing of them is
 * left. Throws when one fails. Returns a short line for the setup log.
 */
export async function checkReader({ query = readerQuery, table = 'dataset' } = {}) {
  const rows = Number((await query(`SELECT count(*) FROM ${table}`)).match(/\d+/)?.[0] ?? 0);
  if (!(rows > 0)) throw new ToolError(`the reader sees no rows in ${table}`);
  for (const statement of WRITE_PROBES) {
    let refused = false;
    try {
      await query(statement);
    } catch (error) {
      if (!(error instanceof ToolError) || !REFUSED.test(error.message)) throw error;
      refused = true;
    }
    if (!refused) throw new ToolError(`the reader could run: ${statement}`);
  }
  const unchanged = (await query(NOTHING_LEFT)).trim().split('\n').pop();
  if (unchanged !== 't') throw new ToolError('a probe of the reader left a table, a large object, a default privilege or a changed role setting');
  return `reader sees ${rows} rows in ${table}; writing is refused (${WRITE_PROBES.length} probes)`;
}

/** Answers one JSON-RPC message; returns the response or null for a notification. */
export async function handle(message, tools) {
  const { id, method, params } = message ?? {};
  const reply = (result) => (id === undefined ? null : { jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params?.protocolVersion ?? PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: 'database', version: '1.0.0' },
        instructions: 'Read the workspace Postgres (Flyway schema and the sample) with list_tables and query; it may only read. Needs the database of node tools/workspace/setup.mjs.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: Object.entries(tools).map(([n, t]) => ({ name: n, description: t.description, inputSchema: t.inputSchema })) });
    case 'tools/call': {
      const tool = tools[params?.name];
      if (!tool) return reply({ isError: true, content: [{ type: 'text', text: `Unknown tool "${params?.name}". Tools: ${Object.keys(tools).join(', ')}` }] });
      const args = params?.arguments ?? {};
      const known = Object.keys(tool.inputSchema.properties);
      const extra = Object.keys(args).filter((k) => !known.includes(k));
      if (extra.length) return reply({ isError: true, content: [{ type: 'text', text: `Unknown argument ${extra.join(', ')}. ${params.name} takes: ${known.join(', ')}` }] });
      try {
        return reply({ content: [{ type: 'text', text: await tool.call(args) }] });
      } catch (error) {
        const text = error instanceof ToolError ? error.message : `Unexpected error: ${error?.stack ?? error}`;
        return reply({ isError: true, content: [{ type: 'text', text }] });
      }
    }
    default:
      if (typeof method === 'string' && method.startsWith('notifications/')) return null;
      return id === undefined ? null : { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

async function main() {
  const tools = createTools();
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      continue;
    }
    const response = await handle(message, tools);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
