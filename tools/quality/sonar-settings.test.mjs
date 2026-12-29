import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compare, main, MAX_FINDINGS_WITHOUT_TICKET, SETTINGS, validate } from './sonar-settings.mjs';

const settings = JSON.parse(readFileSync(SETTINGS, 'utf8'));
/** Answers of SonarQube Cloud recorded on 27 December 2026: free plan, built-in gate and profiles, read-only token. */
const free = () => JSON.parse(readFileSync(new URL('./recorded/free-plan.json', import.meta.url), 'utf8'));

/** The recorded answers after the owner moved to the open-source plan and the settings were applied. */
function applied() {
  const answers = free();
  answers['GET /api/navigation/organization?'].body.organization.subscription = 'OSS';
  answers['GET /api/organizations/search?organizations=useyouractive'].body.organizations[0].actions.admin = true;
  answers['GET /api/qualitygates/show?name=Timetable+way'] = {
    status: 200, body: { name: 'Timetable way', conditions: settings.gate.conditions.map(({ metric, op, error }, i) => ({ id: i + 1, metric, op, error })) },
  };
  answers['GET /api/qualitygates/get_by_project?'].body.qualityGate.name = 'Timetable way';
  const own = settings.profiles.map((p) => ({ key: `own-${p.language}`, name: p.name, language: p.language, parentName: p.parent }));
  answers['GET /api/qualityprofiles/search?'].body.profiles = own;
  answers['GET /api/qualityprofiles/search?qualityProfile=Timetable+way'].body.profiles = own;
  for (const p of settings.profiles) {
    for (const r of p.rules) {
      const params = Object.entries(r.params ?? {}).map(([key, value]) => ({ key, value }));
      answers[`GET /api/rules/show?key=${encodeURIComponent(r.rule)}&actives=true`] = { status: 200, body: { actives: r.on ? [{ qProfile: `own-${p.language}`, params }] : [] } };
    }
  }
  return answers;
}

/** A fetch that answers from the recording and remembers every call. */
function recorded(answers) {
  const calls = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    calls.push(`${init.method} ${u.pathname}`);
    if (init.method === 'POST') return new Response(null, { status: 204 });
    u.searchParams.delete('organization');
    u.searchParams.delete('project');
    const key = `${init.method} ${u.pathname}?${u.searchParams}`;
    if (!answers[key]) throw new Error(`no recorded answer for ${key}`);
    return new Response(JSON.stringify(answers[key].body), { status: answers[key].status });
  };
  return { fetch, calls };
}

async function run(answers, argv = []) {
  const { fetch, calls } = recorded(answers);
  const lines = [];
  const code = await main({ argv, env: { SONAR_TOKEN: 't', SONAR_ORGANIZATION: 'useyouractive', SONAR_PROJECT_KEY: 'p' }, fetch, log: (l) => lines.push(l) });
  return { code, lines, posts: calls.filter((c) => c.startsWith('POST')) };
}

test('equal: nothing to change and nothing changed', async () => {
  const { code, lines, posts } = await run(applied(), ['--apply']);
  assert.equal(code, 0);
  assert.deepEqual(lines, ['SonarQube matches tools/quality/sonar-settings.json']);
  assert.deepEqual(posts, []);
});

test('different: shows each difference without changing anything', async () => {
  const { code, lines, posts } = await run(free());
  assert.equal(code, 0);
  assert.ok(lines.includes('add condition: Timetable way new_coverage (none -> LT 85)'));
  assert.ok(lines.includes('select gate: Timetable way (Sonar way -> Timetable way)'));
  assert.ok(lines.includes('activate rule: Timetable way java java:S104 (off -> Max=750)'));
  assert.ok(lines.includes('activate rule: Timetable way ts typescript:S7764 (off -> on)'));
  assert.match(lines.at(-1), /nothing changed/);
  assert.ok(lines.some((l) => /note, --apply would stop: the organization is on the FREE plan/.test(l)));
  assert.deepEqual(posts, []);
});

test('a rule that stays off is not switched on, and is switched off where it is on', () => {
  const off = structuredClone(settings);
  off.profiles[1].rules.find((r) => r.rule === 'typescript:S7764').on = false;
  const actual = (rules) => ({ gates: {}, projectGate: '', profiles: { ts: { parent: 'Sonar way core', rules } }, projectProfiles: {} });
  const changes = (rules) => compare(off, actual(rules)).filter((c) => c.rule === 'typescript:S7764').map((c) => c.action);
  assert.deepEqual(changes({}), []);
  assert.deepEqual(changes({ 'typescript:S7764': {} }), ['deactivate rule']);
});

test('different: applies the changes only when asked', async () => {
  const answers = applied();
  answers['GET /api/qualitygates/show?name=Timetable+way'].body.conditions[3].error = '80';
  answers['GET /api/qualityprofiles/search?qualityProfile=Timetable+way&language=java'] = { status: 200, body: { profiles: [{ key: 'own-java' }] } };
  answers['GET /api/rules/show?key=java%3AS2925&actives=true'] = { status: 200, body: { actives: [] } };
  const { code, lines, posts } = await run(answers, ['--apply']);
  assert.equal(code, 0);
  assert.ok(lines.includes('change condition: Timetable way new_coverage (LT 80 -> LT 85)'));
  assert.deepEqual(posts, ['POST /api/qualitygates/update_condition', 'POST /api/qualityprofiles/activate_rule']);
});

test('not allowed: on the free plan with a read-only token nothing is changed and it says why', async () => {
  const { code, lines, posts } = await run(free(), ['--apply']);
  assert.equal(code, 3);
  assert.ok(lines.includes('not allowed: the organization is on the FREE plan; own quality gates and profiles need the plan for open source (OSS), Team or Enterprise'));
  assert.ok(lines.some((l) => l.startsWith('not allowed: the token may not administer')));
  assert.deepEqual(posts, []);
});

test('the settings in the repository are valid', () => {
  assert.deepEqual(validate(settings), []);
});

test('every rule and every changed limit names its reason and its findings today', () => {
  for (const c of settings.gate.conditions) assert.ok(c.reason, c.metric);
  for (const r of settings.profiles.flatMap((p) => p.rules)) {
    assert.ok(r.reason, r.rule);
    assert.ok(Number.isInteger(r.findings), r.rule);
  }
});

test('no limit is lower than the built-in one', () => {
  const lower = structuredClone(settings);
  lower.gate.conditions.find((c) => c.metric === 'new_coverage').error = '79';
  lower.gate.conditions.find((c) => c.metric === 'new_duplicated_lines_density').error = '4';
  lower.gate.conditions = lower.gate.conditions.filter((c) => c.metric !== 'new_security_hotspots_reviewed');
  assert.deepEqual(validate(lower), [
    'gate: new_coverage 79 is lower than the built-in 80',
    'gate: new_duplicated_lines_density 4 is lower than the built-in 3',
    'gate: new_security_hotspots_reviewed is missing; the built-in gate has it',
  ]);
});

test(`a rule with more than ${MAX_FINDINGS_WITHOUT_TICKET} findings is switched on only with its ticket`, () => {
  const many = structuredClone(settings);
  const rule = many.profiles[1].rules.find((r) => r.rule === 'typescript:S7764');
  assert.equal(rule.on, true);
  rule.findings = 37;
  delete rule.ticket;
  assert.deepEqual(validate(many), ['typescript:S7764: 37 findings today; switch it on only with the ticket that repairs them']);
  rule.ticket = 999;
  assert.deepEqual(validate(many), []);
});

test('compare removes a condition that the settings do not have', () => {
  const answers = applied();
  const actual = {
    gates: { 'Timetable way': [...answers['GET /api/qualitygates/show?name=Timetable+way'].body.conditions, { id: 99, metric: 'new_violations', op: 'GT', error: '0' }] },
    projectGate: 'Timetable way', profiles: {}, projectProfiles: {},
  };
  assert.ok(compare(settings, actual).some((c) => c.action === 'remove condition' && c.id === 99));
});
