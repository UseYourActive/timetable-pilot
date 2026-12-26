// Checks the Maven commands of the workflows against the reactor (#139): a module list that
// misses a module another listed module depends on fails with "Could not find artifact".
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const WORKFLOWS = ['ci.yml', 'nightly.yml', 'release.yml'];

/** Every `./mvnw ...` line of a workflow, with its `-pl` list. */
export function mavenCommands(yaml) {
  return [...yaml.matchAll(/\.\/mvnw ([^\n]*)/g)].map((m) => {
    const pl = m[1].match(/-pl (\S+)/);
    return { line: m[1].trim(), modules: pl ? pl[1].split(',') : [] };
  });
}

/** The reactor modules of the root pom and the reactor modules each one depends on. */
export function reactor(read) {
  const modules = [...read('pom.xml').matchAll(/<module>([^<]+)<\/module>/g)].map((m) => m[1]);
  const deps = new Map();
  for (const m of modules) {
    let pom;
    try {
      pom = read(`${m}/pom.xml`);
    } catch {
      continue; // a module outside Maven's file layout, such as the frontend wrapper
    }
    const body = pom.replace(/<parent>[\s\S]*?<\/parent>/, '');
    const own = body.match(/<artifactId>([^<]+)<\/artifactId>/)?.[1];
    const used = [...body.matchAll(/<dependency>[\s\S]*?<artifactId>([^<]+)<\/artifactId>[\s\S]*?<\/dependency>/g)]
      .map((d) => d[1])
      .filter((a) => a !== own && modules.includes(a));
    deps.set(m, used);
  }
  return deps;
}

/** The modules a `-pl` list needs but does not name. */
export function missing(list, deps) {
  return list.flatMap((m) => (deps.get(m) ?? []).filter((d) => !list.includes(d)).map((d) => `${m} needs ${d}`));
}

test('missing names a dependency that the list leaves out', () => {
  const deps = new Map([['app', ['api', 'render']], ['api', []], ['render', []]]);
  assert.deepEqual(missing(['api', 'app'], deps), ['app needs render']);
  assert.deepEqual(missing(['api', 'render', 'app'], deps), []);
});

test('every -pl list without -am names the reactor modules its modules depend on', () => {
  const deps = reactor(read);
  assert.ok(deps.get('timetable-app')?.includes('timetable-api'), 'the reactor was read');
  for (const wf of WORKFLOWS) {
    for (const cmd of mavenCommands(read(`.github/workflows/${wf}`))) {
      if (!cmd.modules.length || /(^|\s)-am(\s|$)/.test(cmd.line)) continue;
      assert.deepEqual(missing(cmd.modules, deps), [], `${wf}: ./mvnw ${cmd.line}`);
    }
  }
});

test('the mutation shards of every PR run the command of the nightly, narrowed to one component', () => {
  const mutation = (wf) => mavenCommands(read(`.github/workflows/${wf}`)).filter((c) => /-Pmutation\b/.test(c.line));
  const nightly = mutation('nightly.yml');
  assert.equal(nightly.length, 1);
  const shards = mutation('ci.yml');
  assert.equal(shards.length, 1);
  // Only these may follow: no surefire run of its own (the backend job runs every test of the same commit), one
  // component, and no threshold per shard because the mutation job applies it to the sum.
  assert.equal(shards[0].line, `${nightly[0].line} -Pfast -Dmaven.test.skip.exec=true -Dpit.component=\${{ matrix.component }} -Dpit.mutation.threshold=0`);
});

test('the mutation shards cover every component with control code, and the sum waits for all of them', () => {
  const ci = read('.github/workflows/ci.yml');
  const matrix = ci.match(/mutation-shard:[\s\S]*?component: \[([^\]]+)\]/)[1].split(',').map((x) => x.trim());
  const base = new URL('../../timetable-app/src/main/java/bg/tuvarna/timetable/', import.meta.url);
  const components = readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/control`, base)))
    .map((d) => d.name);
  assert.ok(components.includes('planning'), 'the components were read');
  assert.deepEqual([...matrix].sort(), components.sort());
  const summed = ci.match(/mutation-score\.mjs pit-reports (\S+)/)[1].split(',');
  assert.deepEqual(summed.sort(), [...matrix].sort());
  assert.match(read('timetable-app/pom.xml'), /<param>bg\.tuvarna\.timetable\.\$\{pit\.component\}\.control\.\*<\/param>/);
  assert.match(read('timetable-app/pom.xml'), /<pit\.component>\*<\/pit\.component>/, 'the nightly mutates every component');
});

test('the backend job verifies every backend module of the reactor', () => {
  const backend = [...reactor(read).keys()].filter((m) => m.startsWith('timetable-') && m !== 'timetable-it');
  const verify = mavenCommands(read('.github/workflows/ci.yml')).find((c) => /\bverify$/.test(c.line) && !/-P/.test(c.line));
  assert.ok(verify, 'the backend verify command was found');
  assert.deepEqual(backend.filter((m) => !verify.modules.includes(m)), []);
});

test('a release publishes the image of every backend service that compose.yaml builds', () => {
  const release = read('.github/workflows/release.yml');
  const pkg = mavenCommands(release).find((c) => /\bpackage\b/.test(c.line));
  for (const [service, module] of [['server', 'timetable-app'], ['export', 'timetable-export'], ['auth', 'timetable-auth']]) {
    assert.ok(pkg.modules.includes(module), `release packages ${module}`);
    assert.match(release, new RegExp(`compose push [^\\n]*\\b${service}\\b`), `release pushes ${service}`);
  }
});
