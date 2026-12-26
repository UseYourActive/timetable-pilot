#!/usr/bin/env node
// Checks the timetable tool with the sample on the running server (node tools/workspace/setup.mjs):
// starts the MCP server over stdio as an agent would, calls each tool, including an unknown group and
// teacher, and compares the explanation with GET /api/timetables/{id}/violations. Prints one line per
// check and ends with exit code 1 when one fails.
//
//   node tools/timetable/sample-check.mjs [seconds]     TIMETABLE_URL as for the server
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { readToken } from './server.mjs';

const base = process.env.TIMETABLE_URL ?? 'http://localhost:8095';
const seconds = Number(process.argv[2] ?? 10);
const child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] });
const pending = new Map();
createInterface({ input: child.stdout }).on('line', (line) => {
  const message = JSON.parse(line);
  pending.get(message.id)?.(message);
});
let next = 0;
const rpc = (method, params) =>
  new Promise((resolve) => {
    const id = ++next;
    pending.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;

const bearer = () => {
  const token = readToken();
  return token ? { authorization: `Bearer ${token}` } : {};
};

let failed = 0;
const check = (ok, what, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `: ${detail}` : ''}`);
};

await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'sample-check', version: '1' } });
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
const tools = (await rpc('tools/list')).result.tools.map((t) => t.name);
check(tools.join() === 'plan_sample,explain_result,show_sheet', 'tools/list', tools.join(', '));

const plan = await call('plan_sample', { seconds });
const id = plan.content[0].text.match(/Timetable ([0-9a-f-]{36})/)?.[1];
check(!plan.isError && id, `plan_sample ${seconds} s`, plan.content[0].text.split('\n')[1]);

const explained = (await call('explain_result', { examples: 0 })).content[0].text;
const told = [...explained.matchAll(/^(?:HARD|soft) (\S+) (.+): (\d+) matches, (\S+)$/gm)].map((m) => `${m[1]}|${m[2]}|${m[3]}|${m[4]}`);
const rest = (await (await fetch(`${base}/api/timetables/${id}/violations`, { headers: bearer() })).json()).map((v) => `${v.rule}|${v.constraint}|${v.matches}|${v.score}`);
check(told.length > 0 && JSON.stringify(told) === JSON.stringify(rest), 'explain_result equals the REST API', `${told.length} rules, ${rest.length} from REST`);

const group = await call('show_sheet', { specialty: 'Софтуерни и интернет технологии', course: 2, group: '1' });
check(!group.isError && /понеделник\n/.test(group.content[0].text) && /л\. /.test(group.content[0].text), 'show_sheet group СИТ 2 1', `${group.content[0].text.split('\n').length} lines`);
const teacher = await call('show_sheet', { teacher: 'Копчев' });
check(!teacher.isError && teacher.content[0].text.startsWith('Teacher Герман Петев Копчев'), 'show_sheet teacher Копчев', `${teacher.content[0].text.split('\n').length} lines`);

const wrong = [
  ['unknown teacher', 'show_sheet', { teacher: 'Нямане' }, /^Unknown teacher "Нямане". Known teachers:/],
  ['unknown group', 'show_sheet', { specialty: 'Софтуерни и интернет технологии', course: 2, group: '9' }, /^Unknown group: .* Known groups:/],
  ['unknown specialty', 'show_sheet', { specialty: 'Медицина', course: 1, group: '1' }, /^Unknown specialty "Медицина"/],
  ['seconds 0', 'plan_sample', { seconds: 0 }, /^seconds must be a whole number from 1 to 3600/],
  ['unknown timetable', 'explain_result', { timetableId: '00000000-0000-0000-0000-000000000000' }, /HTTP 404/],
];
for (const [what, name, args, pattern] of wrong) {
  const r = await call(name, args);
  check(r.isError === true && pattern.test(r.content[0].text), what, r.content[0].text.slice(0, 120));
}
child.stdin.end();
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
