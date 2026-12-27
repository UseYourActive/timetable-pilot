// The use case and traceability diagrams of section 3.1 must show exactly what thesis/requirements.json says:
// the same actors, use case numbers and titles, associations, and groups of functional requirements.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'thesis/diagrams');
const data = JSON.parse(readFileSync(join(root, 'thesis/requirements.json'), 'utf8'));
const read = (name) => readFileSync(join(dir, name), 'utf8');
const label = (s) => s.replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();

/** Actors, use cases, associations, generalizations and requirement groups of one PlantUML file. */
export function parse(source) {
  const actors = new Map(); // alias -> name
  const useCases = new Map(); // alias -> { id, title }
  const boxes = new Map(); // alias -> { kind, text }
  const associations = [];
  const generalizations = [];
  const dependencies = [];
  for (const line of source.split(/\r?\n/).map((l) => l.trim())) {
    let m;
    if ((m = /^actor "([^"]+)" as (\w+)/.exec(line))) actors.set(m[2], label(m[1]));
    else if ((m = /^usecase "(СУ-\d{2}) ([^"]+)" as (\w+)/.exec(line))) useCases.set(m[3], { id: m[1], title: label(m[2]) });
    else if ((m = /^usecase /.exec(line))) throw new Error(`use case without number: ${line}`);
    else if ((m = /^rectangle "([^"]+)" <<(функция|изисквания)>> as (\w+)/.exec(line))) boxes.set(m[3], { kind: m[2], text: label(m[1]) });
    else if ((m = /^(\w+) -(?:\w*-)?\|> (\w+)$/.exec(line))) generalizations.push([m[1], m[2]]);
    else if ((m = /^(\w+) -\w*- (\w+)$/.exec(line))) associations.push([m[1], m[2]]);
    else if ((m = /^(\w+) \.\w*\.> (\w+) : <<(\w+)>>$/.exec(line))) dependencies.push([m[1], m[2], m[3]]);
    else if ((m = /^(\w+) <\.\. (\w+) : <<(\w+)>>$/.exec(line))) dependencies.push([m[2], m[1], m[3]]);
    else if (/^\w+ [-.<]/.test(line)) throw new Error(`relation not understood: ${line}`);
  }
  return { actors, useCases, boxes, associations, generalizations, dependencies };
}

/** The pairs "actor|use case" a diagram shows, directly or inherited over a generalization. */
function pairs(d) {
  const direct = new Set();
  for (const [a, b] of d.associations) {
    const [actor, uc] = d.actors.has(a) ? [a, b] : [b, a];
    if (!d.actors.has(actor) || !d.useCases.has(uc)) throw new Error(`association ${a} -- ${b} is not between an actor and a use case`);
    direct.add(`${d.actors.get(actor)}|${d.useCases.get(uc).id}`);
  }
  const inherited = new Set(direct);
  for (const [child, parent] of d.generalizations) {
    for (const p of direct) if (p.startsWith(`${d.actors.get(parent)}|`)) inherited.add(`${d.actors.get(child)}|${p.split('|')[1]}`);
  }
  return { direct, inherited };
}

const expectedPairs = Object.entries(data.useCases).flatMap(([id, uc]) => uc.actors.map((a) => `${a}|${id}`));
// 3.4-usecase-generate (section 3.4.8) repeats use cases of 3.1, so it must use the same names and relations.
const useCaseFiles = readdirSync(dir).filter((f) => /^3\.(1-use-cases|4-usecase-).*\.puml$/.test(f));
const roleFiles = useCaseFiles.filter((f) => /^3\.1-use-cases-/.test(f));

/** Problems of one use case diagram against the data; empty when it agrees. */
export function checkUseCaseDiagram(d) {
  const problems = [];
  for (const name of d.actors.values()) if (!data.actors[name]) problems.push(`unknown actor ${name}`);
  for (const { id, title } of d.useCases.values()) {
    if (!data.useCases[id]) problems.push(`unknown use case ${id}`);
    else if (data.useCases[id].title !== title) problems.push(`${id}: "${title}" instead of "${data.useCases[id].title}"`);
  }
  for (const p of pairs(d).direct) if (!expectedPairs.includes(p)) problems.push(`association ${p} is not in the data`);
  for (const [, , kind] of d.dependencies) if (!['include', 'extend'].includes(kind)) problems.push(`dependency <<${kind}>>`);
  for (const [a, b] of d.dependencies) if (!d.useCases.has(a) || !d.useCases.has(b)) problems.push(`${a} ..> ${b} is not between use cases`);
  return problems;
}

test('every use case diagram of 3.1 and 3.4.8 has only actors, numbers, titles and associations of the data', () => {
  assert.ok(roleFiles.length >= 3, `one diagram per role, found ${roleFiles}`);
  for (const f of useCaseFiles) assert.deepEqual(checkUseCaseDiagram(parse(read(f))), [], f);
});

test('the overview shows every use case and every actor of the data', () => {
  const d = parse(read('3.1-use-cases.puml'));
  assert.deepEqual([...d.useCases.values()].map((u) => u.id).sort(), Object.keys(data.useCases).sort());
  assert.deepEqual([...d.actors.values()].sort(), Object.keys(data.actors).sort());
  const { inherited } = pairs(d);
  for (const p of expectedPairs) assert.ok(inherited.has(p), `overview misses ${p}`);
});

test('together the role diagrams show every actor in every use case of the data', () => {
  const shown = new Set(roleFiles.flatMap((f) => [...pairs(parse(read(f))).inherited]));
  for (const p of expectedPairs) assert.ok(shown.has(p), `no role diagram shows ${p}`);
  for (const actor of ['Посетител', 'Служител', 'Администратор']) {
    assert.ok(roleFiles.some((f) => [...parse(read(f)).actors.values()][0] === actor), `no diagram of the role ${actor}`);
  }
});

test('include and extend are the same in every diagram that shows both use cases', () => {
  const all = useCaseFiles.map((f) => parse(read(f)));
  const rel = (d) => new Set(d.dependencies.map(([a, b, k]) => `${d.useCases.get(a).id} ${k} ${d.useCases.get(b).id}`));
  const union = new Set(all.flatMap((d) => [...rel(d)]));
  for (const [i, d] of all.entries()) {
    if (useCaseFiles[i] === '3.1-use-cases.puml') continue; // the overview shows no relations between use cases
    const ids = new Set([...d.useCases.values()].map((u) => u.id));
    for (const r of union) {
      const [a, , b] = r.split(' ');
      if (ids.has(a) && ids.has(b)) assert.ok(rel(d).has(r), `${useCaseFiles[i]} misses ${r}`);
    }
  }
});

test('the traceability diagrams show every feature, requirement and use case of the data, grouped as there', () => {
  const expected = new Map();
  for (const r of data.functional.filter((x) => x.withdrawn === undefined)) {
    for (const f of r.features) {
      const key = `${f}|${r.useCase}`;
      expected.set(key, [...(expected.get(key) ?? []), r.id]);
    }
  }
  const shown = new Map();
  const features = new Set();
  for (const f of readdirSync(dir).filter((n) => /^3\.1-traceability-.*\.puml$/.test(n))) {
    const d = parse(read(f));
    for (const { id, title } of d.useCases.values()) assert.equal(title, data.useCases[id]?.title, `${f}: ${id}`);
    for (const { kind, text } of d.boxes.values()) if (kind === 'функция') features.add(text);
    for (const [alias, box] of d.boxes) {
      if (box.kind !== 'изисквания') continue;
      const to = (k) => d.dependencies.filter(([a, , kind]) => a === alias && kind === k).map(([, b]) => b);
      const [feature] = to('trace').map((b) => d.boxes.get(b).text);
      const [uc] = to('refine').map((b) => d.useCases.get(b).id);
      assert.equal(to('trace').length, 1, `${f}: ${box.text} traces to one feature`);
      assert.equal(to('refine').length, 1, `${f}: ${box.text} refines one use case`);
      shown.set(`${feature}|${uc}`, box.text.split(/,\s*/));
    }
  }
  assert.deepEqual([...features].sort(), Object.keys(data.features).sort());
  assert.deepEqual(Object.fromEntries([...shown].sort()), Object.fromEntries([...expected].sort()));
});

test('a wrong title, an unknown actor or a foreign association is found', () => {
  const d = parse([
    'actor "Студент" as S', 'actor "Посетител" as V',
    'usecase "СУ-07 Преглед" as UC07', 'usecase "СУ-04 Конфигуриране\\nна правилата" as UC04',
    'V -- UC04',
  ].join('\n'));
  assert.deepEqual(checkUseCaseDiagram(d), [
    'unknown actor Студент',
    'СУ-07: "Преглед" instead of "Преглед, търсене и филтриране"',
    'association Посетител|СУ-04 is not in the data',
  ]);
});
