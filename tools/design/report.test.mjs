import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MARKER, annotations, blocking, byRule, comment, gateProblems } from './report.mjs';
import { EXCUSED, VERDICTS, excuseProblems } from './rules.mjs';

const finding = (antipattern, name, snippet, selector = 'p') => ({ antipattern, name, snippet, selector, severity: 'warning' });
const VERDICTS_OF_TEST = {
  'low-contrast': { verdict: 'block', reason: 'WCAG' },
  'line-length': { verdict: 'useful', reason: 'D4.2' },
  straggler: { verdict: 'off', reason: 'taste' },
};
const RESULTS = [
  { page: 'Настройки', role: 'planner', viewport: 'desktop', findings: [finding('low-contrast', 'Low contrast text', '1.6:1 — text #cccccc on #ffffff')] },
  {
    page: 'Разписи',
    role: 'visitor',
    viewport: 'phone',
    findings: [finding('low-contrast', 'Low contrast text', '2:1'), finding('straggler', 'Straggler', '"дума" alone'), finding('odd-rule', 'Odd | rule', 'x')],
  },
];

const HINTS = [
  { page: 'Импорт', role: 'planner', viewport: 'phone', findings: [finding('line-length', 'Long line', 'x'), finding('straggler', 'Straggler', 'x'), finding('odd-rule', 'Odd', 'x')] },
];

test('findings are grouped per rule with count, places and verdict', () => {
  const rules = byRule(RESULTS, VERDICTS_OF_TEST);
  const contrast = rules.find((r) => r.id === 'low-contrast');
  assert.equal(contrast.count, 2);
  assert.deepEqual([...contrast.where], ['Настройки (planner, desktop)', 'Разписи (visitor, phone)']);
  assert.equal(contrast.verdict, 'block');
  assert.equal(rules.find((r) => r.id === 'odd-rule').verdict, 'new', 'an unjudged rule is new');
});

test('the comment starts with the marker, lists switched-on rules and only counts switched-off ones', () => {
  const md = comment({ results: RESULTS, verdicts: VERDICTS_OF_TEST });
  assert.ok(md.startsWith(MARKER), 'the workflow finds its one comment by the marker');
  assert.match(md, /2 page views scanned/);
  assert.match(md, /\| `low-contrast` Low contrast text \| block \| 2 \| Настройки \(planner, desktop\), Разписи \(visitor, phone\) \| 1\.6:1 — text #cccccc on #ffffff \(p\) \|/);
  assert.match(md, /\| `odd-rule` Odd \\\| rule \| new \|/, 'a pipe in a name does not break the table');
  assert.doesNotMatch(md, /\| `straggler`/);
  assert.match(md, /Switched off \(docs\/quality\/Q009-design-detector\.md\): `straggler` 1\./);
  assert.match(md, /\*\*The pull request cannot merge:\*\* `low-contrast` 2× on Настройки \(planner, desktop\), Разписи \(visitor, phone\)\./);
  assert.ok(md.indexOf('cannot merge') < md.indexOf('| Rule |'), 'the blocking rules come first');
  assert.ok(md.indexOf('| `low-contrast`') < md.indexOf('| `odd-rule`'), 'also in the table');
  assert.doesNotMatch(md, /nothing (here )?blocks the pull request/i);
});

test('a backslash before a pipe in a finding cannot end the table cell', () => {
  const md = comment({
    results: [{ page: 'Импорт', role: 'planner', viewport: 'phone', findings: [{ antipattern: 'odd-rule', name: 'a\\| b' }] }],
    verdicts: {},
  });
  assert.ok(md.includes('a\\\\\\| b'), 'the backslash and the pipe are both escaped');
});

test('a clean scan says so', () => {
  const md = comment({ results: [{ page: 'Импорт', role: 'planner', viewport: 'phone', findings: [] }], verdicts: {} });
  assert.match(md, /No rule that is switched on found anything\./);
  assert.match(md, /Nothing blocks the pull request\./);
});

test('findings of useful, switched-off and new rules leave the comment saying that nothing blocks', () => {
  const md = comment({ results: HINTS, verdicts: VERDICTS_OF_TEST });
  assert.ok(md.startsWith(MARKER));
  assert.match(md, /Nothing blocks the pull request\./);
  assert.doesNotMatch(md, /cannot merge/);
});

test('without a page view the comment does not say that nothing blocks', () => {
  const md = comment({ results: [], verdicts: {} });
  assert.match(md, /cannot merge without a scan/);
  assert.doesNotMatch(md, /Nothing blocks/);
});

test('only findings of rules with the verdict block are blocking', () => {
  assert.deepEqual(blocking(RESULTS, VERDICTS_OF_TEST).map((f) => [f.antipattern, f.snippet]), [
    ['low-contrast', '1.6:1 — text #cccccc on #ffffff'],
    ['low-contrast', '2:1'],
  ]);
  assert.deepEqual(blocking(HINTS, VERDICTS_OF_TEST), [], 'useful, off and new rules never block');
  const each = [...Object.keys(VERDICTS), 'odd-rule'].map((id) => finding(id, id, 'x'));
  assert.deepEqual(blocking([{ page: 'Импорт', role: 'planner', viewport: 'phone', findings: each }]).map((f) => f.antipattern).sort(), ['line-length', 'low-contrast', 'nested-cards', 'tiny-text']);
});

const NESTED = [
  { page: 'Импорт', role: 'planner', viewport: 'desktop', findings: [finding('nested-cards', 'Nested cards', 'Card inside card', 'section > div')] },
];
const EXCUSE = { rule: 'nested-cards', page: 'Импорт', selector: 'section > div', reason: 'D4.1 exception: the inner card is a preview' };

test('a nested card blocks, unless an excuse names the same rule, page and selector', () => {
  assert.deepEqual(blocking(NESTED), NESTED[0].findings, 'the real verdicts and excuses');
  assert.deepEqual(blocking(NESTED, VERDICTS, [EXCUSE]), []);
  for (const other of [{ rule: 'line-length' }, { page: 'Изпити' }, { selector: 'section' }]) {
    const excused = [{ ...EXCUSE, ...other }];
    assert.deepEqual(blocking(NESTED, VERDICTS, excused), NESTED[0].findings, JSON.stringify(other));
    assert.equal(gateProblems({ results: NESTED, excused }).length, 1, JSON.stringify(other));
  }
});

test('an excused finding passes the gate, gives no annotation and is listed in the comment as excused', () => {
  const scan = { results: NESTED, excused: [EXCUSE] };
  assert.deepEqual(gateProblems(scan), []);
  assert.deepEqual(annotations(scan), []);
  const md = comment(scan);
  assert.match(md, /Nothing blocks the pull request\./);
  assert.match(md, /\nExcused [^\n]*:\n\n- `nested-cards` 1× on Импорт \(section > div\): D4\.1 exception: the inner card is a preview\n/);
  assert.doesNotMatch(comment({ results: HINTS, excused: [EXCUSE] }), /Excused/, 'an excuse that matches nothing is not listed');
});

test('every excuse has a rule, a page, a selector and a reason that names a rule of docs/design.md', () => {
  assert.deepEqual(excuseProblems(EXCUSED), []);
  assert.deepEqual(excuseProblems([EXCUSE]), []);
  const { reason, ...without } = EXCUSE;
  assert.ok(reason);
  assert.deepEqual(excuseProblems([without]), ['excuse 1 has no reason']);
  assert.deepEqual(excuseProblems([EXCUSE, { ...EXCUSE, reason: ' ' }]), ['excuse 2 has no reason']);
  assert.deepEqual(excuseProblems([{ ...EXCUSE, reason: 'it looks better' }]), ['excuse 1: the reason names no rule of docs/design.md']);
  assert.deepEqual(excuseProblems([{ ...EXCUSE, rule: 'nested-card' }]), ['excuse 1: nested-card is no rule of VERDICTS']);
});

test('a crash of the detector is visible in the comment and as a warning, never as an error', () => {
  const crash = 'impeccable detect ended with 1: no page\nmatches';
  const md = comment({ results: [], crash, verdicts: {} });
  assert.match(md, /> \[!WARNING\]\n> The detector could not scan the pages: impeccable detect ended with 1: no page matches/);
  assert.match(md, /cannot merge until the scan runs/);
  const lines = annotations({ results: [], crash, verdicts: {} });
  assert.deepEqual(lines, ['::warning title=Design scan could not run::impeccable detect ended with 1: no page%0Amatches']);
  assert.ok(lines.every((l) => !l.startsWith('::error')));
});

test('annotations: an error per blocking rule, a warning per other switched-on rule, with escaped title and data', () => {
  const lines = annotations({ results: RESULTS, verdicts: VERDICTS_OF_TEST });
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('::error title=Design%3A low-contrast (block)::Low contrast text: 2× on Настройки (planner, desktop); Разписи'), lines[0]);
  assert.ok(lines[1].startsWith('::warning title=Design%3A odd-rule (new)::'), lines[1]);
  assert.deepEqual(annotations({ results: HINTS, verdicts: VERDICTS_OF_TEST }).map((l) => l.split(' ')[0]), ['::warning', '::warning']);
});

test('every verdict has a reason and appears in the table of Q009', () => {
  const q009 = readFileSync(new URL('../../docs/quality/Q009-design-detector.md', import.meta.url), 'utf8');
  for (const [id, { verdict, reason }] of Object.entries(VERDICTS)) {
    assert.ok(['block', 'useful', 'off'].includes(verdict), id);
    assert.ok(reason.length > 20, `${id} has a reason`);
    assert.match(q009, new RegExp(`\\| \`${id}\` \\|[^\\n]*\\| ${verdict} \\|`), `${id} is in the table of Q009 as ${verdict}`);
  }
});

/** Runs `report.mjs --gate` in a new folder; `text` is its design-scan/findings.json, none when undefined. */
function gate(t, text) {
  const cwd = mkdtempSync(join(tmpdir(), 'design-gate-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  if (text !== undefined) {
    mkdirSync(join(cwd, 'design-scan'));
    writeFileSync(join(cwd, 'design-scan/findings.json'), text);
  }
  return spawnSync(process.execPath, [fileURLToPath(new URL('./report.mjs', import.meta.url)), '--gate'], { cwd, encoding: 'utf8' });
}

test('--gate ends with 1 for a blocking finding, a crash, no page view and a missing or broken file', (t) => {
  for (const [text, why] of [
    [JSON.stringify({ crash: null, results: RESULTS }), /low-contrast blocks: 2× on Настройки/],
    [JSON.stringify({ crash: 'no page', results: [] }), /the scan could not run: no page/],
    [JSON.stringify({ crash: 'no page', results: HINTS }), /the scan could not run: no page/],
    [JSON.stringify({ crash: null, results: [] }), /no page view/],
    ['{', /cannot be read/],
    [undefined, /cannot be read/],
  ]) {
    const { status, stderr } = gate(t, text);
    assert.equal(status, 1, text);
    assert.match(stderr, why);
  }
});

test('--gate ends with 0 when all findings are of switched-off or new rules', (t) => {
  const findings = ['odd-rule', 'straggler', 'flat-type-hierarchy'].map((id) => finding(id, id, 'x'));
  const { status, stderr } = gate(t, JSON.stringify({ crash: null, results: [{ page: 'Импорт', role: 'planner', viewport: 'phone', findings }] }));
  assert.equal(status, 0, stderr);
  assert.equal(stderr, '');
});

const CI = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const JOB = CI.match(/\n {2}design:\n([\s\S]*?)(?=\n {2}[\w-]+:\n)/)[1];
const STEPS = JOB.split(/\n(?= {6}- )/).slice(1);

test('the job design runs only when the client changes, and its gate fails the pull request', () => {
  assert.match(JOB, /^ {4}needs: changes\n {4}if: needs\.changes\.outputs\.design == 'true'$/m);
  assert.match(CI, /\n {2}ci-ok:\n {4}if: always\(\)\n {4}needs: \[[^\]]*\bdesign\b/, 'ci-ok waits for it');
  assert.doesNotMatch(JOB, /continue-on-error/, 'no step may fail unnoticed');
  assert.match(JOB, /npm run design:scan/);
  const last = STEPS.at(-1);
  assert.match(last, /- name: Gate/, 'the gate is the last step');
  assert.match(last, /^ {8}if: always\(\)$/m);
  assert.match(last, /node tools\/design\/report\.mjs --gate/);
  assert.match(last, /PLANTED: \$\{\{ steps\.planted\.outcome \}\}/);
});

test('the gate step of ci.yml fails for a failed planted-fault test and for a red scan, and passes otherwise', (t) => {
  const harmless = [{ ...HINTS[0], findings: [finding('straggler', 'Straggler', 'x'), finding('odd-rule', 'Odd', 'x')] }];
  const script = STEPS.at(-1).split(/\n {8}run: \|\n/)[1].replace(/^ {10}/gm, '');
  const run = (planted, results) => {
    const cwd = mkdtempSync(join(tmpdir(), 'design-step-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    mkdirSync(join(cwd, 'design-scan'));
    mkdirSync(join(cwd, 'tools/design'), { recursive: true });
    for (const f of ['report.mjs', 'rules.mjs']) writeFileSync(join(cwd, 'tools/design', f), readFileSync(new URL(f, import.meta.url)));
    writeFileSync(join(cwd, 'design-scan/findings.json'), JSON.stringify({ crash: null, results }));
    return spawnSync('bash', ['-e', '-c', script], { cwd, env: { ...process.env, PLANTED: planted }, encoding: 'utf8' }).status;
  };
  assert.equal(run('success', harmless), 0);
  assert.equal(run('success', RESULTS), 1);
  assert.equal(run('success', NESTED), 1);
  for (const planted of ['failure', 'skipped', '']) assert.equal(run(planted, harmless), 1, planted);
});

test('the comment, the summary, the artifact and the end of the stack come also after a failed step', () => {
  for (const mark of ['<!-- design-scan -->', 'GITHUB_STEP_SUMMARY', 'actions/upload-artifact@', 'stack.mjs --down']) {
    const found = STEPS.filter((s) => s.includes(mark));
    assert.equal(found.length, 1, mark);
    assert.match(found[0], /^ {8}if: always\(\)( &&|$)/m, mark);
  }
});

test('a fresh checkout holds no scan output, so the fallback report for a scan that never started can run', () => {
  assert.match(JOB, /hashFiles\('design-scan\/report\.md'\) == ''/, 'the fallback runs only without a report');
  const tracked = execFileSync('git', ['ls-files', 'design-scan'], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' });
  assert.equal(tracked.trim(), '', 'design-scan/ is output of a run and must not be committed');
  const ignored = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8');
  assert.match(ignored, /^design-scan\/$/m);
});
