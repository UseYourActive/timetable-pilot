#!/usr/bin/env node
// MCP server "timetable" for the agents (ticket #79, docs/agents/timetable-tool.md). It plans the
// sample with the running application and explains the result, so an agent sees what a change of a
// rule does to a timetable. Every answer comes from the REST API of the server started by
// `node tools/workspace/setup.mjs`, so it uses the same planning, explaining and sheet code as the
// application. Speaks MCP over stdio (newline-delimited JSON-RPC 2.0) without dependencies.
//
//   node tools/timetable/server.mjs     TIMETABLE_URL (default http://localhost:8095) names the server
//
// Every request carries `Authorization: Bearer <token>` (ticket #231): TIMETABLE_TOKEN if set and not
// empty, otherwise .run/staff-token in the working directory, read again for every request.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SAMPLE_NAME = 'ai-sit.json';
const PROTOCOL = '2025-06-18';

/** A wrong input or a missing server: its message goes back to the agent as it is. */
export class ToolError extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Where the token file lies: in the working directory (the workspace), never next to this file. */
export const tokenFile = (cwd = process.cwd()) => join(cwd, '.run', 'staff-token');

/**
 * The bearer token of the workspace, or null: TIMETABLE_TOKEN if set and not empty, otherwise the
 * trimmed content of <cwd>/.run/staff-token written by `node tools/workspace/setup.mjs`.
 */
export function readToken({ env = process.env, cwd = process.cwd() } = {}) {
  const fromEnv = env.TIMETABLE_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const file = tokenFile(cwd);
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8').trim() || null;
}

/**
 * The REST API of the application, with readable errors. `getToken` is asked before every request,
 * so a new setup run is picked up without a restart; `where` names the token sources for messages.
 */
export function api(base, fetchImpl = fetch, getToken = () => null, where = `TIMETABLE_TOKEN or ${tokenFile()}`) {
  async function call(method, path, body) {
    let response;
    const bearer = getToken();
    const headers = body === undefined ? {} : { 'content-type': 'application/json; charset=utf-8' };
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body),
      });
    } catch (error) {
      throw new ToolError(
        `The server at ${base} does not answer (${error.cause?.code ?? error.message}). If it is still starting, wait with: node tools/workspace/setup.mjs --wait; otherwise start it with: node tools/workspace/setup.mjs`,
      );
    }
    const text = await response.text();
    if (!response.ok) {
      let detail = text.replace(/\s+/g, ' ').slice(0, 300);
      try {
        const problem = JSON.parse(text);
        detail = problem.detail ?? problem.title ?? detail;
      } catch {
        // not a problem document
      }
      if (response.status === 401) {
        const cause = bearer ? 'the server does not accept the token (expired, or from an older setup run)' : `no token found in ${where}`;
        throw new ToolError(
          `${method} ${path} failed with HTTP 401: the server wants a token, and ${cause}. Start or restart the workspace with: node tools/workspace/setup.mjs (it writes .run/staff-token), or set TIMETABLE_TOKEN.`,
        );
      }
      throw new ToolError(`${method} ${path} failed with HTTP ${response.status}: ${detail}`);
    }
    return text ? JSON.parse(text) : null;
  }
  return { get: (path) => call('GET', path), post: (path, body) => call('POST', path, body) };
}

/** Days and hours of the official grid, for labels. */
async function grid(rest) {
  const g = await rest.get('/api/time-grid');
  return {
    day: Object.fromEntries(g.days.map((d) => [d.day, d.label])),
    hour: Object.fromEntries(g.hours.map((h) => [h.index, h])),
  };
}

function wholeSeconds(value) {
  if (value === undefined || value === null) return 30;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 3600) {
    throw new ToolError(`seconds must be a whole number from 1 to 3600, not ${JSON.stringify(value)}`);
  }
  return value;
}

function sameText(a, b) {
  return String(a).trim().toLocaleLowerCase('bg') === String(b).trim().toLocaleLowerCase('bg');
}

/** The tools; `state` keeps the runs of this session in memory, so explaining does not plan again. */
export function createTools({
  base = process.env.TIMETABLE_URL ?? 'http://localhost:8095',
  fetchImpl = fetch,
  pollMs = 1000,
  samplePath = join(ROOT, 'data', SAMPLE_NAME),
  env = process.env,
  cwd = process.cwd(),
  token = () => readToken({ env, cwd }),
} = {}) {
  const rest = api(base, fetchImpl, token, `TIMETABLE_TOKEN or ${tokenFile(cwd)}`);
  const state = { last: null, runs: new Map() };

  async function sampleDataset() {
    const datasets = await rest.get('/api/datasets');
    const found = datasets.filter((d) => d.name === SAMPLE_NAME).at(-1);
    if (found) return found;
    return rest.post(`/api/datasets?name=${SAMPLE_NAME}`, readFileSync(samplePath));
  }

  async function run(id) {
    const wanted = id ?? state.last;
    if (!wanted) throw new ToolError('No timetable yet: call plan_sample first, or give timetableId.');
    if (typeof wanted !== 'string' || !/^[0-9a-f-]{36}$/i.test(wanted)) {
      throw new ToolError(`timetableId must be a UUID such as 086a57e3-bd16-4139-922d-262e12525062, not ${JSON.stringify(wanted)}`);
    }
    if (!state.runs.has(wanted)) state.runs.set(wanted, { status: await rest.get(`/api/timetables/${wanted}`) });
    const kept = state.runs.get(wanted);
    if (kept.status.status !== 'SOLVED') {
      throw new ToolError(`Timetable ${wanted} is ${kept.status.status}${kept.status.error ? `: ${kept.status.error}` : ''}; only a solved one can be explained.`);
    }
    return { id: wanted, kept };
  }

  async function violations(id) {
    const { kept } = await run(id);
    kept.violations ??= await rest.get(`/api/timetables/${kept.status.id}/violations`);
    return kept.violations;
  }

  function summary(list) {
    return list.map((v) => `${v.hard ? 'HARD' : 'soft'} ${v.rule} ${v.constraint}: ${v.matches} × → ${v.score}`).join('\n');
  }

  const tools = {
    plan_sample: {
      description:
        'Plans the sample data/ai-sit.json with the running application for a number of seconds and returns the score, the unplaced classes and the broken rules. The result stays in memory for explain_result and show_sheet.',
      inputSchema: {
        type: 'object',
        properties: { seconds: { type: 'integer', minimum: 1, maximum: 3600, description: 'Solver time limit, default 30' } },
        additionalProperties: false,
      },
      async call({ seconds } = {}) {
        const limit = wholeSeconds(seconds);
        const dataset = await sampleDataset();
        let status = await rest.post('/api/timetables', { datasetId: dataset.id, timeLimitSeconds: limit });
        const deadline = Date.now() + (limit + 120) * 1000;
        while (status.status === 'SOLVING' || status.status === 'QUEUED' || status.status === 'NOT_SOLVING') {
          if (Date.now() > deadline) throw new ToolError(`Timetable ${status.id} is still ${status.status} after ${limit + 120} s.`);
          await sleep(pollMs);
          status = await rest.get(`/api/timetables/${status.id}`);
        }
        state.runs.set(status.id, { status });
        if (status.status !== 'SOLVED') throw new ToolError(`Timetable ${status.id} ended as ${status.status}: ${status.error ?? 'no reason given'}`);
        state.last = status.id;
        const list = await violations(status.id);
        return [
          `Timetable ${status.id} of dataset ${dataset.id} (${SAMPLE_NAME}), ${limit} s`,
          `Score ${status.score}, ${status.feasible ? 'feasible' : 'NOT feasible'}, ${status.lessons} classes, ${status.unassigned ?? 0} unplaced`,
          'Broken rules (explain_result gives examples and causes):',
          summary(list) || '(none)',
        ].join('\n');
      },
    },
    explain_result: {
      description:
        'Explains the broken rules of the last planned timetable (or of timetableId): per rule the level, the number of matches, the score, examples and causes. Same content as GET /api/timetables/{id}/violations; does not plan again.',
      inputSchema: {
        type: 'object',
        properties: {
          timetableId: { type: 'string', description: 'Default: the last plan_sample run' },
          rule: { type: 'string', description: 'Only this rule id (such as R10) or constraint name' },
          examples: { type: 'integer', minimum: 0, maximum: 50, description: 'Examples per rule, default 5' },
        },
        additionalProperties: false,
      },
      async call({ timetableId, rule, examples } = {}) {
        if (examples !== undefined && (!Number.isInteger(examples) || examples < 0 || examples > 50)) {
          throw new ToolError(`examples must be a whole number from 0 to 50, not ${JSON.stringify(examples)}`);
        }
        const all = await violations(timetableId);
        const list = rule === undefined ? all : all.filter((v) => sameText(v.rule, rule) || sameText(v.constraint, rule));
        if (rule !== undefined && list.length === 0) {
          const known = [...new Set(all.map((v) => v.rule))].join(', ') || 'none';
          throw new ToolError(`Rule "${rule}" is not broken in this timetable. Broken rules: ${known}`);
        }
        const { kept } = await run(timetableId);
        const lines = [`Timetable ${kept.status.id}: score ${kept.status.score}`];
        for (const v of list) {
          lines.push('', `${v.hard ? 'HARD' : 'soft'} ${v.rule} ${v.constraint}: ${v.matches} matches, ${v.score}`);
          for (const e of v.examples.slice(0, examples ?? 5)) lines.push(`  - ${e}`);
          for (const c of v.causes ?? []) lines.push(`  cause: ${c}`);
        }
        if (list.length === 0) lines.push('No rule is broken.');
        return lines.join('\n');
      },
    },
    show_sheet: {
      description:
        'Shows the timetable of one group (specialty, course, group) or one teacher (name or id) of the last planned timetable as text, day by day, from the same sheets the application shows and exports.',
      inputSchema: {
        type: 'object',
        properties: {
          timetableId: { type: 'string', description: 'Default: the last plan_sample run' },
          teacher: { type: 'string', description: 'Teacher name (or part of it) or id' },
          specialty: { type: 'string', description: 'Specialty such as "Софтуерни и интернет технологии"' },
          course: { type: 'integer', minimum: 1, maximum: 6 },
          group: { type: 'string', description: 'Group number within the specialty and course, such as "1"' },
        },
        additionalProperties: false,
      },
      async call({ timetableId, teacher, specialty, course, group } = {}) {
        const { id } = await run(timetableId);
        const options = await rest.get(`/api/timetables/${id}/filters`);
        const query = new URLSearchParams();
        let title;
        if (teacher !== undefined) {
          if (specialty !== undefined || group !== undefined || course !== undefined) {
            throw new ToolError('Give either teacher or specialty, course and group, not both.');
          }
          const matches = options.teachers.filter((t) => t.id === teacher || t.name.toLocaleLowerCase('bg').includes(String(teacher).trim().toLocaleLowerCase('bg')));
          if (matches.length !== 1) {
            const names = (matches.length ? matches : options.teachers).map((t) => t.name).join('; ');
            throw new ToolError(matches.length ? `Teacher "${teacher}" matches ${matches.length} teachers: ${names}` : `Unknown teacher "${teacher}". Known teachers: ${names}`);
          }
          query.set('teacher', matches[0].id);
          title = `Teacher ${matches[0].name}`;
        } else {
          if (specialty === undefined || course === undefined || group === undefined) {
            throw new ToolError('Give teacher, or specialty, course and group (such as "Софтуерни и интернет технологии", 2, "1").');
          }
          const name = options.specialties.find((s) => sameText(s, specialty));
          if (!name) throw new ToolError(`Unknown specialty "${specialty}". Known specialties: ${options.specialties.join('; ')}`);
          if (!Number.isInteger(course)) throw new ToolError(`course must be a whole number, not ${JSON.stringify(course)}`);
          query.set('specialty', name);
          query.set('course', String(course));
          query.set('group', String(group));
          title = `${name} ${course}к. гр. ${group}`;
        }
        const sheets = await rest.get(`/api/timetables/${id}/sheets?${query}`);
        if (sheets.length === 0) {
          throw new ToolError(
            teacher !== undefined ? `${title} has no classes in timetable ${id}.` : `Unknown group: ${title} has no sheet in timetable ${id}. Known groups: ${options.groups.join(', ')}; courses: ${options.courses.join(', ')}`,
          );
        }
        return renderSheets(sheets, await grid(rest), title);
      },
    },
  };
  return { tools, state };
}

/** The sheets as text: a header per sheet and its classes day by day, in the order of the grid. */
export function renderSheets(sheets, labels, title) {
  const lines = [title];
  for (const sheet of sheets) {
    if (sheet.entries.length === 0) continue;
    lines.push('', `== ${sheet.specialty} ${sheet.courseRoman ?? sheet.course} курс, група ${sheet.group}${sheet.stream ? `, поток ${sheet.stream}` : ''}, ${sheet.language} (${sheet.semester} ${sheet.academicYear})`);
    for (const day of sheet.days) {
      const indexes = [...new Set(day.rows.flatMap((r) => r.cells.flatMap((c) => c.entries)))];
      const entries = indexes.map((i) => sheet.entries[i]).sort((a, b) => a.startHour - b.startHour || a.subgroup.localeCompare(b.subgroup));
      lines.push(`${day.label ?? labels.day[day.day] ?? day.day}${day.holiday ? ' (почивен ден)' : ''}`);
      if (entries.length === 0) lines.push('  —');
      for (const e of entries) {
        const from = labels.hour[e.startHour]?.start ?? `час ${e.startHour}`;
        const to = labels.hour[e.startHour + e.hours - 1]?.end ?? `час ${e.startHour + e.hours - 1}`;
        const who = e.subgroup === '*' ? 'всички' : e.subgroup;
        const weeks = [e.weeks, e.parity && e.parity !== 'EVERY' ? e.parity.toLowerCase() : ''].filter(Boolean).join(', ');
        lines.push(`  ${from}-${to} [${who}] ${e.typeLabel} ${e.subject} – ${e.teacher}, ${e.room}${weeks ? ` (${weeks})` : ''}`);
      }
    }
    for (const n of sheet.notes ?? []) lines.push(`Бележка: ${n}`);
    if (sheet.electives?.length) lines.push(`Курсови проекти: ${sheet.electives.join('; ')}`);
  }
  return lines.join('\n');
}

/** Answers one JSON-RPC message; returns the response or null for a notification. */
export async function handle(message, tools) {
  const { id, method, params } = message ?? {};
  const reply = (result) => (id === undefined ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, text) => (id === undefined ? null : { jsonrpc: '2.0', id, error: { code, message: text } });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params?.protocolVersion ?? PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: 'timetable', version: '1.0.0' },
        instructions: 'Plan the sample with plan_sample, then read explain_result and show_sheet. Needs the server of node tools/workspace/setup.mjs.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
    case 'tools/call': {
      const tool = tools[params?.name];
      if (!tool) return reply({ isError: true, content: [{ type: 'text', text: `Unknown tool "${params?.name}". Tools: ${Object.keys(tools).join(', ')}` }] });
      const args = params?.arguments ?? {};
      const known = Object.keys(tool.inputSchema.properties);
      const extra = Object.keys(args).filter((k) => !known.includes(k));
      if (extra.length) return reply({ isError: true, content: [{ type: 'text', text: `Unknown argument ${extra.join(', ')}. ${params.name} takes: ${known.join(', ') || 'nothing'}` }] });
      try {
        return reply({ content: [{ type: 'text', text: await tool.call(args) }] });
      } catch (error) {
        const text = error instanceof ToolError ? error.message : `Unexpected error: ${error?.stack ?? error}`;
        return reply({ isError: true, content: [{ type: 'text', text }] });
      }
    }
    default:
      if (typeof method === 'string' && method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${method}`);
  }
}

async function main() {
  const { tools } = createTools();
  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      continue;
    }
    // One call after the other, so a long plan does not mix with other answers.
    const response = await handle(message, tools);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
