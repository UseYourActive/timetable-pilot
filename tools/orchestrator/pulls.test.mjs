import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gateState } from './decide.mjs';
import { fromAnswer, question, readPulls, statusOf } from './pulls.mjs';

const answer = (extra = {}, contexts = {}) => ({
  ref: { b7: { behindBy: 2 } },
  p7: {
    number: 7, headRefOid: 'abc', headRefName: 'feature/7-x', mergeable: 'CONFLICTING',
    createdAt: '2026-12-28T10:00:00Z', updatedAt: '2026-12-28T11:00:00Z',
    files: { pageInfo: { hasNextPage: false }, nodes: [{ path: 'a.md' }] },
    commits: { nodes: [{ commit: { oid: 'abc', parents: { totalCount: 1 }, statusCheckRollup: { contexts: {
      pageInfo: { hasNextPage: false },
      nodes: [
        { __typename: 'CheckRun', databaseId: 5, name: 'ci-ok', status: 'COMPLETED', conclusion: 'SUCCESS' },
        { __typename: 'StatusContext', context: 'gate-guard', state: 'SUCCESS', createdAt: '2026-12-28T10:05:00Z', description: 'The gates are intact', targetUrl: 'https://example.org/1' },
        { __typename: 'StatusContext', context: 'agent-review/code-reviewer', state: 'FAILURE', createdAt: '2026-12-28T10:30:00Z', description: null, targetUrl: null },
      ], ...contexts,
    } } } }] },
    ...extra,
  },
});

test('a PR has the same words as over REST, so the rules for its checks understand it', () => {
  const pr = fromAnswer(answer(), 7);
  assert.equal(pr.behind, true);
  assert.equal(pr.conflicting, true);
  assert.deepEqual(pr.files, ['a.md']);
  assert.equal(pr.createdAt, Date.parse('2026-12-28T10:00:00Z'));
  assert.deepEqual(pr.runs, [{ id: 5, name: 'ci-ok', status: 'completed', conclusion: 'success' }]);
  assert.deepEqual(pr.statuses[1], { context: 'agent-review/code-reviewer', state: 'failure', created_at: '2026-12-28T10:30:00Z', description: null, target_url: null });
  const rest = { id: 1, url: 'x', creator: {}, context: 'gate-guard', state: 'success', created_at: '2026-12-28T10:05:00Z', updated_at: 'x', description: 'The gates are intact', target_url: 'https://example.org/1' };
  assert.deepEqual(pr.statuses[0], statusOf(rest), 'the same shape from both ways of reading');
  assert.match(question([{ number: 7, branch: 'x' }]), /StatusContext \{ context state createdAt description targetUrl \}/);
  assert.equal(gateState(pr.runs, pr.statuses), 'success');
  assert.equal(fromAnswer(answer({ mergeable: 'UNKNOWN' }), 7).conflicting, false);
});

test('an answer that does not hold everything is not used', () => {
  assert.equal(fromAnswer(answer({ files: { pageInfo: { hasNextPage: true }, nodes: [] } }), 7), null);
  assert.equal(fromAnswer(answer({}, { pageInfo: { hasNextPage: true } }), 7), null);
  assert.equal(fromAnswer(answer({ headRefOid: 'newer' }), 7), null);
  assert.equal(fromAnswer({ ...answer(), ref: null }, 7), null);
  assert.equal(fromAnswer(answer(), 8), null);
});

test('a new commit without checks yet is still waiting', () => {
  const commit = { oid: 'abc', parents: { totalCount: 1 }, statusCheckRollup: null };
  const pr = fromAnswer(answer({ commits: { nodes: [{ commit }] } }), 7);
  assert.equal(gateState(pr.runs, pr.statuses), 'pending');
});

test('28 PRs need three questions, and a failed one only sends its own PRs back to REST', async () => {
  const pulls = Array.from({ length: 28 }, (_, i) => ({ number: i + 1, branch: `feature/${i + 1}-x` }));
  let asked = 0;
  const found = await readPulls(pulls, async (query) => {
    asked++;
    if (query.includes('p1: ')) throw new Error('timeout');
    const { ref, p7 } = answer();
    const numbers = [...query.matchAll(/p(\d+): pullRequest/g)].map((m) => m[1]);
    return { repository: { ref: Object.fromEntries(numbers.map((n) => [`b${n}`, ref.b7])), ...Object.fromEntries(numbers.map((n) => [`p${n}`, p7])) } };
  });
  assert.equal(asked, 3);
  assert.equal(found.size, 18);
  assert.ok(!found.has(1) && found.has(28));
});

test('the name of a branch cannot change the question', () => {
  assert.match(question([{ number: 1, branch: 'a"b' }]), /headRef: "a\\"b"/);
});
