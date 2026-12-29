import assert from 'node:assert/strict';
import { test } from 'node:test';
import { updateFile } from './run-store.mjs';

/** GitHub with one file, whose first `conflicts` writes meet a parallel one. */
async function withFile(stored, conflicts, run) {
  const original = globalThis.fetch;
  const file = { record: stored, sha: 1, writes: 0 };
  globalThis.fetch = async (url, { method, body }) => {
    const answer = (status, data) => new Response(JSON.stringify(data), { status });
    if (url.includes('/git/ref/')) return answer(200, {});
    if (method !== 'PUT') return file.record ? answer(200, { content: Buffer.from(JSON.stringify(file.record)).toString('base64'), sha: String(file.sha) }) : answer(404, {});
    if (conflicts-- > 0) {
      file.record = { by: 'another run' };
      file.sha++;
      return answer(409, {});
    }
    assert.equal(JSON.parse(body).sha, file.record ? String(file.sha) : undefined);
    file.record = JSON.parse(Buffer.from(JSON.parse(body).content, 'base64').toString());
    file.writes++;
    return answer(200, {});
  };
  try {
    return await run(file);
  } finally {
    globalThis.fetch = original;
  }
}

test('after a parallel write the change is made again on the newer version', () => withFile(null, 1, async (file) => {
  const seen = [];
  const saved = await updateFile('limit.json', (old) => { seen.push(old); return { after: old?.by ?? 'nothing' }; }, 'm', { wait: 0 });
  assert.deepEqual(seen, [null, { by: 'another run' }]);
  assert.deepEqual(saved, { after: 'another run' });
  assert.deepEqual(file.record, saved);
}));

test('nothing is written when nothing changes, and a write that never succeeds is an error', async () => {
  await withFile({ a: 1 }, 0, async (file) => {
    assert.deepEqual(await updateFile('limit.json', (old) => old, 'm'), { a: 1 });
    assert.equal(file.writes, 0);
  });
  await withFile(null, 99, () => assert.rejects(updateFile('limit.json', () => ({ b: 1 }), 'm', { wait: 0 }), /not saved/));
});
