import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MARKER, annotations, byRule, comment } from './report.mjs';
import { VERDICTS } from './rules.mjs';

const finding = (antipattern, name, snippet, selector = 'p') => ({ antipattern, name, snippet, selector, severity: 'warning' });
const VERDICTS_OF_TEST = {
  'low-contrast': { verdict: 'useful', reason: 'WCAG' },
  straggler: { verdict: 'off', reason: 'taste' },
};
const RESULTS = [
  { page: 'Настройки', role: 'planner', viewport: 'desktop', findings: [finding('low-contrast', 'Low contrast text', '1.6:1 — text #cccccc on #ffffff')] },
  {
    page: 'Разписи',
    role: 'visitor',
    viewport: 'phone',
    findings: [finding('low-contrast', 'Low contrast text', '2:1'), finding('straggler', 'Straggler', '"дума" alone'), finding('odd-rule', 'Odd | rule', 'x')],
  },
];

test('findings are grouped per rule with count, places and verdict', () => {
  const rules = byRule(RESULTS, VERDICTS_OF_TEST);
  const contrast = rules.find((r) => r.id === 'low-contrast');
  assert.equal(contrast.count, 2);
  assert.deepEqual([...contrast.where], ['Настройки (planner, desktop)', 'Разписи (visitor, phone)']);
  assert.equal(contrast.verdict, 'useful');
  assert.equal(rules.find((r) => r.id === 'odd-rule').verdict, 'new', 'an unjudged rule is new');
});

test('the comment starts with the marker, lists switched-on rules and only counts switched-off ones', () => {
  const md = comment({ results: RESULTS, verdicts: VERDICTS_OF_TEST });
  assert.ok(md.startsWith(MARKER), 'the workflow finds its one comment by the marker');
  assert.match(md, /2 page views scanned/);
  assert.match(md, /\| `low-contrast` Low contrast text \| useful \| 2 \| Настройки \(planner, desktop\), Разписи \(visitor, phone\) \| 1\.6:1 — text #cccccc on #ffffff \(p\) \|/);
  assert.match(md, /\| `odd-rule` Odd \\\| rule \| new \|/, 'a pipe in a name does not break the table');
  assert.doesNotMatch(md, /\| `straggler`/);
  assert.match(md, /Switched off \(docs\/quality\/Q009-design-detector\.md\): `straggler` 1\./);
  assert.match(md, /nothing here blocks the pull request/);
});

test('a backslash before a pipe in a finding cannot end the table cell', () => {
  const md = comment({
    results: [{ page: 'Импорт', role: 'planner', viewport: 'phone', findings: [{ antipattern: 'odd-rule', name: 'a\\| b' }] }],
    verdicts: {},
  });
  assert.ok(md.includes('a\\\\\\| b'), 'the backslash and the pipe are both escaped');
});

test('a clean scan says so', () => {
  const md = comment({ results: [{ page: 'Импорт', role: 'planner', viewport: 'phone', findings: [] }], verdicts: {} });
  assert.match(md, /No rule that is switched on found anything\./);
});

test('a crash of the detector is visible in the comment and as a warning, never as an error', () => {
  const crash = 'impeccable detect ended with 1: no page\nmatches';
  const md = comment({ results: [], crash, verdicts: {} });
  assert.match(md, /> \[!WARNING\]\n> The detector could not scan the pages: impeccable detect ended with 1: no page matches/);
  const lines = annotations({ results: [], crash, verdicts: {} });
  assert.deepEqual(lines, ['::warning title=Design scan could not run::impeccable detect ended with 1: no page%0Amatches']);
  assert.ok(lines.every((l) => !l.startsWith('::error')));
});

test('annotations: one warning per switched-on rule, with escaped title and data', () => {
  const lines = annotations({ results: RESULTS, verdicts: VERDICTS_OF_TEST });
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('::warning title=Design%3A odd-rule (new)::'), lines[0]);
  assert.ok(lines[1].startsWith('::warning title=Design%3A low-contrast (useful)::Low contrast text: 2× on Настройки (planner, desktop); Разписи'), lines[1]);
});

test('every verdict has a reason and appears in the table of Q009', () => {
  const q009 = readFileSync(new URL('../../docs/quality/Q009-design-detector.md', import.meta.url), 'utf8');
  for (const [id, { verdict, reason }] of Object.entries(VERDICTS)) {
    assert.ok(['useful', 'off'].includes(verdict), id);
    assert.ok(reason.length > 20, `${id} has a reason`);
    assert.match(q009, new RegExp(`\\| \`${id}\` \\|[^\\n]*\\| ${verdict} \\|`), `${id} is in the table of Q009 as ${verdict}`);
  }
});

test('the workflow scans only pull requests that change the client, and never fails on the scan', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/design.yml', import.meta.url), 'utf8');
  assert.match(yaml, /paths:\n(\s+- .+\n)*\s+- frontend\/\*\*/);
  assert.doesNotMatch(yaml, /^\s+- '?\*\*'?$/m, 'no catch-all path');
  assert.match(yaml, /continue-on-error: true/);
  assert.match(yaml, /<!-- design-scan -->/, 'updates its one comment');
  assert.match(yaml, /npm run design:scan/);
});

test('a fresh checkout holds no scan output, so the fallback report for a scan that never started can run', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/design.yml', import.meta.url), 'utf8');
  assert.match(yaml, /hashFiles\('design-scan\/report\.md'\) == ''/, 'the fallback runs only without a report');
  const tracked = execFileSync('git', ['ls-files', 'design-scan'], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' });
  assert.equal(tracked.trim(), '', 'design-scan/ is output of a run and must not be committed');
  const ignored = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8');
  assert.match(ignored, /^design-scan\/$/m);
});
