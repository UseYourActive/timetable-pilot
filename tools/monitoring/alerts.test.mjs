// #317: every alert rule has a severity, a waiting time, an instruction that exists, one promtool test in
// which it fires and one in which it stays quiet; the alert status holds names only. Whether the rules
// really fire is checked by `promtool test rules` (CI job `alerts`); this test runs without Prometheus.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ALERT_NAME, status } from './alert-status.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const RULES = read('monitoring/prometheus/rules/timetable.rules.yml');
const TESTS = read('monitoring/prometheus/rules/timetable.test.yml');
const RUNBOOK = read('docs/operations/alerts.md');
const RUNBOOK_URL = 'https://github.com/UseYourActive/timetable-pilot/blob/main/docs/operations/alerts.md#';

/** The rules of the file: name, severity, waiting time and instruction, read without a YAML library. */
export function rules(text) {
  return text
    .split(/^\s*- alert: /m)
    .slice(1)
    .map((chunk) => ({
      name: chunk.match(/^(\S+)/)[1],
      severity: chunk.match(/severity: (\w+)/)?.[1],
      wait: chunk.match(/^\s+for: (\S+)$/m)?.[1],
      runbook: chunk.match(/runbook_url: (\S+)$/m)?.[1],
    }));
}

/** Per alert name, whether a test expects it to fire and whether one expects it quiet. */
export function testedOutcomes(text) {
  const seen = new Map();
  const note = (name, key) => seen.set(name, { fires: false, quiet: false, ...seen.get(name), [key]: true });
  for (const [, name] of text.matchAll(/alertname: (\w+), exp_alerts: \[\] \}/g)) note(name, 'quiet');
  for (const [, name] of text.matchAll(/alertname: (\w+)\n\s+exp_alerts: \[\]/g)) note(name, 'quiet');
  for (const [, name] of text.matchAll(/alertname: (\w+)\n\s+exp_alerts:\n\s+- exp_labels/g)) note(name, 'fires');
  return seen;
}

/** The anchors GitHub gives the headings of a Markdown file. */
const anchors = (markdown) =>
  new Set([...markdown.matchAll(/^#{2,3} (.+)$/gm)].map(([, h]) => h.trim().toLowerCase().replace(/[^\w\- ]/g, '').replace(/ /g, '-')));

const ALL = rules(RULES);

test('the rule file has the rules the ticket asks for', () => {
  assert.deepEqual(ALL.map((r) => r.name).sort(), [
    'AuthServiceDown', 'ExportEventsWaiting', 'ExportServiceDown', 'LittleDiskSpace', 'LittleMemory',
    'ManyFailedLogins', 'ManyServerErrors', 'PlanningFails', 'PlanningTooLong', 'ServerDown', 'SlowAnswers',
  ]);
});

test('every rule has a severity and a waiting time', () => {
  for (const r of ALL) {
    assert.match(r.severity ?? '', /^(critical|warning)$/, `${r.name}: severity`);
    assert.match(r.wait ?? '', /^\d+[smh]$/, `${r.name}: for`);
  }
});

test('every rule links to its own instruction in docs/operations/alerts.md, and the heading exists', () => {
  const headings = anchors(RUNBOOK);
  for (const r of ALL) {
    assert.equal(r.runbook, RUNBOOK_URL + r.name.toLowerCase(), `${r.name}: runbook_url`);
    assert.ok(headings.has(r.name.toLowerCase()), `${r.name}: no heading "### ${r.name}" in docs/operations/alerts.md`);
    const section = RUNBOOK.split(/^### /m).find((s) => s.startsWith(`${r.name}\n`));
    assert.match(section, /Severity: \*\*(critical|warning)\*\*/, `${r.name}: the instruction names its severity`);
    assert.ok(section.includes(`**${r.severity}**`), `${r.name}: the instruction has the severity of the rule`);
  }
});

test('every rule has one test in which it fires and one in which it stays quiet', () => {
  const outcomes = testedOutcomes(TESTS);
  for (const r of ALL) {
    assert.deepEqual(outcomes.get(r.name), { fires: true, quiet: true }, r.name);
  }
  assert.deepEqual([...outcomes.keys()].filter((n) => !ALL.some((r) => r.name === n)), [], 'tests of unknown rules');
});

test('the export service stopped in the test setup: at 13m exactly ExportServiceDown, at 16m nothing', () => {
  const scenario = TESTS.split(/^  - name: /m).find((s) => s.startsWith('stopping the export service'));
  const at13 = scenario.split(/\n {6}- /).filter((item) => item.includes('eval_time: 13m'));
  const named = (items) => items.map((item) => item.match(/alertname: (\w+)/)[1]).sort();
  assert.deepEqual(named(at13.filter((item) => item.includes('exp_labels'))), ['ExportServiceDown']);
  assert.deepEqual(named(at13.filter((item) => item.includes('exp_alerts: []'))), ALL.map((r) => r.name).filter((n) => n !== 'ExportServiceDown').sort());
  assert.match(scenario, /eval_time: 16m\n\s+alertname: ExportServiceDown\n\s+exp_alerts: \[\]/);
});

test('alert names are plain words, so the status can show them', () => {
  for (const r of ALL) assert.match(r.name, ALERT_NAME);
});

// An answer of /api/v1/alerts as Prometheus gives it, with addresses, users, paths and numbers in it.
const ANSWER = {
  status: 'success',
  data: {
    alerts: [
      {
        labels: { alertname: 'ExportServiceDown', instance: 'export:8080', job: 'export', severity: 'critical' },
        annotations: { summary: 'The export service does not answer', runbook_url: `${RUNBOOK_URL}exportservicedown` },
        state: 'firing',
        activeAt: '2026-12-28T06:00:00Z',
        value: '0e+00',
      },
      {
        labels: { alertname: 'ManyFailedLogins', user: 'maria.ivanova', client: '192.168.1.17', severity: 'warning' },
        annotations: { summary: '42 logins failed' },
        state: 'firing',
        activeAt: '2026-12-28T06:01:00Z',
        value: '4.2e+01',
      },
      { labels: { alertname: 'ExportServiceDown', instance: '10.0.0.5:8080' }, state: 'firing', value: '0' },
      { labels: { alertname: 'LittleMemory', job: 'server' }, state: 'pending', value: '0.93' },
      { labels: { alertname: 'Disk 10.0.0.5' }, state: 'firing', value: '1' },
    ],
  },
};

test('the status holds the sorted names of the firing alerts, each once; pending ones are left out', () => {
  assert.deepEqual(status(ANSWER), { alerts: ['ExportServiceDown', 'ManyFailedLogins'] });
  assert.deepEqual(status({ status: 'success', data: { alerts: [] } }), { alerts: [] });
  assert.throws(() => status({ status: 'error' }));
});

test('the status contains no address, user or number of the system', () => {
  const text = JSON.stringify(status(ANSWER));
  assert.doesNotMatch(text, /\d/, 'no digit: no address, port, value or time');
  for (const leak of ['export:', '192.168', '10.0.0.5', 'maria', 'instance', 'user', 'client', 'job', 'severity', 'summary', 'activeAt', 'value']) {
    assert.ok(!text.includes(leak), `the status contains ${leak}`);
  }
  assert.deepEqual(Object.keys(JSON.parse(text)), ['alerts']);
});
