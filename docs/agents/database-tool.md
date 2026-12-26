# The database tool of the agents

Agents write migrations, JSONB mappings and queries, and saw their effect only through tests. The MCP
server `database` (`tools/database/server.mjs`, ticket #78) lets them read the Postgres of their
workspace instead: the schema made by the Flyway scripts of the branch and the sample
`data/ai-sit.json`, imported through the REST API.

| Tool | Input | Answer |
| --- | --- | --- |
| `list_tables` | none | Every table of the schema `public` with its rows and size, as CSV |
| `list_tables` | `table` (a plain name such as `dataset`) | Its columns with type, nullability and default, its constraints and its indexes |
| `query` | `sql` (one or more statements; `EXPLAIN` works too) | The rows as CSV, cut after 20000 characters with a note to add `LIMIT` |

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
in the schema `public`. It owns nothing, so even `BEGIN READ WRITE` or `SET
default_transaction_read_only = off` leaves it without the right to write, create or drop. The user is
made in the setup, not in a Flyway migration, so the application and its images never contain it.

## No way round the user
The read-only user protects only as long as the tool cannot change who is connected. psql reads
meta-commands from its input: `\connect - timetable` would reconnect as the owner (the image trusts
connections over the socket and from 127.0.0.1), and `\!` would run a shell in the container. So the
tool never sends the agent's SQL through psql's input. It passes the text as one `psql -c` string,
which psql hands to the server unchanged, and the server answers a backslash with a syntax error. A
`-c` string that starts with a backslash would be one meta-command, so the tool refuses such text
before psql runs. The `docker exec` runs as the image's unprivileged user `postgres`, not as root.

The setup then checks it (`checkReader`): the reader must see the sample in `dataset`; `DELETE`,
`CREATE TABLE` and `CREATE TABLE` after switching read-only off must be refused; so must `\connect -
timetable` followed by `CREATE TABLE`, `\! id`, and the same reconnect hidden after `SELECT 1;`; and
no probe may have left the table `reader_probe`. A failing check fails the setup, so `setup.mjs
--wait` reports it. Making and checking the user takes about 0.3 s.

## Why its own small server
Maintained Postgres MCP servers exist, but each would be another package downloaded by `npx` or
another image at the start of every run, with its own way of connecting. The tool needs two read
calls, and the timetable tool already shows the pattern: MCP over stdio is newline-delimited JSON-RPC,
so about 200 lines without dependencies do it. The queries run with `psql` inside the database
container (`docker exec -u postgres … psql -c`), over TCP with the reader's password, so the runner
needs no Postgres client.

## Who gets it
`agents/mcp/build.json`, that is every builder: the backend developer, the solver engineer, the
frontend developer, the test writer, the debugger and the improver. The model steps of
`.github/workflows/agent.yml` allow `mcp__database`; the configuration starts
`.control/tools/database/server.mjs`, the version from `main`.

## Checks
- `node --test tools/database/server.test.mjs`: both tools and the setup check against a fake docker,
  the MCP messages, the wiring above (every server of `agents/mcp` is allowed in every model step),
  that the reader's SQL goes as `-c` and meta-commands are refused before psql runs, and, when the
  workspace database runs, the real reader: it lists the tables, reads the sample and cannot write,
  not even after `\connect`.
- `node tools/workspace/setup.mjs`: its line ends with `database reader sees … rows in dataset;
  writing is refused`.
