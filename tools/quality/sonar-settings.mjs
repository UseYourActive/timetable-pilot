// Compares our SonarQube Cloud settings (tools/quality/sonar-settings.json, QDR Q007) with those of the
// project and, only with --apply, changes them. validate(), compare() and blockers() are pure (tested
// with recorded answers); read() and apply() call the API through the fetch they are given.
// Usage: SONAR_TOKEN=... SONAR_ORGANIZATION=... SONAR_PROJECT_KEY=... node tools/quality/sonar-settings.mjs [--apply]
import { readFileSync } from 'node:fs';

export const SETTINGS = new URL('./sonar-settings.json', import.meta.url);
/** A rule with more findings than this is switched on only together with the ticket that repairs them. */
export const MAX_FINDINGS_WITHOUT_TICKET = 20;
/** Plans with own quality gates and profiles (SonarQube Cloud: subscription plans). */
export const PLANS_WITH_OWN_RULES = ['OSS', 'TEAM', 'ENTERPRISE'];

/** Mistakes in the settings file: a lower limit than built in, a missing reason, too many findings without a ticket. */
export function validate(settings) {
  const errors = [];
  for (const b of settings.builtin.conditions) {
    const own = settings.gate.conditions.find((c) => c.metric === b.metric);
    if (!own) errors.push(`gate: ${b.metric} is missing; the built-in gate has it`);
    else if (own.op !== b.op) errors.push(`gate: ${b.metric} uses ${own.op} instead of ${b.op}`);
    else if (b.op === 'LT' ? Number(own.error) < Number(b.error) : Number(own.error) > Number(b.error)) {
      errors.push(`gate: ${b.metric} ${own.error} is lower than the built-in ${b.error}`);
    }
  }
  for (const c of settings.gate.conditions) if (!c.reason) errors.push(`gate: ${c.metric} has no reason`);
  for (const p of settings.profiles) {
    for (const r of p.rules) {
      if (!r.reason) errors.push(`${r.rule}: no reason`);
      if (!Number.isInteger(r.findings)) errors.push(`${r.rule}: the number of findings today is missing`);
      if (r.on && r.findings > MAX_FINDINGS_WITHOUT_TICKET && !r.ticket) {
        errors.push(`${r.rule}: ${r.findings} findings today; switch it on only with the ticket that repairs them`);
      }
    }
  }
  return errors;
}

const conditionText = (c) => (c ? `${c.op} ${c.error}` : 'none');
const paramsText = (p) => Object.entries(p ?? {}).map(([k, v]) => `${k}=${v}`).sort().join(';');

/**
 * The changes that make the project match the settings, in the order they can be applied.
 * @param settings the settings file
 * @param actual what read() found: { gates: { name: conditions[] }, projectGate, profiles: { language: { name, key, parent, rules: { rule: params } } }, projectProfiles: { language: name } }
 */
export function compare(settings, actual) {
  const changes = [];
  const gate = settings.gate;
  const existing = actual.gates[gate.name];
  if (!existing) changes.push({ action: 'create gate', gate: gate.name });
  for (const c of gate.conditions) {
    const now = existing?.find((e) => e.metric === c.metric);
    if (!now) changes.push({ action: 'add condition', gate: gate.name, metric: c.metric, op: c.op, error: c.error, from: 'none', to: conditionText(c) });
    else if (now.op !== c.op || now.error !== c.error) {
      changes.push({ action: 'change condition', gate: gate.name, id: now.id, metric: c.metric, op: c.op, error: c.error, from: conditionText(now), to: conditionText(c) });
    }
  }
  for (const e of existing ?? []) {
    if (!gate.conditions.some((c) => c.metric === e.metric)) changes.push({ action: 'remove condition', gate: gate.name, id: e.id, metric: e.metric, from: conditionText(e), to: 'none' });
  }
  if (actual.projectGate !== gate.name) changes.push({ action: 'select gate', gate: gate.name, from: actual.projectGate, to: gate.name });

  for (const p of settings.profiles) {
    const now = actual.profiles[p.language];
    if (!now) changes.push({ action: 'create profile', language: p.language, profile: p.name, parent: p.parent });
    else if (now.parent !== p.parent) changes.push({ action: 'set parent', language: p.language, profile: p.name, parent: p.parent, from: now.parent ?? 'none', to: p.parent });
    for (const r of p.rules) {
      const active = now?.rules[r.rule];
      if (r.on && (!active || paramsText(active) !== paramsText(r.params))) {
        changes.push({ action: 'activate rule', language: p.language, profile: p.name, rule: r.rule, params: paramsText(r.params), from: active ? paramsText(active) || 'on' : 'off', to: paramsText(r.params) || 'on' });
      } else if (!r.on && active) {
        changes.push({ action: 'deactivate rule', language: p.language, profile: p.name, rule: r.rule, from: 'on', to: 'off' });
      }
    }
    if (actual.projectProfiles[p.language] !== p.name) {
      changes.push({ action: 'select profile', language: p.language, profile: p.name, from: actual.projectProfiles[p.language] ?? 'none', to: p.name });
    }
  }
  return changes;
}

/** Why the changes cannot be applied with this organization and token; empty when they can. */
export function blockers(actual) {
  const reasons = [];
  if (!PLANS_WITH_OWN_RULES.includes(actual.subscription)) {
    reasons.push(`the organization is on the ${actual.subscription} plan; own quality gates and profiles need the plan for open source (OSS), Team or Enterprise`);
  }
  if (!actual.admin) reasons.push('the token may not administer the organization (quality gates and profiles need "Administer Quality Gates" and "Administer Quality Profiles")');
  return reasons;
}

/** A small client: GET and POST against sonarcloud.io through the given fetch. */
export function client({ fetch, token, organization, host = 'https://sonarcloud.io' }) {
  const call = async (method, path, params, allow = []) => {
    const query = new URLSearchParams({ ...params, organization });
    const url = `${host}${path}?${query}`;
    const response = await fetch(url, { method, headers: { authorization: `Bearer ${token}` } });
    if (allow.includes(response.status)) return null;
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    const text = await response.text();
    return text ? JSON.parse(text) : {};
  };
  return { organization, get: (path, params, allow) => call('GET', path, params, allow), post: (path, params) => call('POST', path, params) };
}

/** What the project has today, in the shape compare() and blockers() read. */
export async function read(settings, api, project) {
  const { organization: org } = await api.get('/api/navigation/organization', {});
  const search = await api.get('/api/organizations/search', { organizations: api.organization });
  const gate = await api.get('/api/qualitygates/show', { name: settings.gate.name }, [400, 404]);
  const projectGate = await api.get('/api/qualitygates/get_by_project', { project });
  const used = await api.get('/api/qualityprofiles/search', { project });
  const own = await api.get('/api/qualityprofiles/search', { qualityProfile: settings.profiles[0].name }, [400, 404]);
  const profiles = {};
  for (const p of settings.profiles) {
    const found = own?.profiles?.find((q) => q.language === p.language && q.name === p.name);
    if (!found) continue;
    const rules = {};
    for (const r of p.rules) {
      const shown = await api.get('/api/rules/show', { key: r.rule, actives: 'true' });
      const active = shown.actives?.find((a) => a.qProfile === found.key);
      if (active) rules[r.rule] = Object.fromEntries((active.params ?? []).map((x) => [x.key, x.value]));
    }
    profiles[p.language] = { name: found.name, key: found.key, parent: found.parentName, rules };
  }
  return {
    subscription: org?.subscription ?? 'unknown',
    admin: search.organizations?.[0]?.actions?.admin === true,
    gates: gate ? { [gate.name]: gate.conditions } : {},
    projectGate: projectGate.qualityGate?.name,
    profiles,
    projectProfiles: Object.fromEntries((used.profiles ?? []).map((q) => [q.language, q.name])),
  };
}

/** Applies the changes one by one, in the order compare() gave them. */
export async function apply(changes, api, project) {
  for (const c of changes) {
    if (c.action === 'create gate') await api.post('/api/qualitygates/create', { name: c.gate });
    if (c.action === 'add condition') await api.post('/api/qualitygates/create_condition', { gateName: c.gate, metric: c.metric, op: c.op, error: c.error });
    if (c.action === 'change condition') await api.post('/api/qualitygates/update_condition', { id: c.id, metric: c.metric, op: c.op, error: c.error });
    if (c.action === 'remove condition') await api.post('/api/qualitygates/delete_condition', { id: c.id });
    if (c.action === 'select gate') await api.post('/api/qualitygates/select', { gateName: c.gate, projectKey: project });
    if (c.action === 'create profile') {
      await api.post('/api/qualityprofiles/create', { name: c.profile, language: c.language });
      await api.post('/api/qualityprofiles/change_parent', { qualityProfile: c.profile, language: c.language, parentQualityProfile: c.parent });
    }
    if (c.action === 'set parent') await api.post('/api/qualityprofiles/change_parent', { qualityProfile: c.profile, language: c.language, parentQualityProfile: c.parent });
    if (c.action === 'activate rule' || c.action === 'deactivate rule') {
      const found = await api.get('/api/qualityprofiles/search', { qualityProfile: c.profile, language: c.language });
      const key = found.profiles[0].key;
      if (c.action === 'activate rule') await api.post('/api/qualityprofiles/activate_rule', { key, rule: c.rule, ...(c.params ? { params: c.params } : {}) });
      else await api.post('/api/qualityprofiles/deactivate_rule', { key, rule: c.rule });
    }
    if (c.action === 'select profile') await api.post('/api/qualityprofiles/add_project', { qualityProfile: c.profile, language: c.language, project });
  }
}

/** One line per change, so the difference can be read without changing anything. */
export const describe = (c) => `${c.action}: ${[c.gate ?? c.profile, c.language, c.metric ?? c.rule].filter(Boolean).join(' ')}${c.from !== undefined ? ` (${c.from} -> ${c.to})` : ''}`;

/** The whole run; returns the exit code. Without --apply it only prints. */
export async function main({ argv, env, fetch, log = console.log }) {
  const settings = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  const errors = validate(settings);
  if (errors.length) {
    errors.forEach((e) => log(`settings: ${e}`));
    return 1;
  }
  const api = client({ fetch, token: env.SONAR_TOKEN, organization: env.SONAR_ORGANIZATION });
  const actual = await read(settings, api, env.SONAR_PROJECT_KEY);
  const changes = compare(settings, actual);
  if (!changes.length) {
    log('SonarQube matches tools/quality/sonar-settings.json');
    return 0;
  }
  changes.forEach((c) => log(describe(c)));
  const reasons = blockers(actual);
  if (!argv.includes('--apply')) {
    reasons.forEach((r) => log(`note, --apply would stop: ${r}`));
    log(`${changes.length} difference(s); nothing changed (run with --apply to change them)`);
    return 0;
  }
  if (reasons.length) {
    reasons.forEach((r) => log(`not allowed: ${r}`));
    return 3;
  }
  await apply(changes, api, env.SONAR_PROJECT_KEY);
  log(`${changes.length} change(s) applied`);
  return 0;
}

if (process.argv[1]?.endsWith('sonar-settings.mjs')) {
  process.exitCode = await main({ argv: process.argv.slice(2), env: process.env, fetch: globalThis.fetch });
}
