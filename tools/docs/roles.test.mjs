import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAll, problems, sentences, workflowOf } from './roles.mjs';

const WORKFLOW = `
      - id: mcp
        run: |
          case "$ROLE" in
            ui-tester) file=ui ;;
            code-reviewer|idea-judge) file=none ;;
            *) file=build ;;
          esac
      - uses: ./agent
        with:
          tools: Bash,Read,Grep,Glob,Edit,Write,mcp__playwright
`;
const ctx = (shared = []) => ({
  workflows: { '.github/workflows/agent.yml': workflowOf(WORKFLOW) },
  mcp: { build: ['context7', 'sonarqube'], ui: ['playwright'], none: [] },
  shared: new Set(shared.flatMap(sentences)),
});
const role = (name, { tools = 'Read, Bash', mcp = 'context7, sonarqube', extra = '' } = {}) => `---
name: ${name}
description: Something
tools: ${tools}
mcp: ${mcp}
---

## Goal
A goal.

## Read first
The ticket.

## How you work
1. Work.
${extra}
## Finished when
Done.

## Never
- Nothing bad.

## Result
A diff.
`;
const REVIEW_PARTS = `
Before you report a problem, confirm it by running the code.

## Finished when
Every criterion has a verdict.

## Approve when
Every criterion is confirmed.

## A real problem
A 500 instead of a 404.

## A false alarm
A style preference.
`;
const reviewer = (body = REVIEW_PARTS) => role('code-reviewer', { mcp: 'none' }).replace('## Finished when\nDone.\n', body);

test('every role of this repository has the agreed sections, allowed tools and only its MCP servers', () => {
  const { roles, problems: found } = checkAll('.');
  assert.ok(roles.length >= 16, `expected at least sixteen roles, found ${roles.length}`);
  assert.deepEqual(found, []);
});

test('a role with all sections, allowed tools and the MCP servers of its file passes', () => {
  assert.deepEqual(problems('backend-developer', role('backend-developer'), ctx()), []);
  assert.deepEqual(problems('code-reviewer', reviewer(), ctx()), []);
});

test('a missing section, a wrong order or a missing front matter is reported', () => {
  const noFinish = role('backend-developer').replace('## Finished when\nDone.\n', '');
  assert.deepEqual(problems('backend-developer', noFinish, ctx()), ['backend-developer: section "Finished when" missing']);
  const swapped = role('backend-developer').replace('## Goal', '## Tmp').replace('## Result', '## Goal').replace('## Tmp', '## Result');
  assert.match(problems('backend-developer', swapped, ctx()).join('\n'), /out of order/);
  assert.deepEqual(problems('x', 'no front matter', ctx()), ['x: no front matter']);
  assert.match(problems('other', role('backend-developer'), ctx()).join('\n'), /name in front matter is backend-developer/);
});

test('reviewers need an approval limit, both examples and a confirmed finding', () => {
  for (const s of ['Approve when', 'A real problem', 'A false alarm']) {
    const without = reviewer(REVIEW_PARTS.replace(`## ${s}\n`, ''));
    assert.match(problems('code-reviewer', without, ctx()).join('\n'), new RegExp(`section "${s}" missing`));
  }
  const unconfirmed = reviewer(REVIEW_PARTS.replace('Before you report a problem, confirm it by running the code.', 'Report what looks wrong.'));
  assert.match(problems('code-reviewer', unconfirmed, ctx()).join('\n'), /confirmed before it is reported/);
  // A builder needs none of them
  assert.deepEqual(problems('backend-developer', role('backend-developer'), ctx()), []);
});

test('a tool the workflow does not allow, or MCP servers other than its file, are reported', () => {
  assert.deepEqual(problems('backend-developer', role('backend-developer', { tools: 'Read, WebSearch' }), ctx()),
    ['backend-developer: tool WebSearch is not allowed in the workflow']);
  assert.deepEqual(problems('backend-developer', role('backend-developer', { mcp: 'context7' }), ctx()),
    ['backend-developer: mcp says context7, the workflow gives context7, sonarqube']);
  assert.match(problems('ui-tester', role('ui-tester', { mcp: 'none' }), ctx()).join('\n'), /the workflow gives playwright/);
  assert.match(problems('backend-developer', role('backend-developer').replace(/^mcp:.*\n/m, ''), ctx()).join('\n'), /no "mcp:" line/);
});

test('a sentence copied from AGENTS.md, a playbook or the prompt is reported', () => {
  const copied = 'Never delete, skip or weaken a test, threshold or check to get a green build.';
  const text = role('backend-developer', { extra: `2. ${copied}\n` });
  assert.match(problems('backend-developer', text, ctx([copied])).join('\n'), /repeats "never delete skip or weaken/);
  // Short phrases are shared freely
  assert.deepEqual(problems('backend-developer', role('backend-developer', { extra: '2. Change no files.\n' }), ctx(['Change no files.'])), []);
});

test('the workflow gives tools allowed by every agent step, and the MCP file of the first matching case', () => {
  const wf = workflowOf(`${WORKFLOW}\n          tools: Bash,Read\n`);
  assert.deepEqual(wf.allowed, ['Bash', 'Read']);
  assert.equal(wf.mcpFile('idea-judge'), 'none');
  assert.equal(wf.mcpFile('ui-tester'), 'ui');
  assert.equal(wf.mcpFile('architect'), 'build');
});
