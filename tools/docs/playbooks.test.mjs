import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ACCESS, accessRules, asPath, checkAll, curls, repoExists, indexProblems, namedPaths, problems, sections } from './playbooks.mjs';

const GOOD = `# Example

## Steps
1. Change \`tools/docs/generate.mjs\`.

## Commands
\`\`\`bash
node --test tools/docs/playbooks.test.mjs
\`\`\`

## Example
See [ADR 0008](../../docs/decisions/0008-constraints-as-strategies.md).

## Known mistakes
- None.

## Check
\`node tools/workspace/check.mjs\`
`;

test('the playbooks of this repository name only existing files, are short and are listed', () => {
  const { files, problems: found } = checkAll('.');
  assert.ok(files.length >= 6, `expected six playbooks, found ${files.length}`);
  assert.deepEqual(found, []);
});

test('a token is a path when it has a slash and is no media type or URL path', () => {
  assert.equal(asPath('tools/docs/generate.mjs:12'), 'tools/docs/generate.mjs');
  assert.equal(asPath('docs/spec.md#time-grid'), 'docs/spec.md');
  assert.equal(asPath('agents/playbooks/'), 'agents/playbooks/');
  assert.equal(asPath('timetable-app/pom.xml,'), 'timetable-app/pom.xml');
  for (const no of ['application/json', 'text/html', '/api/settings', '@mui/material', 'feature/<issue>-x', 'ok', '//']) {
    assert.equal(asPath(no), null, no);
  }
});

test('paths come from code spans, code blocks and relative links', () => {
  assert.deepEqual(namedPaths(GOOD, 'agents/playbooks/x.md'), [
    'docs/decisions/0008-constraints-as-strategies.md',
    'tools/docs/generate.mjs',
    'tools/docs/playbooks.test.mjs',
    'tools/workspace/check.mjs',
  ]);
  assert.deepEqual(namedPaths('[web](https://example.org/a/b) [here](#steps)', 'agents/playbooks/x.md'), []);
});

test('a playbook that names a file that does not exist fails', () => {
  const text = GOOD.replace('tools/docs/generate.mjs', 'tools/docs/gone.mjs');
  assert.deepEqual(problems('agents/playbooks/x.md', text), [
    'agents/playbooks/x.md: names tools/docs/gone.mjs, which does not exist',
  ]);
});

test('a link to a missing file fails too', () => {
  const text = GOOD.replace('0008-constraints-as-strategies.md', '0999-nothing.md');
  assert.match(problems('agents/playbooks/x.md', text).join('\n'), /docs\/decisions\/0999-nothing\.md, which does not exist/);
});

test('a file that a build or run creates counts without being there, a missing tracked one does not', () => {
  const exists = repoExists('.');
  assert.equal(exists('timetable-app/target/never-built.jar'), true);
  assert.equal(exists('.agent/never-written.md'), true);
  assert.equal(exists('tools/docs/gone.mjs'), false);
  assert.equal(exists('tools/docs/playbooks.mjs'), true);
});

test('a playbook of 150 lines or more fails', () => {
  const long = GOOD + 'line\n'.repeat(150 - GOOD.split('\n').length + 1);
  assert.match(problems('agents/playbooks/x.md', long).join('\n'), /fewer than 150/);
  const short = GOOD + 'line\n'.repeat(149 - GOOD.split('\n').length + 1);
  assert.equal(short.replace(/\n$/, '').split('\n').length, 149);
  assert.deepEqual(problems('agents/playbooks/x.md', short), []);
});

test('each section is required, in order, with the check last', () => {
  assert.deepEqual(sections(GOOD), ['Steps', 'Commands', 'Example', 'Known mistakes', 'Check']);
  assert.match(problems('p.md', GOOD.replace('## Known mistakes', '## Notes')).join('\n'), /no section "## Known mistakes"/);
  const swapped = GOOD.replace('## Steps', '## TMP').replace('## Commands', '## Steps').replace('## TMP', '## Commands');
  assert.match(problems('p.md', swapped).join('\n'), /in the order/);
  assert.match(problems('p.md', `${GOOD}\n## Later\n`).join('\n'), /must be the last section/);
});

test('AGENTS.md lists every playbook once and nothing else', () => {
  const agents = '- `agents/playbooks/a.md`: when A\n- `agents/playbooks/c.md`: when C\n';
  assert.deepEqual(indexProblems(agents, ['a.md', 'b.md']), [
    'AGENTS.md: lists agents/playbooks/b.md 0 times, expected once',
    'AGENTS.md: lists agents/playbooks/c.md, which does not exist',
  ]);
});

const RULES = accessRules(readFileSync(ACCESS, 'utf8'));
const TOKEN = '-H "Authorization: Bearer $(cat .run/staff-token)"';
/** The problems of a playbook whose commands are the given lines. */
const withCommands = (lines) => problems('p.md', GOOD.replace('node --test tools/docs/playbooks.test.mjs', () => lines), () => true, RULES);

test('the access table is read with its methods, paths and rules', () => {
  const rows = readFileSync(ACCESS, 'utf8').split('\n').filter((l) => /\| \/api\//.test(l));
  assert.equal(RULES.length, rows.length);
  assert.deepEqual(RULES.find((r) => r.path === '/api/time-grid'), { method: 'GET', path: '/api/time-grid', rule: 'public' });
});

test('a curl to a staff path without a token fails, with the token it passes', () => {
  assert.deepEqual(withCommands('curl -s localhost:8095/api/settings | jq .'), [
    'p.md: curl to GET /api/settings (staff) without -H "Authorization: Bearer $(cat .run/staff-token)"',
  ]);
  assert.deepEqual(withCommands(`curl -s ${TOKEN} localhost:8095/api/settings | jq .`), []);
  assert.equal(withCommands(`curl -s ${TOKEN.replaceAll('"', "'")} localhost:8095/api/settings`).length, 1, 'single quotes send no token');
  assert.equal(withCommands('curl -s localhost:8095/api/settings # Authorization: Bearer').length, 1, 'a comment sends no token');
});

test('a curl over two lines is one command', () => {
  const post = (header) => `RUN=$(curl -s -X POST localhost:8095/api/timetables ${header}\\\n  -d "{}" | jq -r .id)`;
  assert.match(withCommands(post('')).join('\n'), /POST \/api\/timetables \(staff\)/);
  assert.deepEqual(withCommands(post(`${TOKEN} `)), []);
  assert.deepEqual(withCommands(`curl -s -X POST localhost:8095/api/timetables \\\n  ${TOKEN} -d "{}"`), []);
  assert.equal(withCommands('curl -s \\\n  localhost:8095/api/settings').length, 1);
});

test('a path with an id in it is found, also in quotes and with a query', () => {
  assert.match(withCommands('until curl -s localhost:8095/api/timetables/$RUN | jq -e .; do sleep 5; done').join('\n'),
    /GET \/api\/timetables\/\$RUN \(published\)/);
  assert.match(withCommands('curl -s "localhost:8095/api/timetables/${RUN}/export?course=3" -o x.html').join('\n'), /\/export \(published\)/);
  assert.match(withCommands('curl -s -X POST localhost:8095/api/timetables/<id>/stop').join('\n'), /POST .*\/stop \(staff\)/);
});

test('a curl to a public path or another server needs no token', () => {
  assert.deepEqual(withCommands('curl -s localhost:8095/api/time-grid\ncurl -s localhost:8095/api/calendars/$KEY\ncurl -s localhost:8095/q/health'), []);
  assert.deepEqual(withCommands('curl -s https://example.org/a'), []);
});

test('each curl of a line is judged by itself, and so is one in a code span', () => {
  assert.equal(withCommands(`curl -s localhost:8095/api/rooms; curl -s ${TOKEN} localhost:8095/api/settings`).length, 1);
  assert.equal(problems('p.md', GOOD.replace('- None.', '- `curl localhost:8095/api/rooms`'), () => true, RULES).length, 1);
  assert.deepEqual(curls('Use `curl` or `curl -s x`.'), ['curl -s x']);
});

/** The problems of the given commands when SettingsResourceTest and SettingsStoreTest are component tests. */
const withTests = (lines) => problems('p.md', GOOD.replace('node --test tools/docs/playbooks.test.mjs', () => lines), () => true, [],
  new Set(['SettingsResourceTest', 'SettingsStoreTest']));
const skipped = (name) => `p.md: mvnw with -Pfast skips the component test ${name}; leave out -Pfast`;

test('a component test named with -Pfast fails, alone, in a list, over two lines and in a code span (#715)', () => {
  assert.deepEqual(withTests('./mvnw -B -o -q -Pfast -pl timetable-app test -Dtest=SettingsResourceTest # one'), [skipped('SettingsResourceTest')]);
  assert.deepEqual(withTests('./mvnw -Pfast test -Dtest=SettingsResourceTest,PlanningRulesTest,SettingsStoreTest'),
    [skipped('SettingsResourceTest'), skipped('SettingsStoreTest')]);
  assert.deepEqual(withTests('./mvnw -B -Pfast -pl timetable-app \\\n  test -Dtest=PlanningRulesTest,SettingsStoreTest'), [skipped('SettingsStoreTest')]);
  assert.deepEqual(problems('p.md', GOOD.replace('- None.', '- `./mvnw -Pfast test -Dtest=SettingsStoreTest`'), () => true, [], new Set(['SettingsStoreTest'])),
    [skipped('SettingsStoreTest')]);
});

test('other ways to write the profile and the test are found too (#715)', () => {
  for (const command of ['./mvnw -P fast test -Dtest=SettingsStoreTest', './mvnw -Psonar,fast test "-Dtest=SettingsStoreTest"',
    "./mvnw test -Dtest='SettingsStoreTest#saves' -Pfast", './mvnw -Pfast test -Dtest=bg.tuvarna.timetable.SettingsStoreTest']) {
    assert.deepEqual(withTests(command), [skipped('SettingsStoreTest')], command);
  }
});

test('a component test without -Pfast, a unit test with it and a placeholder pass (#715)', () => {
  assert.deepEqual(withTests('./mvnw -B -ntp -o -pl timetable-app test -Dtest=SettingsResourceTest  # not with -Pfast'), []);
  assert.deepEqual(withTests('./mvnw -Pfast -pl timetable-app test -Dtest=PlanningRulesTest'), []);
  assert.deepEqual(withTests('./mvnw -Pfast -pl timetable-app test -Dtest=<Name>Test'), []);
  assert.deepEqual(withTests('./mvnw -Pfast install && ./mvnw test -Dtest=SettingsStoreTest'), [], 'two commands');
});

/** Runs the waiting loop of a playbook against answers of the server, on a clock that only sleep moves. */
function wait(file, answers) {
  const loop = readFileSync(`agents/playbooks/${file}`, 'utf8').match(/^END=.*\nuntil .*; done$/m)[0];
  const script = `answers=(${answers.map((a) => `'${a}'`).join(' ')}); slept=0; SECONDS=0
curl() { echo "\${answers[slept < \${#answers[@]} ? slept : \${#answers[@]} - 1]}"; }
sleep() { slept=$((slept + 1)); SECONDS=$((SECONDS + $1)); }
RUN=1
${loop}
echo "$slept"`;
  const run = spawnSync('bash', ['-c', script], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(run.status, 0, `the loop did not end: ${run.stderr}`);
  return Number(run.stdout);
}

for (const [file, limit] of [['planning-rule.md', 180], ['exporter.md', 120]]) {
  test(`the waiting loop of ${file} ends when the run is solved or failed, and after its time limit`, () => {
    const solving = '{"status":"SOLVING"}';
    assert.equal(wait(file, [solving, solving, '{"status":"SOLVED"}']), 2);
    assert.equal(wait(file, [solving, '{"status":"FAILED"}']), 1);
    // The clock may tick once by itself during the loop, which saves at most one round.
    for (const never of [solving, '']) {
      const rounds = wait(file, [never]);
      assert.ok(rounds === limit / 5 || rounds === limit / 5 - 1, `${rounds} rounds of 5 s for ${limit} s`);
    }
  });
}
