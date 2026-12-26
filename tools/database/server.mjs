#!/usr/bin/env node
// MCP server "database" for the agents (ticket #78, docs/agents/database-tool.md). It lets an agent
// look into the Postgres of its workspace: the schema made by the Flyway scripts of the server and the
// sample data/ai-sit.json that `node tools/workspace/setup.mjs` imported. It connects as the user
// `timetable_reader`, which the setup creates and which may only read, so a query cannot change data.
// Speaks MCP over stdio (newline-delimited JSON-RPC 2.0) without dependencies: the queries run with
// psql inside the database container (`docker exec`), over TCP with the reader's password.
//
//   node tools/database/server.mjs     AGENT_DB (default timetable-agent-db) names the container
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

export const DB = process.env.AGENT_DB ?? 'timetable-agent-db';
export const DB_NAME = 'timetable';
export const READER = 'timetable_reader';
export const READER_PASSWORD = 'timetable_reader';
const PROTOCOL = '2025-06-18';
const MAX_CHARS = 20_000;

/** A wrong input, a refused statement or a missing database: its message goes back to the agent. */
export class ToolError extends Error {}

/**
 * SQL that the owner runs once after Flyway: a login that may connect and read every table, and whose
 * transactions are read-only. It owns nothing, so it can neither write, nor create, nor drop.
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
  ].join('\n');
}

/**
 * Runs psql in the container; `as` is 'reader' (over TCP with the password) or 'owner'.
 * The reader's SQL goes to the server as one `-c` string, never through psql's input, so psql reads no
 * meta-commands from it: `\connect` to the owner or `\!` for a shell would get round the read-only user.
 * A `-c` string that starts with a backslash would be one meta-command, so such text is refused. The
 * exec runs as the unprivileged user postgres of the image, not as root.
 */
export function psql(sql, { as = 'reader', csv = true, run = spawnSync } = {}) {
  const owner = as === 'owner';
  if (!owner && /^\s*\\/.test(sql)) {
    throw new ToolError('psql meta-commands such as \\connect, \\! or \\d are refused; send SQL only (list_tables shows tables and columns).');
  }
  const login = owner ? ['-U', 'timetable'] : ['-h', '127.0.0.1', '-U', READER];
  const args = [
    'exec', ...(owner ? ['-i'] : []), '-u', 'postgres', '-e', `PGPASSWORD=${owner ? 'timetable' : READER_PASSWORD}`, DB,
    'psql', ...login, '-d', DB_NAME, '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...(csv ? ['--csv'] : []),
    ...(owner ? [] : ['-c', sql]),
  ];
  const r = run('docker', args, { input: owner ? sql : undefined, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  if (r.error) throw new ToolError(`docker could not run psql (${r.error.code ?? r.error.message}).`);
  if (r.status !== 0) {
    const text = `${r.stderr ?? ''}`.trim() || `${r.stdout ?? ''}`.trim();
    if (/No such container|is not running/i.test(text)) {
      throw new ToolError(
        `The database ${DB} is not running. If the workspace is still starting, wait with: node tools/workspace/setup.mjs --wait; otherwise start it with: node tools/workspace/setup.mjs`,
      );
    }
    throw new ToolError(text.replace(/^psql:<stdin>:\d+: /gm, '') || `psql ended with ${r.status}`);
  }
  return r.stdout ?? '';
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

/** The tools; `run` replaces spawnSync in tests. */
export function createTools({ run = spawnSync } = {}) {
  const sql = (text, opts) => psql(text, { run, ...opts });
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
          return sql(
            `SELECT c.relname AS table,
               (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text::bigint AS rows,
               pg_size_pretty(pg_total_relation_size(c.oid)) AS size
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname;`,
          );
        }
        const t = name(table, 'table');
        const columns = sql(
          `SELECT column_name AS column, data_type AS type, is_nullable AS nullable, column_default AS default
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${t}' ORDER BY ordinal_position;`,
        );
        if (columns.trim().split('\n').length < 2) throw new ToolError(`Unknown table "${table}". Call list_tables without table for all tables.`);
        const constraints = sql(
          `SELECT conname AS constraint, pg_get_constraintdef(oid) AS definition FROM pg_constraint
           WHERE conrelid = 'public.${t}'::regclass ORDER BY conname;`,
        );
        const indexes = sql(`SELECT indexname AS index, indexdef AS definition FROM pg_indexes WHERE schemaname = 'public' AND tablename = '${t}' ORDER BY indexname;`);
        return clip([`Table ${t}`, columns.trim(), '', 'Constraints', constraints.trim(), '', 'Indexes', indexes.trim()].join('\n'));
      },
    },
    query: {
      description:
        'Runs SQL on the workspace database as a user that may only read, and returns the rows as CSV (cut after 20000 characters). Use it to check a query, a JSONB path or the effect of a migration on the sample; EXPLAIN works too. Writing is refused.',
      inputSchema: {
        type: 'object',
        properties: { sql: { type: 'string', description: 'One or more SQL statements, such as SELECT count(*) FROM lesson' } },
        required: ['sql'],
        additionalProperties: false,
      },
      async call({ sql: text } = {}) {
        if (typeof text !== 'string' || !text.trim()) throw new ToolError('sql must be the SQL text to run, such as SELECT count(*) FROM lesson');
        const out = sql(text);
        return clip(out.trim() || '(no rows)');
      },
    },
  };
}

/** Writes through psql meta-commands: a reconnect as the owner, a shell, and one hidden after SQL. */
export const META_PROBES = [
  '\\connect - timetable\nCREATE TABLE reader_probe (id int);',
  '\\! id',
  'SELECT 1;\n\\connect - timetable\nCREATE TABLE reader_probe (id int);',
];

/**
 * The check of the setup: the reader sees the sample, and writing is refused, in plain SQL and through
 * psql meta-commands. Throws when either fails. Returns a short line for the setup log.
 */
export function checkReader({ run = spawnSync, table = 'dataset' } = {}) {
  const rows = Number(psql(`SELECT count(*) FROM ${table};`, { run, csv: false }).match(/\d+/)?.[0] ?? 0);
  if (!(rows > 0)) throw new ToolError(`the reader sees no rows in ${table}`);
  for (const statement of [`DELETE FROM ${table};`, 'CREATE TABLE reader_probe (id int);', 'SET default_transaction_read_only = off; CREATE TABLE reader_probe (id int);']) {
    let refused = false;
    try {
      psql(statement, { run });
    } catch (error) {
      if (!(error instanceof ToolError) || !/read-only|permission denied/i.test(error.message)) throw error;
      refused = true;
    }
    if (!refused) throw new ToolError(`the reader could run: ${statement}`);
  }
  for (const statement of META_PROBES) {
    let refused = false;
    try {
      psql(statement, { run });
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      refused = true;
    }
    if (!refused) throw new ToolError(`the reader could run the meta-command: ${statement}`);
  }
  const left = psql("SELECT to_regclass('public.reader_probe') IS NULL AS gone;", { run }).trim().split('\n').pop();
  if (left !== 't') throw new ToolError('a probe of the reader created the table reader_probe');
  return `reader sees ${rows} rows in ${table}; writing is refused`;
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
