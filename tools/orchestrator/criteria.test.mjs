import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkProofs, checkVerdicts, criteriaChanged, criteriaOf, proofReport, proofTable, tickCriteria, verdictTable,
} from './criteria.mjs';

const ticket = [
  '## Goal',
  'Something.',
  '- [ ] not a criterion, it is in the goal',
  '',
  '## Acceptance criteria',
  '- [ ] The builder lists every criterion',
  '- [x] A missing proof counts as unfinished.',
  '  * [ ] Nested `code` stays',
  '',
  '## Tests',
  '- [ ] Unit test: all proven',
].join('\n');

const criteria = criteriaOf(ticket);

test('the criteria are the boxes under the acceptance criteria heading, also in issue forms', () => {
  assert.deepEqual(criteria, ['The builder lists every criterion', 'A missing proof counts as unfinished.', 'Nested `code` stays']);
  assert.deepEqual(criteriaOf('### Acceptance criteria\n\n- [ ] One\n- [ ] Two'), ['One', 'Two']);
  assert.deepEqual(criteriaOf('## Goal\nNo criteria here\n- [ ] a task'), []);
  assert.deepEqual(criteriaOf(null), []);
});

const proof = (criterion, text = 'test `criteria.test.mjs`') => ({ criterion, proof: text });

test('all criteria proven', () => {
  const proofs = [proof('the builder lists every criterion'), proof('A missing proof counts as unfinished'), proof('Nested code stays')];
  assert.deepEqual(checkProofs(criteria, proofs), { complete: true, missing: [], unknown: [] });
});

test('one proof missing or empty', () => {
  const result = checkProofs(criteria, [proof('The builder lists every criterion'), proof('Nested `code` stays', '  ')]);
  assert.equal(result.complete, false);
  assert.deepEqual(result.missing, ['A missing proof counts as unfinished.', 'Nested `code` stays']);
  assert.match(proofReport(result), /Criteria without a proof:\n- A missing proof counts as unfinished\./);
});

test('a changed criterion is neither proven nor accepted', () => {
  const proofs = [proof('The builder lists every criterion'), proof('A missing proof is fine'), proof('Nested `code` stays')];
  const result = checkProofs(criteria, proofs);
  assert.equal(result.complete, false);
  assert.deepEqual(result.missing, ['A missing proof counts as unfinished.']);
  assert.deepEqual(result.unknown, ['A missing proof is fine']);
  assert.match(proofReport(result), /may not be changed[^]*A missing proof is fine/);
  assert.equal(criteriaChanged(criteria, criteriaOf(ticket.replace('counts as unfinished', 'is fine'))), true);
  assert.equal(criteriaChanged(criteria, criteriaOf(ticket.replace('- [ ] The builder', '- [x] The builder'))), false);
  assert.equal(criteriaChanged(criteria, criteria.slice(1)), true);
});

test('a ticket without criteria needs no proofs', () => {
  assert.deepEqual(checkProofs([], undefined), { complete: true, missing: [], unknown: [] });
  assert.equal(checkVerdicts([], undefined).confirmed, true);
  assert.equal(tickCriteria('## Goal\n- [ ] a task'), '## Goal\n- [ ] a task');
});

test('the reviewer must confirm every criterion', () => {
  const verdict = (criterion, v = 'confirmed') => ({ criterion, verdict: v, how: 'ran node --test' });
  const all = criteria.map((c) => verdict(c));
  assert.equal(checkVerdicts(criteria, all).confirmed, true);
  const one = checkVerdicts(criteria, [verdict(criteria[0], 'rejected'), verdict(criteria[1])]);
  assert.deepEqual(one, { confirmed: false, rejected: [criteria[0]], missing: [criteria[2]] });
  const table = verdictTable(criteria, [verdict(criteria[0], 'rejected')]);
  assert.match(table, /\| The builder lists every criterion \| rejected \| ran node --test \|/);
  assert.match(table, /\| Nested `code` stays \| \*\*missing\*\* \|/);
});

test('the table shows every criterion in the order of the ticket, with missing proofs marked', () => {
  const table = proofTable(criteria, [proof('Nested `code` stays', 'a | b\nc'), proof('The builder lists every criterion')]);
  assert.deepEqual(table.split('\n'), [
    '| Criterion | Proof |',
    '| --- | --- |',
    '| The builder lists every criterion | test `criteria.test.mjs` |',
    '| A missing proof counts as unfinished. | **missing** |',
    '| Nested `code` stays | a \\| b c |',
  ]);
});

test('ticking changes only the boxes of the acceptance criteria', () => {
  const ticked = tickCriteria(ticket);
  assert.deepEqual(criteriaOf(ticked), criteria);
  assert.equal(ticked.replace(/\[x\]/g, '[ ]'), ticket.replace(/\[x\]/g, '[ ]'));
  const expected = ticket.split('\n');
  for (const i of [5, 7]) expected[i] = expected[i].replace('[ ]', '[x]');
  assert.equal(ticked, expected.join('\n'));
  assert.equal(tickCriteria(ticked), ticked);
  const windows = '## Acceptance criteria\r\n- [ ] One\r\n\r\nEnd';
  assert.equal(tickCriteria(windows), '## Acceptance criteria\r\n- [x] One\r\n\r\nEnd');
  assert.equal(tickCriteria(null), null);
});
