import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quickCheckDecision, readRecord } from './quick-check.mjs';

const TREE = 'a1b2c3';
const record = (state, extra = {}) => ({ state, commit: 'f00ba12', tree: TREE, checks: [], ...extra });

test('a passed quick check on the last commit lets the work count as done', () => {
  assert.deepEqual(quickCheckDecision(record('passed'), TREE), { finished: true, note: null });
});

test('a failed quick check keeps the work unfinished and names the failed check', () => {
  const { finished, note } = quickCheckDecision(record('failed', { reason: 'backend (format, compile app)' }), TREE);
  assert.equal(finished, false);
  assert.match(note, /failed on the last commit:\*\* backend \(format, compile app\)/);
});

test('a quick check of older files keeps the work unfinished', () => {
  const { finished, note } = quickCheckDecision(record('passed'), 'ffffff');
  assert.equal(finished, false);
  assert.match(note, /older files\*\* \(commit f00ba12\)/);
  assert.equal(quickCheckDecision(record('passed'), null).finished, false);
});

test('a missing quick check keeps the work unfinished', () => {
  const { finished, note } = quickCheckDecision(null, TREE);
  assert.equal(finished, false);
  assert.match(note, /did not run/);
});

test('a quick check that could not run hands the work in with the reason', () => {
  const { finished, note } = quickCheckDecision(record('unable', { reason: 'backend: Could not transfer artifact x' }), TREE);
  assert.equal(finished, true);
  assert.match(note, /could not run.*Could not transfer artifact x/);
});

test('an unreadable or absent record counts as missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qc-'));
  writeFileSync(join(dir, 'bad.json'), '{');
  assert.equal(readRecord(join(dir, 'bad.json')), null);
  assert.equal(readRecord(join(dir, 'none.json')), null);
  writeFileSync(join(dir, 'ok.json'), JSON.stringify(record('passed')));
  assert.equal(readRecord(join(dir, 'ok.json')).state, 'passed');
});
