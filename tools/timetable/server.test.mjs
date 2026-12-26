import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { api, createTools, handle, readToken, renderSheets } from './server.mjs';

const ID = '086a57e3-bd16-4139-922d-262e12525062';
const DS = '2d95aea5-743d-41ee-81b7-5f0c32c7e45c';
const VIOLATIONS = [
  { constraint: 'Конфликт на преподавател', rule: 'R10', hard: true, matches: 12, score: '-12hard', examples: ['a ↔ b', 'c ↔ d'], causes: ['X: 35 задочни занятия'] },
  { constraint: 'Ден само с лекции за група', rule: 'R7', hard: false, matches: 57, score: '-1140soft', examples: ['ИИ 2к. 1б ↔ вторник'], causes: null },
];
const GRID = {
  days: [{ day: 'MONDAY', label: 'понеделник' }, { day: 'TUESDAY', label: 'вторник' }],
  hours: [1, 2, 3, 4].map((i) => ({ index: i, start: `${String(6 + i).padStart(2, '0')}:15`, end: `${String(7 + i).padStart(2, '0')}:00` })),
};
const SHEET = {
  key: 'СИТ|2|BULGARIAN|1', academicYear: '2026/2027', semester: 'ЗИМЕН', course: 2, courseRoman: 'II', stream: 'VI',
  specialty: 'Софтуерни и интернет технологии', specialtyShort: 'СИТ', group: '1', language: 'BULGARIAN', subgroups: ['а', 'б'],
  entries: [
    { lessonId: 'l1', day: 'MONDAY', startHour: 3, hours: 2, subgroup: '*', type: 'LECTURE', typeLabel: 'л.', subject: 'Бази от данни', subjectShort: 'БД', teacher: 'Д. Динев', teacherId: 't1', room: '517 Е', weeks: '', parity: 'EVERY' },
    { lessonId: 'l2', day: 'MONDAY', startHour: 1, hours: 2, subgroup: 'б', type: 'LAB', typeLabel: 'л.у.', subject: 'Бази от данни', subjectShort: 'БД', teacher: 'Д. Динев', teacherId: 't1', room: '202 ТВ', weeks: 'седм. 1-7', parity: 'ODD' },
  ],
  days: [
    { day: 'MONDAY', label: 'понеделник', rows: [
      { subgroup: 'а', cells: [{ startHour: 1, colSpan: 2, rowSpan: 1, entries: [], shaded: false }, { startHour: 3, colSpan: 2, rowSpan: 2, entries: [0], shaded: false }] },
      { subgroup: 'б', cells: [{ startHour: 1, colSpan: 2, rowSpan: 1, entries: [1], shaded: false }] },
    ] },
    { day: 'TUESDAY', label: 'вторник', rows: [{ subgroup: 'а', cells: [] }] },
  ],
  electives: [], notes: ['БД – Бази от данни'],
};
const FILTERS = {
  teachers: [{ id: 't1', name: 'Диян Желев Динев' }, { id: 't2', name: 'Димитричка Желева Николаева' }],
  specialties: ['Софтуерни и интернет технологии', 'Киберсигурност'],
  courses: [1, 2, 3, 4],
  groups: ['1', '2'],
};

/**
 * A fake of the REST API of the application; records every call. With `wants`, every path except the
 * public time grid answers 401 unless the request carries `authorization: Bearer <wants>`.
 */
function fakeServer({ solveStatus = 'SOLVED', up = true, wants = null } = {}) {
  const calls = [];
  let polls = 0;
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const status = (s) => ({ id: ID, datasetId: DS, status: s, score: '-25hard/-2197soft', feasible: false, lessons: 364, unassigned: 0, error: s === 'FAILED' ? 'boom' : null });
  async function fetchImpl(url, init = {}) {
    if (!up) throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
    const { pathname, searchParams } = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: pathname, query: Object.fromEntries(searchParams), body: init.body, authorization: init.headers?.authorization });
    if (wants && pathname !== '/api/time-grid' && init.headers?.authorization !== `Bearer ${wants}`) {
      return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer' } });
    }
    if (pathname === '/api/datasets' && init.method === 'GET') return json([{ id: DS, name: 'ai-sit.json' }]);
    if (pathname === '/api/timetables' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      if (body.datasetId !== DS) return json({ title: 'Not Found', status: 404, detail: 'Няма набор' }, 404);
      return json(status('SOLVING'), 202);
    }
    if (pathname === `/api/timetables/${ID}`) return json(status(++polls > 1 ? solveStatus : 'SOLVING'));
    if (pathname.startsWith('/api/timetables/') && pathname.split('/').length === 4) {
      return json({ title: 'Not Found', status: 404, detail: `Няма разпис ${pathname.split('/')[3]}` }, 404);
    }
    if (pathname === `/api/timetables/${ID}/violations`) return json(VIOLATIONS);
    if (pathname === `/api/timetables/${ID}/filters`) return json(FILTERS);
    if (pathname === `/api/timetables/${ID}/sheets`) {
      const fits = (searchParams.get('teacher') ?? 't1') === 't1' && (searchParams.get('group') ?? '1') === '1';
      return json(fits ? [SHEET] : []);
    }
    if (pathname === '/api/time-grid') return json(GRID);
    return json({ title: 'Not Found', status: 404 }, 404);
  }
  return { fetchImpl, calls };
}

/** Tools against the fake server; the token comes from `env` and `cwd` (an empty folder by default). */
const make = (opts, { env = {}, cwd = EMPTY } = {}) => {
  const server = fakeServer(opts);
  return { server, ...createTools({ base: 'http://fake', fetchImpl: server.fetchImpl, pollMs: 1, env, cwd }) };
};
const EMPTY = mkdtempSync(join(tmpdir(), 'timetable-empty-'));
const temporary = [EMPTY];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A temporary workspace with `.run/staff-token`; never the real `.run/`. */
function workspace(content) {
  const dir = mkdtempSync(join(tmpdir(), 'timetable-token-'));
  mkdirSync(join(dir, '.run'));
  writeFileSync(join(dir, '.run', 'staff-token'), content);
  temporary.push(dir);
  return dir;
}

/** Runs all three tools once. */
async function useAll(tools) {
  await tools.plan_sample.call({ seconds: 1 });
  await tools.explain_result.call({});
  await tools.show_sheet.call({ teacher: 'Динев' });
}

test('plan_sample solves the imported sample for the given seconds and keeps the run', async () => {
  const { tools, state, server } = make();
  const text = await tools.plan_sample.call({ seconds: 7 });
  const start = server.calls.find((c) => c.method === 'POST');
  assert.deepEqual(JSON.parse(start.body), { datasetId: DS, timeLimitSeconds: 7 });
  assert.match(text, /Score -25hard\/-2197soft, NOT feasible, 364 classes, 0 unplaced/);
  assert.match(text, /HARD R10 Конфликт на преподавател: 12/);
  assert.equal(state.last, ID);
});

test('plan_sample rejects seconds outside 1..3600 before calling the server', async () => {
  const { tools, server } = make();
  for (const seconds of [0, 3601, 2.5, '10']) {
    await assert.rejects(tools.plan_sample.call({ seconds }), /seconds must be a whole number from 1 to 3600/);
  }
  assert.equal(server.calls.length, 0);
});

test('plan_sample reports a failed run with its reason', async () => {
  const { tools } = make({ solveStatus: 'FAILED' });
  await assert.rejects(tools.plan_sample.call({ seconds: 1 }), /ended as FAILED: boom/);
});

test('explain_result gives the rules and counts of the REST API without planning again', async () => {
  const { tools, server } = make();
  await tools.plan_sample.call({ seconds: 1 });
  const before = server.calls.length;
  const text = await tools.explain_result.call({});
  for (const v of VIOLATIONS) assert.ok(text.includes(`${v.rule} ${v.constraint}: ${v.matches} matches, ${v.score}`), v.rule);
  assert.match(text, /cause: X: 35 задочни занятия/);
  assert.ok(!server.calls.slice(before).some((c) => c.method === 'POST'), 'no new plan');
  assert.ok(!server.calls.slice(before).some((c) => c.path.endsWith('/violations')), 'violations kept in memory');
});

test('explain_result filters one rule and names the broken ones for an unknown rule', async () => {
  const { tools } = make();
  await tools.plan_sample.call({ seconds: 1 });
  const text = await tools.explain_result.call({ rule: 'r7', examples: 0 });
  assert.match(text, /R7/);
  assert.doesNotMatch(text, /R10/);
  await assert.rejects(tools.explain_result.call({ rule: 'R99' }), /Rule "R99" is not broken in this timetable. Broken rules: R10, R7/);
});

test('explain_result without a run or with a wrong id gives a readable message', async () => {
  const { tools } = make();
  await assert.rejects(tools.explain_result.call({}), /No timetable yet: call plan_sample first/);
  await assert.rejects(tools.explain_result.call({ timetableId: 'abc' }), /timetableId must be a UUID/);
  await assert.rejects(tools.explain_result.call({ timetableId: '00000000-0000-0000-0000-000000000000' }), /HTTP 404: Няма разпис 00000000/);
});

test('show_sheet shows a group as text in the order of the grid', async () => {
  const { tools, server } = make();
  await tools.plan_sample.call({ seconds: 1 });
  const text = await tools.show_sheet.call({ specialty: 'софтуерни и интернет технологии', course: 2, group: '1' });
  const sheetCall = server.calls.find((c) => c.path.endsWith('/sheets'));
  assert.deepEqual(sheetCall.query, { specialty: 'Софтуерни и интернет технологии', course: '2', group: '1' });
  const lines = text.split('\n');
  const lab = lines.findIndex((l) => l.includes('07:15-09:00 [б] л.у. Бази от данни – Д. Динев, 202 ТВ (седм. 1-7, odd)'));
  const lecture = lines.findIndex((l) => l.includes('09:15-11:00 [всички] л. Бази от данни – Д. Динев, 517 Е'));
  assert.ok(lab > 0 && lecture > lab, text);
  assert.match(text, /== Софтуерни и интернет технологии II курс, група 1, поток VI/);
  assert.match(text, /вторник\n {2}—/);
});

test('show_sheet shows a teacher found by part of the name or by id', async () => {
  const { tools, server } = make();
  await tools.plan_sample.call({ seconds: 1 });
  assert.match(await tools.show_sheet.call({ teacher: 'динев' }), /^Teacher Диян Желев Динев/);
  assert.match(await tools.show_sheet.call({ teacher: 't1' }), /^Teacher Диян Желев Динев/);
  assert.equal(server.calls.filter((c) => c.path.endsWith('/sheets')).at(-1).query.teacher, 't1');
});

test('show_sheet names the known teachers, specialties and groups for an unknown one', async () => {
  const { tools } = make();
  await tools.plan_sample.call({ seconds: 1 });
  await assert.rejects(tools.show_sheet.call({ teacher: 'Нямане' }), /Unknown teacher "Нямане". Known teachers: Диян Желев Динев; Димитричка/);
  await assert.rejects(tools.show_sheet.call({ teacher: 'Жел' }), /matches 2 teachers/);
  await assert.rejects(tools.show_sheet.call({ specialty: 'Медицина', course: 1, group: '1' }), /Unknown specialty "Медицина". Known specialties: Софтуерни/);
  await assert.rejects(tools.show_sheet.call({ specialty: 'Киберсигурност', course: 2, group: '9' }), /Unknown group: .* Known groups: 1, 2/);
  await assert.rejects(tools.show_sheet.call({ specialty: 'Киберсигурност' }), /Give teacher, or specialty, course and group/);
  await assert.rejects(tools.show_sheet.call({ teacher: 'Динев', group: '1' }), /not both/);
});

test('a server that does not answer gives the command that starts it', async () => {
  const { tools } = make({ up: false });
  await assert.rejects(tools.plan_sample.call({ seconds: 1 }), /does not answer \(ECONNREFUSED\). If it is still starting, wait with: node tools\/workspace\/setup.mjs --wait; otherwise start it with: node tools\/workspace\/setup.mjs/);
});

test('the MCP protocol lists the three tools and turns wrong input into a readable error result', async () => {
  const { tools } = make();
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, tools);
  assert.equal(init.result.serverInfo.name, 'timetable');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools), null);
  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tools);
  assert.deepEqual(list.result.tools.map((t) => t.name), ['plan_sample', 'explain_result', 'show_sheet']);
  const wrong = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'plan_sample', arguments: { seconds: -1 } } }, tools);
  assert.equal(wrong.result.isError, true);
  assert.match(wrong.result.content[0].text, /seconds must be a whole number/);
  const extra = await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'plan_sample', arguments: { secs: 5 } } }, tools);
  assert.match(extra.result.content[0].text, /Unknown argument secs. plan_sample takes: seconds/);
  const unknown = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'solve', arguments: {} } }, tools);
  assert.match(unknown.result.content[0].text, /Unknown tool "solve"/);
  assert.equal((await handle({ jsonrpc: '2.0', id: 6, method: 'nope' }, tools)).error.code, -32601);
});

test('renderSheets leaves out sheets without classes', () => {
  assert.equal(renderSheets([{ ...SHEET, entries: [] }], { day: {}, hour: {} }, 'T'), 'T');
});

test('agents that change rules or the solver, and the code reviewer, get the timetable tool', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/agent.yml', import.meta.url), 'utf8');
  const cases = [...workflow.matchAll(/^\s+([a-z|*-]+)\) file=(\w+) ;;/gm)].map((m) => ({ roles: m[1].split('|'), file: m[2] }));
  const fileOf = (role) => (cases.find((c) => c.roles.includes(role)) ?? cases.find((c) => c.roles.includes('*'))).file;
  for (const role of ['solver-engineer', 'debugger', 'backend-developer', 'test-writer', 'code-reviewer']) {
    const config = JSON.parse(readFileSync(new URL(`../../agents/mcp/${fileOf(role)}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(config.mcpServers.timetable, { command: 'node', args: ['.control/tools/timetable/server.mjs'] }, role);
  }
  const allowed = [...workflow.matchAll(/^\s+tools: (.+)$/gm)].map((m) => m[1].split(','));
  assert.ok(allowed.length >= 2 && allowed.every((t) => t.includes('mcp__timetable')), 'every model step allows the tool');
  const prepared = [...workflow.matchAll(/^\s+if: (.+)\n(?:.*\n){0,4}?.*setup\.mjs/gm)].map((m) => m[1]);
  assert.ok(prepared.some((c) => c.includes("inputs.role == 'code-reviewer'")), 'the reviewer gets a running server');
});

test('with TIMETABLE_TOKEN every request of the three tools carries the bearer token', async () => {
  const { tools, server } = make({ wants: 'abc' }, { env: { TIMETABLE_TOKEN: 'abc' } });
  await useAll(tools);
  for (const tool of ['/api/datasets', '/api/timetables', '/violations', '/filters', '/sheets', '/api/time-grid']) {
    assert.ok(server.calls.some((c) => c.path.endsWith(tool)), `${tool} was called`);
  }
  assert.deepEqual([...new Set(server.calls.map((c) => c.authorization))], ['Bearer abc']);
});

test('without TIMETABLE_TOKEN the token is read trimmed from .run/staff-token in the working directory', async () => {
  const cwd = workspace('  file-token\n');
  assert.equal(readToken({ env: {}, cwd }), 'file-token');
  const { tools, server } = make({ wants: 'file-token' }, { cwd });
  await useAll(tools);
  assert.deepEqual([...new Set(server.calls.map((c) => c.authorization))], ['Bearer file-token']);
});

test('TIMETABLE_TOKEN wins over the file, and an empty one counts as unset', () => {
  const cwd = workspace('file-token\n');
  assert.equal(readToken({ env: { TIMETABLE_TOKEN: 'env-token' }, cwd }), 'env-token');
  assert.equal(readToken({ env: { TIMETABLE_TOKEN: '' }, cwd }), 'file-token');
  assert.equal(readToken({ env: { TIMETABLE_TOKEN: '  ' }, cwd }), 'file-token');
  assert.equal(readToken({ env: {}, cwd: EMPTY }), null);
});

test('the token file is looked up in the working directory, not next to server.mjs', () => {
  const cwd = workspace('here\n');
  const before = process.cwd();
  try {
    process.chdir(cwd);
    assert.equal(readToken({ env: {} }), 'here');
  } finally {
    process.chdir(before);
  }
  assert.equal(readToken({ env: {}, cwd: new URL('.', import.meta.url).pathname }), null, 'no .run next to the tool');
});

test('a token file changed between two calls is used without new tools', async () => {
  const cwd = workspace('old\n');
  const { tools, server } = make({}, { cwd });
  await tools.plan_sample.call({ seconds: 1 });
  const first = server.calls.length;
  writeFileSync(join(cwd, '.run', 'staff-token'), 'new\n');
  await tools.explain_result.call({ timetableId: '00000000-0000-0000-0000-000000000000' }).catch(() => {});
  assert.ok(server.calls.slice(0, first).every((c) => c.authorization === 'Bearer old'));
  assert.ok(server.calls.slice(first).length > 0 && server.calls.slice(first).every((c) => c.authorization === 'Bearer new'));
});

test('without any token a server that wants one gives an error result with the fix, not a crash', async () => {
  const { tools, server } = make({ wants: 'abc' });
  const answer = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'plan_sample', arguments: { seconds: 1 } } }, tools);
  assert.equal(answer.result.isError, true);
  const text = answer.result.content[0].text;
  for (const part of ['HTTP 401', 'node tools/workspace/setup.mjs', 'TIMETABLE_TOKEN', 'no token found in', join(EMPTY, '.run', 'staff-token')]) assert.ok(text.includes(part), part);
  assert.equal(server.calls[0].authorization, undefined, 'the request is still sent without a token');
});

test('a wrong token gets the same hint on 401', async () => {
  const { tools } = make({ wants: 'abc' }, { env: { TIMETABLE_TOKEN: 'wrong' } });
  const answer = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'plan_sample', arguments: { seconds: 1 } } }, tools);
  assert.equal(answer.result.isError, true);
  const text = answer.result.content[0].text;
  for (const part of ['HTTP 401', 'node tools/workspace/setup.mjs', 'TIMETABLE_TOKEN', 'does not accept the token']) assert.ok(text.includes(part), part);
});

test('the public time grid still works without a token', async () => {
  const server = fakeServer({ wants: 'abc' });
  await assert.rejects(api('http://fake', server.fetchImpl, () => null).get('/api/datasets'), /HTTP 401/);
  const grid = await api('http://fake', server.fetchImpl, () => null).get('/api/time-grid');
  assert.deepEqual(grid, GRID);
});
