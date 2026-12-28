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

test('the mutation shards of every PR run the command of the nightly, narrowed to their classes', () => {
  const mutation = (wf) => mavenCommands(read(`.github/workflows/${wf}`)).filter((c) => /-Pmutation\b/.test(c.line));
  const nightly = mutation('nightly.yml');
  assert.equal(nightly.length, 1);
  const shards = mutation('ci.yml');
  assert.equal(shards.length, 1);
  // Only these may follow: no surefire run of its own (the backend job runs every test of the same commit), the
  // classes of the shard, and no threshold per shard because the mutation job applies it to the sum.
  assert.ok(shards[0].line.startsWith(`${nightly[0].line} `), shards[0].line);
  assert.match(
    shards[0].line.slice(nightly[0].line.length),
    /^ -Pfast -Dmaven\.test\.skip\.exec=true '-Dpit\.classes=\$\{\{ matrix\.classes \}\}' '-Dpit\.excluded=\$\{\{ matrix\.excluded \}\}' -Dpit\.mutation\.threshold=0$/,
  );
});

/** A PIT glob as a regular expression: `*` is any text, `?` one character, everything else itself. */
export function glob(pattern) {
  const body = [...pattern].map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('');
  return new RegExp(`^${body}$`);
}

/** Whether a class is mutated with these comma-separated `classes` and `excluded` globs. */
export function mutated(name, classes, excluded) {
  const any = (list) => list.split(',').some((g) => glob(g.trim()).test(name));
  return any(classes) && !any(excluded);
}

test('glob reads the patterns of PIT', () => {
  assert.ok(mutated('a.b.control.X', 'a.*.control.*', 'none'));
  assert.ok(mutated('a.b.control.X$Inner', 'a.b.control.X*', 'none'));
  assert.ok(!mutated('a.b.controlX.Y', 'a.b.control.*', 'none'), 'a dot is a dot');
  assert.ok(!mutated('a.b.control.X', 'a.b.control.*', 'a.b.control.X*'));
  assert.ok(mutated('a.c.control.X', 'a.b.*, a.c.*', 'none'), 'a comma separates globs');
});

function classes(dir, prefix) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? classes(new URL(`${e.name}/`, dir), `${prefix}${e.name}.`)
      : e.name.endsWith('.java') ? [`${prefix}${e.name.slice(0, -5)}`] : [],
  );
}

test('every control class is mutated by exactly one shard, other classes by none, and the sum waits for all shards', () => {
  const ci = read('.github/workflows/ci.yml');
  const block = ci.match(/\n  mutation-shard:\n[\s\S]*?\n {4}steps:/)[0];
  const shards = [...block.matchAll(/- \{ shard: ([\w-]+), classes: '([^']+)', excluded: '([^']+)' \}/g)].map((m) => ({ name: m[1], classes: m[2], excluded: m[3] }));
  assert.ok(shards.length > 1, 'the shards were read');
  const pom = read('timetable-app/pom.xml');
  const all = pom.match(/<pit\.classes>([^<]+)</)[1];
  const none = pom.match(/<pit\.excluded>([^<]+)</)[1];
  assert.match(pom, /<targetClasses>\$\{pit\.classes\}<\/targetClasses>/);
  assert.match(pom, /<excludedClasses>\$\{pit\.excluded\}<\/excludedClasses>/);
  const main = classes(new URL('../../timetable-app/src/main/java/', import.meta.url), '');
  const control = main.filter((c) => mutated(c, all, none));
  assert.ok(control.includes('bg.tuvarna.timetable.planning.control.TimetableService'), 'the nightly mutates the control code');
  assert.ok(!control.some((c) => !c.includes('.control.')), 'the nightly mutates only control code');
  // `$1` stands for the nested and anonymous classes, which PIT mutates as classes of their own.
  for (const c of main.flatMap((m) => [m, `${m}$1`])) {
    const by = shards.filter((s) => mutated(c, s.classes, s.excluded)).map((s) => s.name);
    assert.equal(by.length, mutated(c, all, none) ? 1 : 0, `${c} is mutated by [${by}]`);
  }
  const summed = ci.match(/mutation-score\.mjs pit-reports (\S+)/)[1].split(',');
  assert.deepEqual(summed.sort(), shards.map((s) => s.name).sort());
});

test('the backend and backend-services jobs together verify every backend module of the reactor', () => {
  const backend = [...reactor(read).keys()].filter((m) => m.startsWith('timetable-') && m !== 'timetable-it');
  const verify = mavenCommands(read('.github/workflows/ci.yml')).filter((c) => /\bverify$/.test(c.line) && !/-P/.test(c.line));
  assert.equal(verify.length, 2, 'the verify commands of backend and backend-services were found (#196)');
  const verified = verify.flatMap((c) => c.modules);
  assert.deepEqual(backend.filter((m) => !verified.includes(m)), []);
  // Only api, render and requests, which the others need, are verified twice; every other module once, by one job.
  assert.deepEqual(verified.filter((m, i) => verified.indexOf(m) !== i).sort(), ['timetable-api', 'timetable-render', 'timetable-requests']);
});

test('a release publishes the image of every backend service that compose.yaml builds', () => {
  const release = read('.github/workflows/release.yml');
  const pkg = mavenCommands(release).find((c) => /\bpackage\b/.test(c.line));
  for (const [service, module] of [['server', 'timetable-app'], ['export', 'timetable-export'], ['auth', 'timetable-auth']]) {
    assert.ok(pkg.modules.includes(module), `release packages ${module}`);
    // Either `docker compose push <services>` or `docker buildx bake -f compose.yaml ... --push <services>` (multi-platform).
    assert.match(release, new RegExp(`(compose push|bake -f compose\\.yaml[^\\n]*\\\\\\n[^\\n]*--push)[^\\n]*\\b${service}\\b`), `release pushes ${service}`);
  }
});

test('the notes of a release add the merged pull requests to the section of CHANGELOG.md (#100)', () => {
  const release = read('.github/workflows/release.yml');
  const notes = release.indexOf('node tools/release/notes.mjs');
  assert.ok(release.indexOf('node tools/release/version.mjs notes.md') < notes && notes < release.indexOf('gh release create'));
  assert.match(release, /node tools\/release\/notes\.mjs; \} >> notes\.md/);
  assert.match(release, /pull-requests: read/);
});

/** The artifact names a workflow uploads for Pages and deploys, or null when it does not publish Pages. */
export function pagesArtifacts(yaml) {
  if (!/actions\/upload-pages-artifact@/.test(yaml)) return null;
  const upload = yaml.match(/actions\/upload-pages-artifact@[^\n]*\n\s*with: \{[^}]*\bname: '([^']+)'/)?.[1] ?? 'github-pages';
  const deploy = yaml.match(/actions\/deploy-pages@[^\n]*\n\s*with: \{[^}]*\bartifact_name: '([^']+)'/)?.[1] ?? 'github-pages';
  return { upload, deploy };
}

test('pagesArtifacts reads the default name when none is given', () => {
  const yaml = '- uses: actions/upload-pages-artifact@abc\n  with: { path: dist }\n- uses: actions/deploy-pages@def\n';
  assert.deepEqual(pagesArtifacts(yaml), { upload: 'github-pages', deploy: 'github-pages' });
  assert.equal(pagesArtifacts('- uses: actions/checkout@abc\n'), null);
});

// #224: a re-run of the failed job keeps the artifact of the first attempt; a second one with the same name
// makes deploy-pages fail with "Multiple artifacts named github-pages", so every re-run failed.
test('the Pages artifact has one name per attempt, and deploy-pages deploys that name', () => {
  const pages = pagesArtifacts(read('.github/workflows/pages.yml'));
  assert.ok(pages, 'pages.yml uploads a Pages artifact');
  assert.match(pages.upload, /\$\{\{ github\.run_attempt \}\}/);
  assert.equal(pages.deploy, pages.upload);
});

/** The jobs of a workflow as `name -> text`, split at the two-space keys under `jobs:`. */
export function jobs(yaml) {
  const body = yaml.split(/^jobs:\n/m)[1] ?? '';
  return new Map([...body.matchAll(/^ {2}([\w-]+):\n([\s\S]*?)(?=^ {2}[\w-]+:\n|(?![\s\S]))/gm)].map((m) => [m[1], m[2]]));
}

/** True when a workflow runs on main or for a pull request: a push, a pull request, or a dispatch or schedule (#254). */
export function runsOnMain(yaml) {
  return /^ {2}(pull_request|push|workflow_dispatch|schedule):/m.test(yaml);
}

/** The jobs of a workflow running on main that save the Maven cache (setup-java `cache: maven`) without `verify`. */
export function savesWithoutVerify(yaml) {
  if (!runsOnMain(yaml)) return [];
  return [...jobs(yaml)].filter(([, job]) => /cache: maven/.test(job) && !mavenCommands(job).some((c) => /\bverify\b/.test(c.line))).map(([name]) => name);
}

/** The jobs of a workflow running on main that save the Maven cache without a `verify` that builds timetable-app. */
export function savesWithoutApp(yaml) {
  if (!runsOnMain(yaml)) return [];
  const builds = (job) => mavenCommands(job).some((c) => /\bverify\b/.test(c.line) && (c.modules.length === 0 || c.modules.includes('timetable-app')));
  return [...jobs(yaml)].filter(([, job]) => /cache: maven/.test(job) && !builds(job)).map(([name]) => name);
}

const workflowFiles = () => readdirSync(new URL('../../.github/workflows/', import.meta.url)).filter((f) => f.endsWith('.yml'));

// #170: the install job of server-install.yml ran `package` only and saved ~/.m2 under the key of setup-java;
// GitHub prefers the PR's entry over main's, so every mutation shard of the PR restored a cache without the spotless
// and PIT plugins, downloaded them at once and got HTTP 429. A job that saves the Maven cache must run `verify`.
// #254: a workflow started by workflow_dispatch or schedule runs on main and saves to main's cache too (agent.yml).
test('every job of a pull request, main, a dispatch or a schedule that saves the Maven cache runs verify', () => {
  for (const file of workflowFiles()) {
    for (const name of savesWithoutVerify(read(`.github/workflows/${file}`))) {
      assert.fail(`${file} job ${name} saves the Maven cache without verify`);
    }
  }
});

// #314: backend-services builds export and auth only and finishes first, so its ~/.m2 took the key of the pom hash;
// every mutation shard of the PR then fetched the dependencies of timetable-app from Central and one met HTTP 429.
test('every job of a pull request, main, a dispatch or a schedule that saves the Maven cache builds timetable-app', () => {
  for (const file of workflowFiles()) {
    for (const name of savesWithoutApp(read(`.github/workflows/${file}`))) {
      assert.fail(`${file} job ${name} saves the Maven cache without building timetable-app`);
    }
  }
});

test('savesWithoutVerify reports a dispatch or push job that saves the Maven cache without verify', () => {
  const job = (trigger, run) => `on:\n  ${trigger}:\njobs:\n  build:\n    steps:\n      - uses: actions/setup-java@x\n        with: { distribution: temurin, java-version: '21', cache: maven }\n      - run: ${run}\n`;
  assert.deepEqual(savesWithoutVerify(job('workflow_dispatch', './mvnw -B -ntp -pl timetable-app -am package')), ['build']);
  assert.deepEqual(savesWithoutVerify(job('workflow_dispatch', './mvnw -B -ntp -pl timetable-app -am verify')), []);
  assert.deepEqual(savesWithoutVerify(job('schedule', './mvnw -B -ntp package')), ['build']);
  assert.deepEqual(savesWithoutVerify(job('push', './mvnw -B -ntp package')), ['build']);
  assert.deepEqual(savesWithoutVerify(job('workflow_dispatch', './mvnw -B -ntp package').replace(', cache: maven', '')), []);
  assert.deepEqual(savesWithoutVerify(job('workflow_run', './mvnw -B -ntp package')), [], 'a workflow_run does not count');
});

test('jobs splits a workflow at its jobs', () => {
  const yaml = 'on: push\njobs:\n  a:\n    steps:\n      - run: x\n  b-c:\n    steps: []\n';
  assert.deepEqual([...jobs(yaml).keys()], ['a', 'b-c']);
  assert.match(jobs(yaml).get('a'), /run: x/);
});

// #212: the newest thesis.pdf of main is on the site. ci.yml and pages.yml build it with the same steps, a change of
// the thesis alone publishes the site again, and a thesis that cannot be built does not stop the rest of the site.
test('the site builds the thesis with the steps of ci.yml, after every change of the thesis, without depending on it', () => {
  const action = read('.github/actions/thesis/action.yml');
  assert.match(action, /node tools\/thesis\/diagrams\.mjs/);
  assert.match(action, /node tools\/thesis\/build\.mjs --pdf/);
  const ci = jobs(read('.github/workflows/ci.yml')).get('thesis');
  assert.match(ci, /uses: \.\/\.github\/actions\/thesis/);
  assert.doesNotMatch(ci, /build\.mjs/, 'ci.yml has a second description of the build');
  const pages = read('.github/workflows/pages.yml');
  const paths = pages.match(/paths: \[([^\]]*)\]/)[1];
  for (const path of ['thesis/**', 'tools/thesis/**', '.github/actions/thesis/**']) assert.ok(paths.includes(`'${path}'`), `pages.yml starts for ${path}`);
  const step = pages.match(/- name: Build the thesis\n((?: {8}.*\n)+)/)?.[1] ?? '';
  assert.match(step, /uses: \.\/\.github\/actions\/thesis/);
  assert.match(step, /continue-on-error: true/);
  assert.ok(pages.indexOf('./.github/actions/thesis') < pages.indexOf('npm run generate'), 'the page is generated after the thesis is built');
});

// #329: CodeQL reads its rules and excluded paths from a file of our own; every exclusion says why.
test('CodeQL scans every language with security-extended from its config, and every exclusion has a reason', () => {
  const workflow = read('.github/workflows/codeql.yml');
  const path = workflow.match(/config-file: \.\/(\S+)/)?.[1];
  assert.ok(path && existsSync(new URL(`../../${path}`, import.meta.url)), 'codeql.yml names an existing config-file');
  assert.match(workflow, /language: \[java-kotlin, javascript-typescript, actions\]/);
  const config = read(path);
  assert.match(config, /^queries:\n {2}- uses: security-extended$/m);
  assert.doesNotMatch(config, /security-and-quality\n/, 'SonarQube covers maintainability');
  const lines = config.split('\n');
  lines.forEach((line, i) => {
    if (!/^ {2}- '/.test(line) && !/^ {6}id:/.test(line)) return;
    const above = lines.slice(0, i).reverse().find((l) => !/^ {2}- ('|exclude:$)/.test(l));
    assert.match(above ?? '', /^\s*#/, `exclusion without a reason: ${line.trim()}`);
  });
});

// #333: every released image has a proof of origin bound to its digest and a list of contents on the release, and
// latest moves only after every proof exists. Only the publishing job may sign.
test('a release attests each image by digest and attaches its contents before latest moves, with the rights in one job', () => {
  const release = read('.github/workflows/release.yml');
  const all = jobs(release);
  const image = all.get('image');
  assert.match(release, /^permissions: \{\}$/m, 'no rights by default');
  for (const [name, job] of all) {
    const signs = /id-token: write/.test(job) || /attestations: write/.test(job);
    assert.equal(signs, name === 'image', `only the publishing job may sign, not ${name}`);
  }
  assert.match(image, /id-token: write/);
  assert.match(image, /attestations: write/);
  assert.match(all.get('version'), /if \[ -z "\$version" \]; then echo "No version yet"; exit 0; fi/);
  assert.match(image, /if: needs\.version\.outputs\.new != ''/, 'without a new version nothing is published');
  const push = image.indexOf('--push server export auth client');
  const latest = image.indexOf(':latest');
  const create = image.indexOf('gh release create');
  assert.ok(push > 0 && latest > push && create > latest, 'push, then latest, then the release');
  assert.equal(image.split(':latest').length, 2, 'latest is set in one place only');
  for (const service of ['server', 'export', 'auth', 'client']) {
    const attest = image.match(new RegExp(
      `uses: actions/attest-build-provenance@[0-9a-f]{40} # v\\S+\\n\\s+with:\\n\\s+subject-name: \\$\\{\\{ steps\\.digests\\.outputs\\.registry \\}\\}/${service}\\n` +
        `\\s+subject-digest: \\$\\{\\{ steps\\.digests\\.outputs\\.${service} \\}\\}\\n\\s+push-to-registry: true`));
    assert.ok(attest, `${service} is attested by its digest`);
    assert.ok(push < attest.index && attest.index < latest, `${service} is attested after the push and before latest moves`);
    const sbom = image.indexOf(`output-file: sbom-${service}.spdx.json`);
    assert.ok(push < sbom && sbom < latest, `the contents of ${service} are listed before latest moves`);
    assert.match(image, new RegExp(`image: \\$\\{\\{ steps\\.digests\\.outputs\\.registry \\}\\}/${service}@\\$\\{\\{ steps\\.digests\\.outputs\\.${service} \\}\\}`));
    assert.match(image.slice(create), new RegExp(`sbom-${service}\\.spdx\\.json`), `the release carries the contents of ${service}`);
    assert.match(image, new RegExp(`echo "\\$service=\\$digest" >> "\\$GITHUB_OUTPUT"`));
  }
  assert.doesNotMatch(image, /continue-on-error/, 'a failed attestation stops the release');
  assert.match(image, /id: digests/);
});

// #334, ADR 0019: Harden-Runner only records the connections of each release job. It gets no input that would hand
// StepSecurity a secret or an OIDC token (api-key, policy, use-policy-store, secure-registry, a token other than the
// job's own, which it uses only to download its agent from github.com), and it never blocks, so the release works as before.
test('every release job starts with Harden-Runner in audit mode, pinned, without secrets for its maker', () => {
  const release = read('.github/workflows/release.yml');
  const all = jobs(release);
  assert.deepEqual([...all.keys()], ['version', 'image']);
  for (const [name, job] of all) {
    const steps = job.split(/^ {4}steps:\n/m)[1] ?? '';
    const first = steps.match(/^ {6}- [\s\S]*?(?=^ {6}- |(?![\s\S]))/m)?.[0] ?? '';
    assert.match(first, /uses: step-security\/harden-runner@[0-9a-f]{40} # v2\.\d+\.\d+\n/, `${name} starts with Harden-Runner`);
    assert.match(first, /with: \{ egress-policy: audit \}/, `${name} only records`);
    assert.doesNotMatch(first, /api-key|[\s{,]policy:|use-policy-store|secure-registry|token:|secrets\.|allowed-endpoints|disable-telemetry/, name);
    assert.equal(job.split('step-security/harden-runner@').length, 2, `${name} starts Harden-Runner once`);
  }
  assert.doesNotMatch(release, /harden-runner[\s\S]*egress-policy: block/, 'nothing is blocked during the trial');
});
