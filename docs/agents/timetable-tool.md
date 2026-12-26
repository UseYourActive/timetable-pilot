# The timetable tool of the agents

An agent that changes a rule or the solver can run tests, but it cannot see the timetable that comes
out. The MCP server `timetable` (`tools/timetable/server.mjs`, ticket #79) plans the sample and shows
the result as a planner would see it.

| Tool | Input | Answer |
| --- | --- | --- |
| `plan_sample` | `seconds` (1 to 3600, default 30) | Plans `data/ai-sit.json` for that time; the score, feasible or not, unplaced classes and the broken rules with their counts |
| `explain_result` | `timetableId` (default: the last run), `rule` (such as `R10`), `examples` (0 to 50, default 5) | Per broken rule its level, matches, score, examples and causes |
| `show_sheet` | `teacher` (name, part of it, or id) or `specialty`, `course` and `group` | The sheets of that teacher or group as text, day by day, with time, subgroup, type, subject, teacher, room and weeks |

A wrong input gives a readable answer with `isError`: an unknown teacher, specialty or group lists
the known ones, a rule that is not broken lists the broken ones, and a server that does not answer
names the command that starts it.

## Token
The API checks bearer tokens (`docs/architecture/access.md`), and the staff token is enough for every
call of the tool. Each request carries `Authorization: Bearer <token>`, taken in this order:
1. the environment variable `TIMETABLE_TOKEN`, if set and not empty;
2. otherwise the file `.run/staff-token` in the working directory (the workspace root, not the folder
   of `server.mjs`, which is `.control/` for the agents), with surrounding white space removed.

The file is read again for every request, so a new `node tools/workspace/setup.mjs` run, which makes
a new key pair and new tokens, is picked up without restarting the MCP server. Without a token the
request is still sent, so the public time grid works.

On `HTTP 401` the tool says whether no token was found (and where it looked) or the server refused
the token, because it expired after a week or comes from an older setup run. The fix is the same:
start or restart the workspace with `node tools/workspace/setup.mjs`, or set `TIMETABLE_TOKEN`.

## The same code as the application
The tool does not plan or explain by itself. It calls the REST API of the server that
`node tools/workspace/setup.mjs` starts with the sample (`TIMETABLE_URL`, default
`http://localhost:8095`): `POST /api/timetables` plans with the solver configuration and the
constraints of the branch, `GET .../violations` explains with `ViolationExplainer`, and
`GET .../sheets` builds the same sheets the web client shows and the exporters write. So a change on
the branch shows up in the answers once the server is built again (`setup.mjs`), and the explanation
equals the REST API by construction.

The runs stay in memory: the server keeps each solved timetable, and the tool keeps its status and
explanation per run, so `explain_result` and `show_sheet` never plan again.

## Why a Node server over the REST API
The ticket suggested the Quarkus MCP server extension or the Java SDK. Both would put a second entry
point into the application or a new Java module that starts its own solver, database and import, and
the first one would ship in the container image, which the ticket rules out. The workspace already
runs the real server with the sample, so a small client of its API gives the same answers with less
code: no dependencies (MCP over stdio is newline-delimited JSON-RPC), nothing in the image, and the
answers are those of the running application, not of a copy of it.

## Who gets it
`agents/mcp/build.json` (every builder, among them the solver engineer, the backend developer, the
test writer and the debugger) and `agents/mcp/review.json` (the code reviewer, whose run now prepares
the workspace too). The model steps of `.github/workflows/agent.yml` allow `mcp__timetable`. The
configuration starts `.control/tools/timetable/server.mjs`, the version from `main`, like the other
tools of the run.

## Checks
- `node --test tools/timetable/server.test.mjs`: every tool against a fake of the REST API, including
  wrong input, the wiring above, and the token (sources, order, a changed file, `401`).
- `node tools/timetable/sample-check.mjs [seconds]`: every tool with the sample on the running server
  over stdio, an unknown group and teacher, and the explanation compared with
  `GET /api/timetables/{id}/violations` (sent with the same token).
