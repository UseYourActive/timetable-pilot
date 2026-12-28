import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandShape, formatTimeline, phaseOf, safePath, timelineNumbers, timelineOf, writeTimeline } from './timeline.mjs';

const CWD = '/home/runner/work/repo/repo';
let id = 0;
/** A recorded step: the tool call and its result, with time stamps when `at` (seconds after 10:05) is given. */
function step(name, input, { failed = false, at, took = 30 } = {}) {
  const key = `toolu_${++id}`;
  const stamp = (s) => (at === undefined ? {} : { timestamp: new Date(Date.parse('2026-12-20T10:05:00Z') + s * 1000).toISOString() });
  return [
    { type: 'assistant', ...stamp(at), message: { content: [{ type: 'text', text: 'I will look at the private notes' }, { type: 'tool_use', id: key, name, input }] } },
    { type: 'user', ...stamp(at === undefined ? undefined : at + took), message: { content: [{ type: 'tool_result', tool_use_id: key, is_error: failed, content: 'output: hunter2 secret result' }] } },
  ];
}
const init = { type: 'system', subtype: 'init', model: 'claude-opus-5-5', cwd: CWD, tools: ['Bash', 'Read'] };
const result = (extra = {}) => ({ type: 'result', subtype: 'success', is_error: false, duration_ms: 600_000, num_turns: 9, result: 'All done, see the summary', ...extra });

const complete = (timed = true) => {
  const t = (s) => (timed ? { at: s } : {});
  return JSON.stringify([
    init,
    ...step('Read', { file_path: `${CWD}/tools/orchestrator/finish.mjs` }, t(0)),
    ...step('Read', { file_path: `${CWD}/tools/orchestrator/finish.mjs` }, t(30)),
    ...step('Grep', { pattern: 'STEP_SUMMARY', path: CWD }, t(60)),
    ...step('Edit', { file_path: `${CWD}/tools/orchestrator/timeline.mjs`, old_string: 'a', new_string: 'b' }, t(120)),
    ...step('Bash', { command: `cd ${CWD} && node tools/workspace/check.mjs` }, { ...t(180), failed: true, took: 60 }),
    ...step('Edit', { file_path: `${CWD}/tools/orchestrator/timeline.mjs`, old_string: 'b', new_string: 'c' }, t(240)),
    ...step('Bash', { command: `cd ${CWD} && node tools/workspace/check.mjs` }, { ...t(300), took: 60 }),
    ...step('Bash', { command: 'git commit -qam "feat: timeline"' }, t(360)),
    ...step('StructuredOutput', { done: true, summary: 'secret summary' }, t(420)),
    result(),
  ]);
};
const times = { startedAt: '2026-12-20T10:00:00Z', modelStartedAt: '2026-12-20T10:05:00Z', finishedAt: '2026-12-20T10:20:00Z' };

test('a complete log gives the phases with their times, failed commands and files', () => {
  const t = timelineOf({ logs: [complete()], ...times, result: 'done' });
  assert.equal(t.estimated, false);
  assert.equal(t.steps, 9);
  assert.equal(t.phases.preparation, 5 * 60_000);
  assert.equal(t.phases.reading, 90_000); // 0-30, 30-60, 60-90
  assert.equal(t.phases.checking, (240 - 150) * 1000 + (360 - 270) * 1000);
  assert.ok(t.phases.changing > 0);
  // handing in: the final answer and the time after the model until the end
  assert.equal(t.phases.handingIn, (450 - 390) * 1000 + (15 * 60 - 450) * 1000);
  assert.deepEqual(t.failedCommands, [{ name: 'node tools/workspace/check.mjs', times: 1 }]);
  assert.equal(t.failedSteps, 1);
  assert.equal(t.repeatedCommands, 1);
  assert.deepEqual(t.readFiles[0], { name: 'tools/orchestrator/finish.mjs', times: 2 });
  assert.deepEqual(t.changedFiles, [{ name: 'tools/orchestrator/timeline.mjs', times: 2 }]);
  assert.deepEqual(t.segments.map((s) => s.phase), ['preparation', 'reading', 'changing', 'checking', 'changing', 'checking', 'changing', 'handingIn', 'handingIn']);
  assert.equal(t.segments[1].fromMs, 5 * 60_000);
  assert.deepEqual(t.stop, { result: 'done', ended: 'success', error: false });
  const text = formatTimeline(t);
  assert.match(text, /\| preparation \| 5\.0 min \|/);
  assert.match(text, /Commands that failed[\s\S]*`node tools\/workspace\/check\.mjs` \(1×\)/);
  assert.match(text, /Files read most often[\s\S]*`tools\/orchestrator\/finish\.mjs` \(2×\)/);
  assert.match(text, /Stopped with result `done`, model step: success/);
});

test('a log without time stamps shares the model time evenly and says so', () => {
  const t = timelineOf({ logs: [complete(false)], ...times, result: 'done' });
  assert.equal(t.estimated, true);
  const share = 600_000 / 9;
  assert.equal(t.phases.reading, Math.round(3 * share));
  assert.equal(t.phases.checking, Math.round(2 * share));
  assert.equal(t.phases.handingIn, Math.round(share + 5 * 60_000));
  assert.match(formatTimeline(t), /no time stamps/);
});

test('a stopped run shows where it stopped and why', () => {
  const stopped = JSON.stringify([
    init,
    ...step('Read', { file_path: `${CWD}/a.md` }),
    ...step('Bash', { command: 'mvn -q test -pl timetable-app' }, { failed: true }),
    { type: 'result', subtype: 'error_max_turns', is_error: true, duration_ms: 120_000, result: "You've hit your limit" },
  ]);
  const t = timelineOf({ logs: [stopped, ''], ...times, result: 'out-of-tokens' });
  assert.deepEqual(t.stop, { result: 'out-of-tokens', ended: 'error_max_turns', error: true });
  assert.deepEqual(t.failedCommands, [{ name: 'mvn …', times: 1 }]);
  assert.match(formatTimeline(t), /Stopped with result `out-of-tokens`, model step: error_max_turns \(error\)/);
  // A log cut off in the middle (the job was cancelled) still gives its steps.
  const lines = `${JSON.parse(complete()).slice(0, 7).map((e) => JSON.stringify(e)).join('\n')}\n{"type":"assist`;
  const partial = timelineOf({ logs: [lines], ...times, result: 'crashed' });
  assert.equal(partial.stop.ended, 'no result message');
  assert.ok(partial.steps >= 3);
});

test('a missing or broken log never throws and keeps the times that are known', () => {
  for (const logs of [[], [''], [null, undefined], ['{not json'], ['[]'], ['[{"type":"result"}]'], [42], ['[null, 1, "x", {"type":"assistant","message":{"content":"x"}}]'], ['[{"type":"assistant","message":{"content":[{"type":"tool_use","name":5,"input":null}]}}]']]) {
    const t = timelineOf({ logs, ...times });
    assert.equal(t.phases.preparation, 5 * 60_000, JSON.stringify(logs));
    assert.equal(typeof formatTimeline(t), 'string');
  }
  assert.equal(timelineOf().phases.preparation, null);
  assert.equal(timelineOf({ logs: ['x'] }).stop.ended, 'no log');
  assert.equal(typeof formatTimeline(timelineOf({ logs: ['x'], startedAt: 'never' })), 'string');
});

test('an invented log with a token, a key and a password shows none of them', () => {
  const token = 'ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
  const key = 'sk-ant-api03-Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Ji1Hg0Fe';
  const password = 'Tr0ub4dor&3horse';
  const secrets = JSON.stringify([
    init,
    ...step('Bash', { command: `curl -H "Authorization: Bearer ${token}" https://api.github.com/user` }, { failed: true }),
    ...step('Bash', { command: `ANTHROPIC_API_KEY=${key} node run.mjs` }, { failed: true }),
    ...step('Bash', { command: `psql postgres://admin:${password}@localhost/db -c "select 1"` }, { failed: true }),
    ...step('Bash', { command: `mysql --password ${password}` }, { failed: true }),
    ...step('Bash', { command: `export TOKEN=${token}` }, { failed: true }),
    ...step('Bash', { command: `git push https://x-access-token:${token}@github.com/o/r.git` }, { failed: true }),
    ...step('Bash', { command: `echo ${key}` }, { failed: true }),
    ...step('Read', { file_path: `/tmp/${token}.txt` }),
    ...step('Write', { file_path: `${CWD}/.env`, content: `PASSWORD=${password}\nKEY=${key}` }),
    { type: 'user', message: { content: [{ type: 'text', text: `the password is ${password}` }] } },
    result({ result: `token ${token}` }),
  ]);
  const t = timelineOf({ logs: [secrets], ...times, result: 'unfinished' });
  const shown = `${formatTimeline(t)}\n${JSON.stringify(t)}\n${JSON.stringify(timelineNumbers(t))}`;
  for (const secret of [token, key, password, 'Tr0ub4dor', 'ghp_', 'sk-ant', 'hunter2', 'private notes', 'secret result']) {
    assert.ok(!shown.includes(secret), `${secret} leaked:\n${shown}`);
  }
  assert.equal(t.failedSteps, 7);
  assert.ok(t.failedCommands.some((c) => c.name === 'curl …'));
});

test('a password passed as a plain argument of a failed command is not shown', () => {
  const plain = [
    'curl -u admin:S3cretPw http://localhost:8080/api',
    'sshpass -p hunter2 ssh host',
    'mysql -uroot -pS3cret db',
    'echo hunter2 | docker login -u me --password-stdin',
    'docker login -u me -p hunter2',
    'git push origin hunter2',
    'gh auth login --with-token hunter2',
    'psql -U admin -W S3cretPw',
    'node run.mjs hunter2',
    'hunter2',
  ];
  const log = JSON.stringify([init, ...plain.flatMap((command) => step('Bash', { command }, { failed: true })), result()]);
  const t = timelineOf({ logs: [log], ...times, result: 'unfinished' });
  const shown = `${formatTimeline(t)}\n${JSON.stringify(t)}`;
  for (const secret of ['S3cretPw', 'hunter2', 'S3cret', 'admin', 'root']) {
    assert.ok(!shown.includes(secret), `${secret} leaked:\n${shown}`);
  }
  assert.deepEqual(plain.map(commandShape), [
    'curl …', 'sshpass …', 'mysql …', 'echo …', 'docker login …', 'git push origin …', 'gh auth login …', 'psql …',
    'node run.mjs …', '…',
  ]);
});

test('the summary names no tool or model', () => {
  const log = JSON.parse(complete());
  log.push(...step('mcp__claude_tools__run', {}), ...step('Read', { file_path: `${CWD}/.claude/settings.json` }));
  const text = formatTimeline(timelineOf({ logs: [JSON.stringify(log)], ...times, result: 'done' }));
  assert.doesNotMatch(text, /claude|anthropic|opus|sonnet|haiku|fable|gpt|openai|gemini|copilot|codex/i);
  assert.doesNotMatch(text, /\b(Bash|Read|Grep|Edit|Write|StructuredOutput|mcp__)\b/);
});

test('steps belong to phases by their kind and command', () => {
  assert.equal(phaseOf('Read', {}), 'reading');
  assert.equal(phaseOf('Edit', {}), 'changing');
  assert.equal(phaseOf('StructuredOutput', {}), 'handingIn');
  assert.equal(phaseOf('mcp__timetable__plan_sample', {}), 'checking');
  assert.equal(phaseOf('Bash', { command: 'node --test tools/orchestrator/timeline.test.mjs' }), 'checking');
  assert.equal(phaseOf('Bash', { command: 'cd /x && ./mvnw -q verify' }), 'checking');
  assert.equal(phaseOf('Bash', { command: 'git commit -m x' }), 'changing');
  assert.equal(phaseOf('Bash', { command: 'git log --oneline' }), 'reading');
  assert.equal(commandShape('cd /x && git log --oneline -5 | head'), 'git log …');
  assert.equal(commandShape('node tools/workspace/check.mjs'), 'node tools/workspace/check.mjs');
  assert.equal(commandShape('npm run test -- --watch'), 'npm run test …');
  assert.equal(commandShape('ls'), 'ls');
  assert.equal(commandShape(42), null);
  assert.equal(safePath(`${CWD}/docs/V12__add_exam_schedule_table.sql`, CWD), 'docs/V12__add_exam_schedule_table.sql');
  assert.equal(safePath('a b.txt', CWD), null);
});

test('each finished or stopped run writes its timeline into the summary of the job, and nothing there fails the run', async () => {
  const { readFileSync } = await import('node:fs');
  const written = [];
  const append = (file, text) => written.push([file, text]);
  for (const [logs, outcome] of [[[complete()], 'done'], [[complete(), ''], 'unfinished'], [['{broken'], 'crashed'], [[], undefined]]) {
    assert.equal(writeTimeline({ logs, ...times, result: outcome, file: '/summary.md', append }), true);
  }
  assert.equal(written.length, 4);
  assert.ok(written.every(([file, text]) => file === '/summary.md' && text.startsWith('## Timeline of the run')));
  const printed = [];
  assert.equal(writeTimeline({ logs: [complete()], file: '/summary.md', append: () => { throw new Error('disk full'); }, print: (t) => printed.push(t) }), false);
  assert.match(printed[0], /::warning::Timeline not written: disk full/);
  // finish.mjs writes it before anything else can stop it, also without a record; the step runs after every model step.
  const finish = readFileSync(new URL('./finish.mjs', import.meta.url), 'utf8');
  assert.match(finish, /writeTimeline\(\{ logs, startedAt: env\.STARTED, modelStartedAt: env\.MODEL_STARTED, finishedAt, result: record\?\.result, file: env\.GITHUB_STEP_SUMMARY \}\)/);
  assert.ok(finish.indexOf('await saveRun();') < finish.indexOf('await saveProgress();'));
  const workflow = readFileSync(new URL('../../.github/workflows/agent.yml', import.meta.url), 'utf8');
  assert.match(workflow, /- name: Model starts\n\s+id: clock\n\s+if: always\(\) && steps\.branch\.outcome == 'success'/);
  assert.match(workflow, /- name: Finish\n\s+if: always\(\) && steps\.last\.outcome == 'success'\n\s+run: node \.control\/tools\/orchestrator\/finish\.mjs/);
  assert.match(workflow, /MODEL_STARTED: \$\{\{ steps\.clock\.outputs\.at \}\}/);
});
