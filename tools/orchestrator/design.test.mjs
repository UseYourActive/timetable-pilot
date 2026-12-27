import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { judgeDesign, lastDesignReview, MOCKUP_MARK, mockupComment, mockupOf, rulesOf, whyRemark } from './design.mjs';
import { buildPrompt, modeOf, schemaOf, SCHEMAS } from './run-result.mjs';

const rules = rulesOf(readFileSync(new URL('../../docs/design.md', import.meta.url), 'utf8'));
const broken = { rule: 'D6.1', page: '/import', width: 390, screenshot: 'import-390.png', file: 'frontend/src/pages/ImportPage.tsx', problem: 'Two contained buttons' };

test('the rules are read from the design guide', () => {
  for (const r of ['D1.1', 'D6.1', 'D7.2', 'D9.1']) assert.ok(rules.has(r), r);
  assert.ok(!rules.has('D6'));
});

test('a rejection names the rule of docs/design.md, the page, the width and a screenshot', () => {
  const first = { rules, changedSince: null };
  assert.equal(whyRemark(broken, first), null);
  assert.match(whyRemark({ ...broken, rule: 'D99.1' }, first), /no rule of docs\/design\.md/);
  assert.match(whyRemark({ ...broken, rule: undefined }, first), /no rule/);
  assert.match(whyRemark({ ...broken, page: ' ' }, first), /no page/);
  assert.match(whyRemark({ ...broken, screenshot: '' }, first), /no screenshot/);
  assert.match(whyRemark({ ...broken, width: 1024 }, first), /no width of 1440 or 390/);
  const verdict = judgeDesign({ approve: false, findings: [broken] }, first);
  assert.equal(verdict.approve, false);
  assert.match(verdict.report, /\| D6\.1 \| \/import \| 390 px \| import-390\.png \| Two contained buttons \|/);
});

test('a matter of taste is a remark and never a reason to reject', () => {
  const first = { rules, changedSince: null };
  const taste = { approve: false, findings: [{ ...broken, rule: 'taste', problem: 'More air between the cards' }], remarks: ['A softer blue'] };
  const verdict = judgeDesign(taste, first);
  assert.equal(verdict.approve, true, 'the model said reject, but no rule is broken');
  assert.deepEqual(verdict.findings, []);
  assert.equal(verdict.remarks.length, 2);
  assert.match(verdict.report, /Remarks \(no reason to reject\)[\s\S]*A softer blue[\s\S]*More air between the cards/);
  // A broken rule rejects even when the model approved
  assert.equal(judgeDesign({ approve: true, findings: [broken] }, first).approve, false);
  assert.equal(judgeDesign({ approve: true, findings: [] }, first).report, '');
});

test('a later review looks at the earlier points and at what changed since, never at untouched parts', () => {
  const later = { rules, changedSince: ['frontend/src/pages/GeneratePage.tsx'] };
  // An earlier point still counts, also in a file that did not change since
  assert.equal(judgeDesign({ findings: [{ ...broken, earlier: true }] }, later).approve, false);
  // A new demand for an untouched file is a remark
  const fresh = judgeDesign({ findings: [broken] }, later);
  assert.equal(fresh.approve, true);
  assert.match(fresh.remarks[0], /is new, and frontend\/src\/pages\/ImportPage\.tsx did not change since the last review/);
  // A new problem in a file changed since counts
  assert.equal(judgeDesign({ findings: [{ ...broken, file: 'frontend/src/pages/GeneratePage.tsx' }] }, later).approve, false);
});

test('the next review starts from the commit of the last design review of the agents', () => {
  const bot = 'timetable-builder[bot]';
  const reviews = [
    { user: { login: bot }, commit_id: 'a1', body: '**designer: changes requested**\n\nD6.1' },
    { user: { login: bot }, commit_id: 'b2', body: '**ui-tester: approved**' },
    { user: { login: 'someone' }, commit_id: 'c3', body: '**designer: approved**' },
    { user: { login: bot }, commit_id: 'd4', body: '**designer: approved**' },
  ];
  assert.deepEqual(lastDesignReview(reviews, bot), { commit: 'd4', body: '**designer: approved**' });
  assert.equal(lastDesignReview(reviews.slice(1, 3), bot), null);
  const prompt = buildPrompt({ role: 'designer', reason: 'review-needed', pr: 9, since: 'd4' });
  assert.match(prompt, /reviewed this PR before, at commit d4/);
  assert.match(prompt, /git diff --name-only d4\.\.HEAD/);
  assert.match(buildPrompt({ role: 'designer', reason: 'review-needed', pr: 9 }), /first design review/);
});

test('the designer reviews with findings, and draws a mockup in its own mode', () => {
  assert.equal(modeOf('designer'), 'review');
  assert.equal(modeOf('designer', 'review-needed'), 'review');
  assert.equal(modeOf('designer', 'mockup'), 'mockup');
  assert.equal(modeOf('frontend-developer', 'mockup'), 'build');
  assert.deepEqual(schemaOf('designer', 'review-needed').required, ['approve', 'summary', 'findings']);
  assert.deepEqual(schemaOf('designer', 'review-needed').properties.findings.items.required, ['rule', 'page', 'width', 'screenshot', 'problem']);
  assert.equal(schemaOf('designer', 'mockup'), SCHEMAS.mockup);
  assert.equal(schemaOf('ui-tester', 'review-needed'), SCHEMAS.review);
  const prompt = buildPrompt({ role: 'designer', reason: 'mockup', pr: null });
  assert.match(prompt, /Draw the mockup of the new page/);
  assert.match(prompt, /Change no files/);
  assert.match(prompt, /setup\.mjs --wait/, 'the client runs, so the designer can open the nearest page');
  assert.doesNotMatch(prompt, /Commit after every working step/);
});

test('the mockup goes onto the ticket with a mark the next runs find', () => {
  const text = mockupComment({
    purpose: 'Изпитите на една група', desktop: '+--------+\n| Изпити |\n+--------+', phone: '+----+\n|Изп.|\n+----+',
    description: 'Таблица с изпитите', rules: ['D5.1', 'D9.1'],
  });
  assert.ok(text.startsWith(MOCKUP_MARK));
  assert.match(text, /## Desktop \(1440 px\)\n```text\n\+--------\+/);
  assert.match(text, /## Phone \(390 px\)/);
  assert.match(text, /- D5\.1\n- D9\.1/);
  const bot = 'timetable-builder[bot]';
  assert.equal(mockupOf([{ user: { login: bot }, body: text }, { user: { login: bot }, body: 'progress' }], bot), text);
  assert.equal(mockupOf([{ user: { login: 'x' }, body: text }], bot), null);
});
