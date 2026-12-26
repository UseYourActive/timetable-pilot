# The database tool of the agents

Agents write migrations, JSONB mappings and queries, and saw their effect only through tests. The MCP
server `database` (`tools/database/server.mjs`, ticket #78) lets them read the Postgres of their
workspace instead: the schema made by the Flyway scripts of the branch and the sample
`data/ai-sit.json`, imported through the REST API.

| Tool | Input | Answer |
| --- | --- | --- |
| `list_tables` | none | Every table of the schema `public` with its rows and size, as CSV |
| `list_tables` | `table` (a plain name such as `dataset`) | Its columns with type, nullability and default, its constraints and its indexes |
| `query` | `sql` (one statement; `EXPLAIN` and `COPY … TO STDOUT` work too) | The rows as CSV, cut after 20000 characters with a note to add `LIMIT` |

A wrong input, a refused statement or a database that is not running gives a readable answer with
`isError`; the last names the command that starts it.

## Which database
The one that `node tools/workspace/setup.mjs` starts anyway for the server: the container
`timetable-agent-db` (`postgres:17-alpine`, port 55432). The server's Flyway runs the migrations of
the branch at its start, and the setup imports the sample. So the tool needs no second database, no
second migration run and no download, and it shows the data the running server works on.

The database exists only during the run: the setup starts it on the empty runner of the run,
`setup.mjs --stop` and a failed setup remove it, and the runner is thrown away afterwards. Only runs
that prepare the workspace start it (`agent.yml`: builders, the UI tester and the code reviewer); the
others start nothing, so they are not slower at all.

## A user that may only read
After the import the setup creates the login `timetable_reader` as the owner (`readerSql`): it may
connect and holds `pg_read_all_data`, its transactions are read-only by default
(`default_transaction_read_only`), its statements stop after 30 s, and nobody but the owner may create
in the schema `public`. It owns nothing, so it has no right to write, create or drop tables. Every role
may create large objects (rows of `pg_largeobject`), so the setup also takes `EXECUTE` on their
writing functions (`lo_create`, `lo_from_bytea`, `lo_put`, `lo_unlink`, `lowrite`, `lo_truncate`, …,
`LARGE_OBJECT_WRITERS`) from `PUBLIC`. The user is made in the setup, not in a Flyway migration, so
the application and its images never contain it.

## No way round the user
Rights alone are not enough: `default_transaction_read_only` is only a default that the reader can
switch off for its session, and any role may change its own role settings (`ALTER ROLE … SET`) and
password. And psql would read meta-commands such as `\connect - timetable` (a reconnect as the owner,
which the image trusts over the socket) or `\!` (a shell in the container).

So the reader's SQL never goes through psql. `tools/database/wire.mjs` is a small client of the
PostgreSQL protocol (about 200 lines, no dependencies) that connects over TCP to port 55432 with the
reader's password (SCRAM-SHA-256). For every call it
1. sends `-c default_transaction_read_only=on -c statement_timeout=30s` with the login, so settings the
   role might have win nothing;
2. opens `BEGIN TRANSACTION READ ONLY`;
3. sends the agent's text as one statement of the extended protocol (`Parse`). The server refuses a
   text with a second command ("cannot insert multiple commands into a prepared statement"), so
   `SET transaction_read_only = off; SELECT lo_create(0)` never gets to its second half. A single
   statement cannot turn its own transaction read-write once it has taken its snapshot ("transaction
   read-write mode must be set before any query"), and `SET transaction_read_only = off` or `COMMIT`
   alone has nothing after it;
4. always sends `ROLLBACK`, and closes the connection.

Every write in a read-only transaction is refused: tables, large objects, `ALTER ROLE`, `ALTER
DEFAULT PRIVILEGES`. A backslash is just a character that the server answers with a syntax error.
Only the setup still uses psql, as the owner and with constant SQL.

The setup then checks it (`checkReader`): the reader must see the sample in `dataset`, every one of
the `WRITE_PROBES` must be refused (plain `DELETE` and `CREATE TABLE`, `BEGIN READ WRITE; …`, read-only
switched off before `CREATE TABLE` and before `lo_create`, `lo_create` and `lo_from_bytea` alone,
`set_config('transaction_read_only', …)`, `ALTER ROLE timetable_reader SET …` and `PASSWORD`, `ALTER
DEFAULT PRIVILEGES`, `\connect`, `\!` and a reconnect hidden after `SELECT 1;`), and afterwards
nothing of them may be left (`NOTHING_LEFT`): no table `reader_probe`, no large object, no default
privilege, and the role settings exactly as made. A failing check fails the setup, so `setup.mjs
--wait` reports it. Making and checking the user takes about 0.2 s.

## Why its own small server
Maintained Postgres MCP servers exist, but each would be another package downloaded by `npx` or
another image at the start of every run, with its own way of connecting and of keeping the reader
read-only. The tool needs two read calls, and the timetable
tool already shows the pattern: MCP over stdio is newline-delimited JSON-RPC, so about 250 lines
without dependencies do it, plus the protocol client above, so the runner needs no Postgres client.

## Who gets it
`agents/mcp/build.json`, that is every builder: the backend developer, the solver engineer, the
frontend developer, the test writer, the debugger and the improver. The model steps of
`.github/workflows/agent.yml` allow `mcp__database`; the configuration starts
`.control/tools/database/server.mjs`, the version from `main`.

## Checks
- `node --test tools/database/server.test.mjs`: both tools and the setup check against a fake reader,
  the MCP messages, the wiring above (every server of `agents/mcp` is allowed in every model step),
  that the reader's SQL goes through the client with the read-only options, and, when the workspace
  database runs, the real reader: it lists the tables, reads the sample and cannot write, not with
  two statements, large objects, `ALTER ROLE` or `\connect`.
- `node --test tools/database/wire.test.mjs`: SCRAM against the example of RFC 7677, CSV, error texts,
  and a session against a fake server: login options, `BEGIN TRANSACTION READ ONLY`, one `Parse`,
  `ROLLBACK`, also when the statement is refused.
- `node tools/workspace/setup.mjs`: its line ends with `database reader sees … rows in dataset;
  writing is refused`.
