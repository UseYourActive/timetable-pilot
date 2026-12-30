// The arc42 chapters and the LikeC4 model describe what compose.yaml really starts (ticket #22).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const ARCH = 'docs/architecture';
const C4 = 'https://useyouractive.github.io/timetable-pilot/c4/#/view/';

/** The service names of a Compose file: the keys indented by two spaces under `services:`. */
export function composeServices(yaml) {
  const block = yaml.split(/^services:\s*$/m)[1]?.split(/^\S/m)[0] ?? '';
  return [...block.matchAll(/^ {2}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]);
}

/** Service name → its Compose profiles; a service without `profiles:` starts by default and has none. */
export function composeProfiles(yaml) {
  const block = yaml.split(/^services:\s*$/m)[1]?.split(/^\S/m)[0] ?? '';
  const profiles = new Map();
  for (const part of block.split(/^(?= {2}[a-z][\w-]*:\s*$)/m)) {
    const name = part.match(/^ {2}([a-z][\w-]*):\s*$/m)?.[1];
    if (!name) continue;
    const list = part.match(/^ {4}profiles:\s*\[([^\]]*)\]/m)?.[1];
    profiles.set(name, list ? list.split(',').map((p) => p.trim()).filter(Boolean) : []);
  }
  return profiles;
}

/** Deployment nodes of the model: title → the element it is an instance of. */
export function deploymentNodes(c4) {
  const nodes = new Map();
  for (const m of c4.matchAll(/node\s+\w+\s+'([^']+)'\s*\{([^}]*)\}/g)) {
    nodes.set(m[1], m[2].match(/instanceOf\s+([\w.]+)/)?.[1]);
  }
  return nodes;
}

/** Ids of the views of the model. */
export const viewIds = (c4) => [...c4.matchAll(/^\s*(?:deployment\s+)?view\s+(\w+)/gm)].map((m) => m[1]);

/** Direct children of the system `timetable`: what the containers view shows (`timetable.*`). */
export function containers(c4) {
  const body = c4.split(/timetable = system[^{]*\{/)[1];
  const found = [];
  let depth = 1;
  for (const line of body.split('\n')) {
    const m = depth === 1 && line.match(/^\s*(\w+)\s*=\s*(container|database)\b/);
    if (m) found.push(`timetable.${m[1]}`);
    depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
    if (depth <= 0) break;
  }
  return found;
}

const services = composeServices(read('compose.yaml'));
const profiles = composeProfiles(read('compose.yaml'));
const byDefault = services.filter((service) => profiles.get(service).length === 0);
const model = read(`${ARCH}/model.c4`);

test('compose.yaml has the services of the annotation', () => {
  assert.deepEqual([...byDefault].sort(), ['auth', 'client', 'db', 'export', 'keycloak', 'keycloak-db', 'server']);
});

test('the monitoring services start only with the profile monitoring (ADR 0018)', () => {
  const optional = services.filter((service) => !byDefault.includes(service));
  assert.deepEqual([...optional].sort(), ['collector', 'db-exporter', 'grafana', 'keycloak-db-exporter', 'loki', 'prometheus', 'statistics-user', 'tempo']);
  for (const service of optional) assert.deepEqual(profiles.get(service), ['monitoring'], `${service} has other profiles`);
});

test('composeProfiles reads inline profile lists and treats services without them as default', () => {
  const yaml = 'services:\n  a:\n    image: x\n  b:\n    profiles: [one, two]\n    image: y\nvolumes:\n  v:\n';
  assert.deepEqual([...composeProfiles(yaml)], [['a', []], ['b', ['one', 'two']]]);
});

test('every Compose service is a deployment node of the model and a container of the containers view', () => {
  const nodes = deploymentNodes(model);
  const shown = containers(model);
  assert.match(model, /view containers of timetable \{[^}]*include[^}]*timetable\.\*/);
  for (const service of services) {
    assert.ok(nodes.has(service), `${service} is no deployment node in model.c4`);
    assert.ok(shown.includes(nodes.get(service)), `${service} is an instance of ${nodes.get(service)}, which is no container`);
  }
  assert.equal(nodes.size, services.length, 'model.c4 has deployment nodes that compose.yaml does not start');
});

for (const chapter of ['05-building-blocks.md', '07-deployment.md']) {
  test(`${chapter} names every Compose service in its table and diagram`, () => {
    const text = read(`${ARCH}/${chapter}`);
    const mermaid = text.match(/```mermaid([\s\S]*?)```/)?.[1] ?? '';
    for (const service of services) {
      assert.ok(text.includes(`| \`${service}\` |`), `${chapter}: no table row for ${service}`);
      assert.ok(new RegExp(`\\b${service}\\[|\\b${service.replace(/-(\w)/g, (_, c) => c.toUpperCase())}\\[|\\[\\(${service}\\b`).test(mermaid), `${chapter}: ${service} is not in the diagram`);
    }
  });
}

const CHAPTERS = ['03-context.md', '05-building-blocks.md', '06-runtime.md', '07-deployment.md', '08-concepts.md'];

test('the context, building-block, runtime, deployment and cross-cutting chapters each link a LikeC4 view or show a Mermaid diagram', () => {
  for (const chapter of CHAPTERS) {
    const text = read(`${ARCH}/${chapter}`);
    const linksView = [...text.matchAll(/\]\(([^)\s]+)\)/g)].some(([, href]) => href.startsWith(C4));
    assert.ok(linksView || text.includes('```mermaid'), `${chapter} has no diagram`);
  }
});

test('every linked LikeC4 view exists in the model', () => {
  const views = viewIds(model);
  for (const chapter of [...CHAPTERS, 'README.md']) {
    for (const [, id] of read(`${ARCH}/${chapter}`).matchAll(/c4\/#\/view\/(\w+)\//g)) {
      assert.ok(views.includes(id), `${chapter} links the view ${id}, which model.c4 does not have`);
    }
  }
});

test('every relative link of the chapters points to a file', () => {
  for (const chapter of [...CHAPTERS, 'README.md', '01-goals.md', '02-constraints.md', '04-solution-strategy.md', '11-risks.md', '12-glossary.md']) {
    for (const [, href] of read(`${ARCH}/${chapter}`).matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/.test(href)) continue;
      assert.ok(existsSync(join(ROOT, ARCH, href)), `${chapter}: ${href} does not exist`);
    }
  }
});

test('the class names of the building-block tables exist in the code', () => {
  const text = read(`${ARCH}/05-building-blocks.md`).split('## Level 2')[1];
  const names = new Set([...text.matchAll(/`([A-Z][A-Za-z]+)`/g)].map((m) => m[1]));
  names.delete('ArchitectureTest');
  const sources = ['timetable-app', 'timetable-export', 'timetable-auth', 'timetable-render', 'timetable-requests']
    .flatMap((module) => readdirRecursive(join(ROOT, module, 'src/main/java')));
  for (const name of names) assert.ok(sources.some((f) => f.endsWith(`/${name}.java`)), `${name} is in no module`);
});

function readdirRecursive(folder) {
  return existsSync(folder)
    ? readdirSync(folder, { recursive: true }).map((f) => `/${String(f).replaceAll('\\', '/')}`)
    : [];
}
