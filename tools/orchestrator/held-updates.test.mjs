import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analysisIsPaid, builtWith, goneReasons, reopenText } from './held-updates.mjs';

const holds = JSON.parse(readFileSync('agents/held-updates.json', 'utf8'));
const old = { version: '1.35.0', paid: false, quarkus: '3.40.1' };
const keys = (state) => Object.keys(goneReasons(state)).sort();

test('today both updates wait: Timefold 2 is paid, and it is built with Quarkus 3 as well', () => {
  assert.deepEqual(keys({ ours: '1.35.0', releases: [{ version: '2.9.0', paid: true, quarkus: '3.40.1.2' }, old] }), []);
});

test('a paid Timefold on Quarkus 4 does not release Quarkus, because we may not use it', () => {
  assert.deepEqual(keys({ ours: '1.35.0', releases: [{ version: '2.12.0', paid: true, quarkus: '4.1.0' }, old] }), []);
});

test('a free Timefold releases Timefold, and also Quarkus when it is built for Quarkus 4', () => {
  assert.deepEqual(keys({ ours: '1.35.0', releases: [{ version: '3.0.0', paid: false, quarkus: '3.44.0' }, old] }), ['free-score-analysis']);
  assert.deepEqual(keys({ ours: '1.35.0', releases: [{ version: '3.0.0', paid: false, quarkus: '4.1.0' }, old] }), ['free-score-analysis', 'timefold-on-quarkus-4']);
});

test('when we move to Timefold 2 ourselves, Quarkus follows once that line is built for Quarkus 4', () => {
  assert.deepEqual(keys({ ours: '2.9.0', releases: [{ version: '2.9.0', paid: true, quarkus: '3.40.1.2' }, old] }), ['free-score-analysis']);
  assert.deepEqual(keys({ ours: '2.9.0', releases: [{ version: '2.12.0', paid: true, quarkus: '4.1.0' }, old] }), ['free-score-analysis', 'timefold-on-quarkus-4']);
});

test('code of another shape gives no answer instead of a wrong one', () => {
  assert.equal(analysisIsPaid('class Other {}'), null);
  const method = (line) => `    public ScoreAnalysis<Score_> analyze(S s) {\n        ${line}\n    }\n    void next() { x(Feature.SCORE_ANALYSIS); }`;
  assert.equal(analysisIsPaid(method('load(Feature.SCORE_ANALYSIS);')), true);
  assert.equal(analysisIsPaid(method('return calculate(s);')), false);
  assert.equal(builtWith('<version.io.quarkus>3.40.1</version.io.quarkus>'), '3.40.1');
});

test('every held update is ignored by Dependabot, has a decision, and names the linked ticket', () => {
  const dependabot = readFileSync('.github/dependabot.yml', 'utf8');
  for (const hold of holds) {
    assert.ok(dependabot.includes(`dependency-name: '${hold.dependency}'`), hold.name);
    assert.ok(existsSync(hold.decision), hold.decision);
    const others = holds.filter((x) => x !== hold);
    const text = reopenText(hold, { key: '3.0.0', text: 'x' }, others);
    for (const other of others) assert.ok(text.includes(`#${other.ticket}`));
  }
});
