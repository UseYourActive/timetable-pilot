import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collect, main, parseJUnit, record, summary, withoutComments } from './test-report.mjs';

// Reports as the tools write them (Surefire 3, Vitest 5 `--reporter=junit`, node 24 `--test-reporter=junit`).
const SUREFIRE = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="bg.tuvarna.timetable.planning.control.DayLoadTest" time="0.31" tests="3" errors="0" skipped="1" failures="1">
  <properties><property name="java.version" value="21"/></properties>
  <testcase name="countsEveryClass()" classname="bg.tuvarna.timetable.planning.control.DayLoadTest" time="0.012"/>
  <testcase name="splitsAWeek()" classname="bg.tuvarna.timetable.planning.control.DayLoadTest" time="0.250">
    <failure message="expected: &lt;3&gt; but was: &lt;4&gt;" type="org.opentest4j.AssertionFailedError"><![CDATA[org.opentest4j.AssertionFailedError: expected: <3> but was: <4>
	at org.junit.jupiter.api.AssertionUtils.fail(AssertionUtils.java:151)
	at bg.tuvarna.timetable.planning.control.DayLoadTest$Nested.splitsAWeek(DayLoadTest.java:42)
]]></failure>
    <system-out><![CDATA[a log line <with> brackets]]></system-out>
  </testcase>
  <testcase name="later()" classname="bg.tuvarna.timetable.planning.control.DayLoadTest" time="0"><skipped/></testcase>
</testsuite>
`;

const VITEST = `<?xml version="1.0" encoding="UTF-8" ?>
<testsuites name="vitest tests" tests="2" failures="1" errors="0" time="0.008866811">
    <testsuite name="src/pages/Grid.test.tsx" timestamp="2026-12-27T21:57:10.105Z" tests="2" failures="1" errors="0" skipped="0" time="0.0088">
        <testcase classname="src/pages/Grid.test.tsx" name="grid &gt; shows a class" time="0.007032394">
            <failure message="expected 1 to be 2 // Object.is equality" type="AssertionError">
AssertionError: expected 1 to be 2 // Object.is equality

 ❯ src/pages/Grid.test.tsx:17:57
            </failure>
        </testcase>
        <testcase classname="src/pages/Grid.test.tsx" name="grid &gt; passes" time="0.000274874">
        </testcase>
    </testsuite>
</testsuites>
`;

const NODE = `<?xml version="1.0" encoding="utf-8"?>
<testsuites>
	<testcase name="passes" time="0.000698" classname="test" file="/work/repo/tools/ci/gate.test.mjs"/>
	<testsuite name="group" time="0.001235" disabled="0" errors="0" tests="1" failures="1" skipped="0">
		<testcase name="fails" time="0.000906" classname="group" file="/work/repo/tools/ci/gate.test.mjs" failure="one is not two&#10;&#10;1 !== 2&#10;">
			<failure type="testCodeFailure" message="one is not two&#10;&#10;1 !== 2">
Error [ERR_TEST_FAILURE]: one is not two
      at TestContext.&lt;anonymous> (file:///work/repo/tools/ci/gate.test.mjs:4:56)
			</failure>
		</testcase>
	</testsuite>
	<!-- tests 2 -->
	<!-- fail 1 -->
</testsuites>
`;

const failures = (xml, where) => parseJUnit(xml, where).tests.filter((t) => t.status === 'failed');

test('a failing Java test gives its name, message and test file with line', () => {
  const { tests, complete } = parseJUnit(SUREFIRE, { tool: 'java', root: 'timetable-app/src/test/java' });
  assert.equal(complete, true);
  assert.deepEqual(tests.map((t) => t.status), ['passed', 'failed', 'skipped']);
  const [failed] = tests.filter((t) => t.status === 'failed');
  assert.equal(failed.name, 'bg.tuvarna.timetable.planning.control.DayLoadTest > splitsAWeek()');
  assert.equal(failed.message, 'expected: <3> but was: <4>');
  assert.equal(failed.file, 'timetable-app/src/test/java/bg/tuvarna/timetable/planning/control/DayLoadTest.java');
  assert.equal(failed.line, 42);
  assert.equal(failed.time, 0.25);
});

test('a failing client test gives its name, message and file below frontend', () => {
  const [failed] = failures(VITEST, { tool: 'client', root: 'frontend' });
  assert.equal(failed.name, 'grid > shows a class');
  assert.equal(failed.message, 'expected 1 to be 2 // Object.is equality');
  assert.equal(failed.file, 'frontend/src/pages/Grid.test.tsx');
  assert.equal(failed.line, 17);
});

test('a failing tool test gives its suite, name, message and file', () => {
  const { tests } = parseJUnit(NODE, { tool: 'tool' });
  assert.equal(tests.length, 2, 'the counting comments are no tests');
  const [failed] = tests.filter((t) => t.status === 'failed');
  assert.equal(failed.name, 'group > fails');
  assert.equal(failed.message, 'one is not two 1 !== 2');
  assert.equal(failed.file, '/work/repo/tools/ci/gate.test.mjs');
  assert.equal(failed.line, 4, 'from the stack');
  assert.equal(tests[0].name, 'passes', 'the classname "test" of node is no suite');
});

test('a raw ">" inside a name, as node writes it, keeps the name whole', () => {
  const xml = '<testsuites><testcase name="ending in --!> stays" classname="test" file="/r/a.test.mjs" failure="a > b"><failure message="a > b">x</failure></testcase></testsuites>';
  const { tests } = parseJUnit(xml, {});
  assert.deepEqual(tests.map((t) => [t.name, t.status, t.message]), [['ending in --!> stays', 'failed', 'a > b']]);
});

test('a Java failure without a stack line in the test class still names the class file', () => {
  const xml = '<testsuite name="A"><testcase name="t()" classname="bg.x.ATest"><error message="boom" type="java.lang.IllegalStateException"/></testcase></testsuite>';
  const [failed] = failures(xml, { tool: 'java', root: 'm/src/test/java' });
  assert.equal(failed.file, 'm/src/test/java/bg/x/ATest.java');
  assert.equal(failed.message, 'boom');
  assert.equal(failed.line, null);
});

test('an incomplete report, cut off in a failure, gives the tests it holds and says so', () => {
  const cut = SUREFIRE.slice(0, SUREFIRE.indexOf('at org.junit'));
  const { tests, complete } = parseJUnit(cut, { tool: 'java', root: 'r' });
  assert.equal(complete, false);
  assert.deepEqual(tests.map((t) => [t.name.split(' > ')[1], t.status]), [['countsEveryClass()', 'passed'], ['splitsAWeek()', 'failed']]);
  assert.equal(tests[1].message, 'expected: <3> but was: <4>');
  assert.equal(parseJUnit('', {}).complete, false);
  assert.deepEqual(parseJUnit('<?xml version="1.0"?>\n<testsuites>', {}), { tests: [], complete: false });
});

test('an incomplete report cut inside a test case tag is incomplete too', () => {
  const cut = VITEST.slice(0, VITEST.indexOf('name="grid &gt; passes"'));
  const { tests, complete } = parseJUnit(cut, { tool: 'client', root: 'frontend' });
  assert.equal(complete, false);
  assert.equal(tests.filter((t) => t.status === 'failed').length, 1);
});

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'test-report-'));
  mkdirSync(join(dir, 'timetable-app/target/surefire-reports'), { recursive: true });
  mkdirSync(join(dir, 'frontend/reports'), { recursive: true });
  mkdirSync(join(dir, 'reports'), { recursive: true });
  writeFileSync(join(dir, 'timetable-app/target/surefire-reports/TEST-DayLoadTest.xml'), SUREFIRE);
  writeFileSync(join(dir, 'timetable-app/target/surefire-reports/DayLoadTest.txt'), 'not a report');
  writeFileSync(join(dir, 'frontend/reports/junit.xml'), VITEST);
  writeFileSync(join(dir, 'reports/tools.xml'), NODE.replaceAll('/work/repo', dir));
  writeFileSync(join(dir, 'reports/cut.xml'), NODE.slice(0, 200));
  return dir;
}

test('collect reads every tool from its folder, names files from the repository root and reports a cut file', () => {
  const dir = workspace();
  const { tests, problems } = collect([join(dir, 'timetable-app/target/surefire-reports'), join(dir, 'frontend/reports'), join(dir, 'reports'), join(dir, 'missing')], dir);
  const failed = tests.filter((t) => t.status === 'failed');
  assert.deepEqual(failed.map((t) => [t.tool, t.file]), [
    ['java', 'timetable-app/src/test/java/bg/tuvarna/timetable/planning/control/DayLoadTest.java'],
    ['client', 'frontend/src/pages/Grid.test.tsx'],
    ['tool', 'tools/ci/gate.test.mjs'],
  ]);
  assert.deepEqual(problems, ['reports/cut.xml ends early; it shows only the tests it holds']);
});

test('the summary names each failure with message and place before the counts, and lists the slowest tests', () => {
  const dir = workspace();
  const text = summary({ job: 'backend', ...collect([dir], dir) });
  const lines = text.split('\n');
  assert.equal(lines[0], '## Tests of backend');
  assert.match(lines[2], /^\*\*3 failed\*\* of \d+:$/);
  assert.ok(lines.includes('- ✖ **bg.tuvarna.timetable.planning.control.DayLoadTest > splitsAWeek()** in `timetable-app/src/test/java/bg/tuvarna/timetable/planning/control/DayLoadTest.java:42`: expected: <3> but was: <4>'));
  assert.ok(lines.includes('- ✖ **grid > shows a class** in `frontend/src/pages/Grid.test.tsx:17`: expected 1 to be 2 // Object.is equality'));
  assert.ok(lines.includes('- ✖ **group > fails** in `tools/ci/gate.test.mjs:4`: one is not two 1 !== 2'));
  assert.ok(text.indexOf('✖') < text.indexOf('passed,'), 'failures come first');
  assert.match(text, /\n8 tests: 4 passed, 3 failed, 1 skipped\.\n/);
  assert.match(text, /> ⚠ reports\/cut\.xml ends early/);
  const slow = lines.slice(lines.indexOf('| ---: | --- | --- |') + 1, lines.indexOf('</details>') - 1);
  assert.equal(slow.length, 5);
  assert.match(slow[0], /^\| 0\.25 \| bg\.tuvarna\.timetable\.planning\.control\.DayLoadTest > splitsAWeek\(\) \|/);
});

test('without any report the summary says that the tests did not run', () => {
  assert.match(summary({ job: 'frontend', tests: [] }), /No test report was found/);
  assert.doesNotMatch(summary({ job: 'frontend', tests: [] }), /Slowest/);
});

test('the record keeps each passed test once and every failure with its place, for the unreliable tests', () => {
  const dir = workspace();
  const r = record({ job: 'tools', ...collect([join(dir, 'reports')], dir) }, { GITHUB_SHA: 'abc', GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '2' });
  assert.deepEqual(r, {
    job: 'tools', sha: 'abc', runId: '7', attempt: 2, complete: false,
    passed: ['tool:/work/repo/tools/ci/gate.test.mjs:passes', 'tool:tools/ci/gate.test.mjs:passes'],
    failed: [{ id: 'tool:tools/ci/gate.test.mjs:group > fails', name: 'group > fails', file: 'tools/ci/gate.test.mjs', line: 4, message: 'one is not two 1 !== 2' }],
  });
});

test('main writes the summary and the record and returns 0, also for failures and broken input', () => {
  const dir = workspace();
  const summaryFile = join(dir, 'summary.md');
  const out = join(dir, 'results.json');
  assert.equal(main(['--job', 'backend', '--out', out, join(dir, 'reports')], { GITHUB_STEP_SUMMARY: summaryFile, GITHUB_SHA: 's' }, dir), 0);
  assert.match(readFileSync(summaryFile, 'utf8'), /## Tests of backend\n\n\*\*1 failed\*\* of 3/);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).failed.length, 1);
  writeFileSync(join(dir, 'reports/again.xml'), NODE.replaceAll('/work/repo', dir));
  const twice = record({ job: 'tools', ...collect([join(dir, 'reports/tools.xml'), join(dir, 'reports/again.xml')], dir) }, {});
  assert.deepEqual(twice.passed, ['tool:tools/ci/gate.test.mjs:passes'], 'a test that passed twice is kept once');
  assert.equal(main(['--job', 'x', '--out', join(dir, 'no/such/folder/r.json')], {}), 0, 'an unwritable record changes nothing');
});

test('removing comments leaves no "<!--", also none joined from the parts around an inner comment', () => {
  assert.equal(withoutComments('a<!-- x -->b'), 'a b');
  assert.equal(withoutComments('<!<!---->--'), '<! --');
  assert.ok(!withoutComments('<!<!--<!-- -->-->--').includes('<!--'));
  assert.equal(withoutComments('<a/><!-- cut off'), '<a/> ', 'a comment left open ends the text');
  assert.equal(withoutComments('no comment'), 'no comment');
});

test('a testcase inside a comment is no test; comments do not nest, as in XML', () => {
  const xml = '<testsuite name="s"><!--<!-- --><testcase name="after"/>--><testcase name="real"/></testsuite>';
  assert.deepEqual(parseJUnit(xml).tests.map((t) => t.name), ['s > after', 's > real']);
  assert.equal(parseJUnit('<testsuite name="s"><!-- <testcase name="gone"/> --></testsuite>').tests.length, 0);
});
