import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asPath, checkAll, repoExists, indexProblems, namedPaths, problems, sections } from './playbooks.mjs';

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
