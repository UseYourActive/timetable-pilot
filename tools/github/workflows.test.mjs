// Checks the Maven commands of the workflows against the reactor (#139): a module list that
// misses a module another listed module depends on fails with "Could not find artifact".
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { languagesFor } from '../ci/codeql-languages.mjs';
import { CODEQL_LANGUAGES } from '../orchestrator/decide.mjs';
import { stripComments } from '../thesis/check.mjs';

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

/** The run command of the ci.yml step that builds the modules of the images, found by its name. */
const imageBuild = (yaml) => yaml.match(/- name: Build the modules of the images[^\n]*\n\s+run: ([^\n]*)/)?.[1] ?? '';

/** What is wrong with the Maven command of the README, compared with the build of the images in ci.yml (#514). */
export function readmeBuildProblems(readme, ci) {
  const wanted = mavenCommands(imageBuild(ci))[0]?.modules ?? [];
  if (!wanted.length) return ['ci.yml has no step that builds the modules of the images'];
  const commands = mavenCommands(readme).filter((c) => c.modules.length);
  if (!commands.length) return ['README.md has no ./mvnw command with a module list'];
  return commands.flatMap(({ modules }) => [
    ...wanted.filter((m) => !modules.includes(m)).map((m) => `README.md misses ${m}`),
    ...modules.filter((m) => !wanted.includes(m)).map((m) => `README.md names ${m}, ci.yml does not`),
  ]);
}

test('readmeBuildProblems names a missing module, one too many and a missing command', () => {
  const ci = (list) => `      - name: Build the modules of the images (verify)\n        run: ./mvnw -B -pl ${list} verify\n      - run: ./mvnw -pl other verify\n`;
  const readme = (list) => `\`\`\`sh\n./mvnw -pl ${list} package -DskipTests\n\`\`\`\n`;
  assert.deepEqual(readmeBuildProblems(readme('b,a'), ci('a,b')), [], 'the order does not matter');
  assert.deepEqual(readmeBuildProblems(readme('a'), ci('a,b')), ['README.md misses b']);
  assert.deepEqual(readmeBuildProblems(readme('a,b,c'), ci('a,b')), ['README.md names c, ci.yml does not']);
  assert.deepEqual(readmeBuildProblems('docker compose up\n', ci('a,b')), ['README.md has no ./mvnw command with a module list']);
  assert.deepEqual(readmeBuildProblems(readme('a'), '- run: ./mvnw -pl a verify\n'), ['ci.yml has no step that builds the modules of the images']);
});

test('the Maven command of the README builds the modules ci.yml builds for the images', () => {
  assert.deepEqual(readmeBuildProblems(read('README.md'), read('.github/workflows/ci.yml')), []);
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

// #1014: without the property the JUnit listener of Quarkus loads the classes again for every single test.
test('the test JVMs of PIT keep the class loader of Quarkus out, and run no Quarkus test that would need it', () => {
  const pom = stripComments(read('timetable-app/pom.xml'));
  const pit = pom.match(/<artifactId>pitest-maven<\/artifactId>[\s\S]*?<\/plugin>/)[0];
  assert.match(pit, /<jvmArg>-Dprod\.mode\.tests=true<\/jvmArg>/);
  assert.match(pit, /<excludedGroups>\s*<param>component<\/param>/);
  const dir = new URL('../../timetable-app/src/test/java/', import.meta.url);
  const quarkus = classes(dir, '').map((name) => [name, readFileSync(new URL(`${name.replaceAll('.', '/')}.java`, dir), 'utf8')])
    .filter(([, text]) => /^\s*@Quarkus\w*Test\b/m.test(text));
  assert.ok(quarkus.length > 10, 'the Quarkus tests were found');
  assert.deepEqual(quarkus.filter(([, text]) => !/^@Tag\("component"\)/m.test(text)).map(([name]) => name), [], 'Quarkus tests without the tag component');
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

/** What is wrong with the way a workflow deploys to Pages (#917); empty when a failed first try is repeated and the second decides. */
export function pagesRetryProblems(yaml) {
  const steps = yaml.split(/^ {6}(?=- )/m).slice(1).map((step) => step.replace(/^ *#.*\n?/gm, ''));
  const deploys = steps.filter((step) => /uses: actions\/deploy-pages@/.test(step));
  if (deploys.length !== 2) return [`${deploys.length} deploy-pages steps instead of 2`];
  const [first, second] = deploys;
  const [from, to] = deploys.map((step) => steps.indexOf(step));
  const id = first.match(/\bid: (\S+)/)?.[1];
  const onFailure = `if: steps.${id}.outcome == 'failure'`;
  const artifact = (step) => step.match(/artifact_name: '([^']+)'/)?.[1];
  const problems = [];
  if (!/continue-on-error: true/.test(first)) problems.push('a failed first try ends the job');
  if (/continue-on-error/.test(second)) problems.push('a failed second try does not fail the job');
  if (!second.includes(onFailure)) problems.push('the second try does not depend on the outcome of the first');
  if (artifact(first) !== artifact(second)) problems.push('the tries deploy different artifacts');
  if (!steps.slice(from + 1, to).some((step) => step.includes(onFailure) && /run: sleep \d{2,}/.test(step))) problems.push('no wait between the tries');
  return problems;
}

// #917: deploy-pages lists the artifacts of the run once, 0.3 to 0.5 s after the upload. GitHub did not list the new one
// yet in both attempts of run 52602588003 and in run 52275766761, so a run failed although its site was built.
test('the site is deployed a second time after a wait when the first try fails, and that try decides', () => {
  const yaml = read('.github/workflows/pages.yml');
  assert.deepEqual(pagesRetryProblems(yaml), []);
  assert.match(yaml, /url: '\$\{\{ steps\.again\.outputs\.page_url \|\| steps\.deploy\.outputs\.page_url \}\}'/);
  const without = (text) => {
    assert.ok(yaml.includes(text), text);
    return pagesRetryProblems(yaml.replace(text, ''));
  };
  assert.deepEqual(without('        continue-on-error: true\n        uses: actions/deploy-pages'), ['1 deploy-pages steps instead of 2']);
  assert.deepEqual(pagesRetryProblems(yaml.replace('continue-on-error: true\n        uses: actions/deploy-pages', 'uses: actions/deploy-pages')), ['a failed first try ends the job']);
  assert.deepEqual(pagesRetryProblems(yaml.replace('- id: again\n', '- id: again\n        continue-on-error: true\n')), ['a failed second try does not fail the job']);
  assert.deepEqual(without('        run: sleep 60\n'), ['no wait between the tries']);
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

/** The step of a job that runs the SonarQube scanner: its text and its command on one line; null without one. */
function sonarStep(job = '') {
  const text = job.split(/^ {6}(?=- )/m).find((step) => /^ +(?:run: )?\.\/mvnw .*sonar-maven-plugin/m.test(step));
  if (!text) return null;
  const command = text.slice(text.indexOf('./mvnw')).split(/\s+/).filter(Boolean);
  const property = (name) => {
    const at = text.match(new RegExp(`-D${name.replaceAll('.', '\\.')}=(\\$\\{\\{.*?\\}\\}|\\S+)`));
    return at?.[1];
  };
  return {
    text, property,
    modules: command[command.indexOf('-pl') + 1],
    scanner: command.find((word) => word.includes('sonar-maven-plugin')),
  };
}

/** What is wrong with the job sonar-github of ci.yml (#638): its scan against the one of backend, and its connections. */
export function sonarGithubProblems(yaml) {
  const all = jobs(yaml);
  const full = sonarStep(all.get('backend'));
  const small = sonarStep(all.get('sonar-github'));
  if (!full || !small) return [`no analysis in ${full ? 'sonar-github' : 'backend'}`];
  const problems = [];
  if (small.property('sonar.qualitygate.wait') !== 'true' || /continue-on-error/.test(all.get('sonar-github'))) problems.push('does not wait for the quality gate');
  if (small.modules !== '.') problems.push(`analyses ${small.modules}, not the root project alone`);
  if (small.scanner !== full.scanner) problems.push('another scanner');
  for (const name of ['sonar.organization', 'sonar.projectKey', 'sonar.host.url']) {
    if (!full.property(name) || small.property(name) !== full.property(name)) problems.push(`another ${name}`);
  }
  if (!/^ {4}needs: changes\n {4}if: needs\.changes\.outputs\.sonar-github == 'true'$/m.test(all.get('sonar-github'))) problems.push('does not read its choice');
  if (!/^ {6}sonar-github: \$\{\{ steps\.choose\.outputs\.sonar-github \}\}$/m.test(all.get('changes'))) problems.push('changes has no output');
  const needs = all.get('ci-ok').match(/^ {4}needs: \[([^\]]*)\]/m)[1].split(',').map((name) => name.trim());
  if (!needs.includes('sonar-github')) problems.push('ci-ok does not need it');
  return problems;
}

test('the small SonarQube analysis waits for the gate of the same project as backend, and ci-ok waits for it (#638)', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.deepEqual(sonarGithubProblems(ci), []);
  const job = jobs(ci).get('sonar-github');
  /** The problems after a change of the job sonar-github alone. */
  const after = (from, to) => {
    assert.ok(job.includes(from), from);
    return sonarGithubProblems(ci.replace(job, () => job.replace(from, () => to)));
  };
  assert.deepEqual(after(' -Dsonar.qualitygate.wait=true', ''), ['does not wait for the quality gate']);
  assert.deepEqual(after('qualitygate.wait=true', 'qualitygate.wait=false'), ['does not wait for the quality gate']);
  assert.deepEqual(after("        if: env.SONAR_TOKEN != ''\n", '        continue-on-error: true\n'), ['does not wait for the quality gate']);
  assert.deepEqual(after('sonar-maven-plugin:5.9.0.7382', 'sonar-maven-plugin:5.8.0.1'), ['another scanner']);
  assert.deepEqual(after('vars.SONAR_ORGANIZATION', 'vars.OTHER'), ['another sonar.organization']);
  assert.deepEqual(after('vars.SONAR_PROJECT_KEY', 'vars.OTHER'), ['another sonar.projectKey']);
  assert.deepEqual(after('https://sonarcloud.io', 'https://example.org'), ['another sonar.host.url']);
  assert.deepEqual(after('-pl . ', '-pl .,frontend '), ['analyses .,frontend, not the root project alone']);
  assert.equal(after('-pl . ', '').length, 1, 'without -pl it is every module');
  assert.deepEqual(after("    if: needs.changes.outputs.sonar-github == 'true'\n", ''), ['does not read its choice']);
  assert.deepEqual(sonarGithubProblems(ci.replace(', sonar-github]', ']')), ['ci-ok does not need it']);
  assert.deepEqual(sonarGithubProblems(ci.replace(/^ {6}sonar-github: .*\n/m, '')), ['changes has no output']);
});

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

// #977: GitHub finds a cache only when key and version fit, and the version is a hash over the text of the path. Seven
// steps wrote `~/.m2/repository`, setup-java saves `/home/runner/.m2/repository`: they never found the entry of main.
const MAVEN_CACHE_PREFIX = 'setup-java-${{ runner.os }}-x64-maven-';
const MAVEN_CACHE_KEY = `${MAVEN_CACHE_PREFIX}\${{ hashFiles('**/pom.xml', 'tools/ci/maven-plugins.sh') }}`;

/** The steps `actions/cache/restore` of a workflow, each as its text without comment lines. */
function restoreSteps(yaml) {
  const code = yaml.replace(/^ *#.*\n/gm, '');
  return [...jobs(code).values()].flatMap((job) => job.split(/^ {6}(?=- )/m)).filter((step) => /uses: actions\/cache\/restore@/.test(step));
}

/** The steps that restore the Maven cache under the key of setup-java, and what keeps them from finding its entry. */
export function mavenRestores(yaml) {
  return restoreSteps(yaml).filter((step) => /\bkey: *['"]?setup-java-/.test(step)).map((step) => {
    const value = (name) => step.match(new RegExp(`^ +${name}: (.*)$`, 'm'))?.[1].trim();
    const problems = [];
    if (value('path') !== '/home/runner/.m2/repository') problems.push(`path ${value('path')}`);
    if (value('key') !== MAVEN_CACHE_KEY) problems.push(`key ${value('key')}`);
    if (value('restore-keys') !== MAVEN_CACHE_PREFIX) problems.push(`restore-keys ${value('restore-keys')}`);
    return problems;
  });
}

/** The steps of a workflow that restore a Maven cache in any way: a cache action for ~/.m2, or setup-java with `cache: maven`. */
export function mavenCacheSteps(yaml) {
  const code = yaml.replace(/^ *#.*\n/gm, '');
  return [...jobs(code)].flatMap(([name, job]) => job.split(/^ {6}(?=- )/m)
    .filter((step) => (/uses: actions\/cache(\/restore)?@/.test(step) && /\.m2\b|setup-java-/.test(step)) || /\bcache: *['"]?maven\b/.test(step))
    .map(() => name));
}

test('every step that only restores the Maven cache has the path and the key of the jobs that save it (#977)', () => {
  const found = workflowFiles().flatMap((file) => mavenRestores(read(`.github/workflows/${file}`)).map((problems) => ({ file, problems })));
  assert.deepEqual(found.filter(({ problems }) => problems.length), []);
  assert.ok(found.length >= 6, `only ${found.length} steps found: are they written in another way?`);
  // The files of the key are those of the jobs that save, so a file added there is missed here.
  const saved = [...read('.github/workflows/ci.yml').matchAll(/^ +cache-dependency-path: \|\n((?: {12}\S.*\n)+)/gm)];
  assert.ok(saved.length >= 3, 'backend, container and mutation-shard were found');
  for (const [, files] of saved) {
    const list = files.trim().split(/\s*\n\s*/).map((file) => `'${file}'`).join(', ');
    assert.equal(`${MAVEN_CACHE_PREFIX}\${{ hashFiles(${list}) }}`, MAVEN_CACHE_KEY);
  }
});

test('mavenRestores reports a path with ~, a key from the pom files alone and missing restore-keys (#977)', () => {
  const step = (path, key, rest = `          restore-keys: ${MAVEN_CACHE_PREFIX}\n`) =>
    `on: push\njobs:\n  build:\n    steps:\n      - uses: actions/checkout@x\n      # Restore only.\n      - uses: actions/cache/restore@x # v6\n        with:\n          path: ${path}\n          key: ${key}\n${rest}      - run: ./mvnw package\n`;
  const right = '/home/runner/.m2/repository';
  const pomOnly = `${MAVEN_CACHE_PREFIX}\${{ hashFiles('**/pom.xml') }}`;
  assert.deepEqual(mavenRestores(step(right, MAVEN_CACHE_KEY)), [[]]);
  assert.deepEqual(mavenRestores(step('~/.m2/repository', MAVEN_CACHE_KEY)), [['path ~/.m2/repository']]);
  assert.deepEqual(mavenRestores(step(right, pomOnly)), [[`key ${pomOnly}`]]);
  assert.deepEqual(mavenRestores(step(right, MAVEN_CACHE_KEY, '')), [['restore-keys undefined']]);
  assert.deepEqual(mavenRestores(step('tools/thesis/.cache', "plantuml-${{ hashFiles('tools/thesis/diagrams.mjs') }}", '')), [], 'another cache');
});

test('the release restores no Maven cache, so no file of another build gets into a signed image (#977)', () => {
  const release = read('.github/workflows/release.yml');
  assert.deepEqual(mavenCacheSteps(release), []);
  const withStep = (step) => mavenCacheSteps(release.replace(/^ {6}- run: \.\/mvnw /m, (run) => `${step}${run}`));
  assert.deepEqual(withStep('      - uses: actions/cache/restore@x\n        with:\n          path: ~/.m2/repository\n          key: a\n'), ['image']);
  assert.deepEqual(withStep('      - uses: actions/cache@x\n        with: { path: /home/runner/.m2/repository, key: a }\n'), ['image']);
  assert.deepEqual(withStep("      - uses: actions/setup-java@x\n        with: { distribution: temurin, java-version: '21', cache: maven }\n"), ['image']);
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
  // #622: a first job chooses the languages of a PR; main and the weekly run still analyse these three
  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    assert.deepEqual(languagesFor(event, ['docs/spec.md']), ['java-kotlin', 'javascript-typescript', 'actions'], event);
  }
  assert.match(workflow, /^ {2}push:\n {4}branches: \[main\]\n {2}schedule:\n {4}- cron: .*\n {2}workflow_dispatch:$/m);
  const { languages, analyse } = Object.fromEntries(jobs(workflow));
  assert.match(languages, /^ {4}name: codeql \(languages\)$/m, 'the name that gateState waits for');
  assert.ok(languages.includes(`name: ${CODEQL_LANGUAGES}\n`));
  assert.doesNotMatch(languages, /^ {4}if:/m, 'it always runs');
  assert.match(languages, /EVENT: \$\{\{ github\.event_name \}\}\n +BASE: \$\{\{ github\.event\.pull_request\.base\.sha \}\}\n +run: node tools\/ci\/codeql-languages\.mjs/);
  assert.match(languages, /fetch-depth: 0/, 'the base of the PR is needed for the difference');
  assert.match(analyse, /^ {4}needs: languages$/m);
  assert.match(analyse, /^ {4}if: needs\.languages\.outputs\.languages != '\[\]'$/m, 'an empty choice skips the matrix');
  assert.match(analyse, /language: \$\{\{ fromJSON\(needs\.languages\.outputs\.languages\) \}\}/);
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

/** What is wrong with the Maven commands of a workflow that publishes: each must ask only the repositories we chose (#856). */
export function transitiveRepositoryProblems(yaml) {
  // An option in a comment or in the next command of the same line does not count.
  const commands = mavenCommands(yaml.replace(/(^|\s)#.*|&&|;/gm, '\n'));
  if (!commands.length) return ['no ./mvnw command found'];
  return commands
    .filter((c) => !c.line.split(/\s+/).includes('--ignore-transitive-repositories'))
    .map((c) => `without --ignore-transitive-repositories: ./mvnw ${c.line}`);
}

test('transitiveRepositoryProblems reports a Maven command without the option, and a workflow without a Maven command', () => {
  const step = (run) => `    steps:\n      - run: ${run}\n`;
  const good = './mvnw -B --ignore-transitive-repositories package';
  assert.deepEqual(transitiveRepositoryProblems(step(good)), []);
  const without = ['without --ignore-transitive-repositories: ./mvnw -B package'];
  assert.deepEqual(transitiveRepositoryProblems(step('./mvnw -B package')), without);
  assert.deepEqual(transitiveRepositoryProblems(step(good) + step('./mvnw -B package')), without, 'every command counts');
  assert.deepEqual(transitiveRepositoryProblems(step(`./mvnw -B package && ${good}`)), without, 'each command of a line counts');
  assert.deepEqual(transitiveRepositoryProblems(step('./mvnw -B package # --ignore-transitive-repositories')), without);
  assert.deepEqual(transitiveRepositoryProblems(step('docker buildx bake')), ['no ./mvnw command found']);
  assert.deepEqual(transitiveRepositoryProblems(`      # ${good}\n`), ['no ./mvnw command found'], 'a comment builds nothing');
});

// #856, ADR 0019: POMs of dependencies declare repositories that we never chose; without the option a file that Maven
// Central lacks could come from one of them into a signed image.
test('every Maven command of a release ignores the repositories that dependencies declare', () => {
  assert.deepEqual(transitiveRepositoryProblems(read('.github/workflows/release.yml')), []);
});

// #332: a moved tag or branch could change what a workflow runs without a change in this repository, so every action
// and reused workflow from elsewhere is pinned by a full commit, with the version (or branch) in a comment for people.
/** The `uses:` references of a workflow or action file that are not pinned by a commit with a comment naming its version. */
export function unpinned(yaml) {
  return [...yaml.matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)]
    .map((m) => [m[1].replace(/^['"]|['"]$/g, ''), m[2]])
    .filter(([ref]) => !ref.startsWith('./'))
    .filter(([ref, rest]) => (ref.startsWith('docker://') ? !/@sha256:[0-9a-f]{64}$/.test(ref) : !/@[0-9a-f]{40}$/.test(ref) || !/^\s+# \S/.test(rest)))
    .map(([ref]) => ref);
}

const WORKFLOW_DIR = new URL('../../.github/workflows/', import.meta.url);
const ACTION_DIR = new URL('../../.github/actions/', import.meta.url);
const allWorkflows = () => readdirSync(WORKFLOW_DIR).filter((f) => /\.ya?ml$/.test(f));

test('unpinned finds tags, branches, short hashes and pins without a version comment', () => {
  const sha = 'a'.repeat(40);
  const yaml = [
    `      - uses: actions/checkout@${sha} # v7.0.1`,
    '      - uses: ./.github/actions/thesis',
    '      - uses: actions/checkout@v7',
    '        uses: org/x@main',
    `      - uses: org/y@${sha.slice(0, 12)} # v1`,
    `      - uses: org/z@${sha}`,
    `      - uses: docker://alpine@sha256:${'b'.repeat(64)}`,
    '      - uses: docker://alpine:3',
  ].join('\n');
  assert.deepEqual(unpinned(yaml), ['actions/checkout@v7', 'org/x@main', 'org/y@aaaaaaaaaaaa', `org/z@${sha}`, 'docker://alpine:3']);
});

test('every action and reused workflow is pinned by a full commit with its version in a comment (trivy-action: a commit of master)', () => {
  const files = [
    ...allWorkflows().map((f) => `.github/workflows/${f}`),
    ...readdirSync(ACTION_DIR).map((d) => `.github/actions/${d}/action.yml`).filter((f) => existsSync(new URL(`../../${f}`, import.meta.url))),
  ];
  assert.ok(files.length > 20, 'the workflows were read');
  for (const f of files) assert.deepEqual(unpinned(read(f)), [], f);
});

test('every workflow sets its rights at the top, so no job gets the default rights of the repository', () => {
  for (const f of allWorkflows()) assert.match(read(`.github/workflows/${f}`), /^permissions:(?: \{\}|\n {2}[\w-]+: (?:read|write|none)\b)/m, f);
});

test('Scorecard runs weekly on main with read rights and the upload of its results only, and publishes nothing', () => {
  const yaml = read('.github/workflows/scorecard.yml');
  assert.match(yaml, /^ {2}schedule:\n {4}- cron: '[\d ]+\* \* \d'$/m, 'weekly');
  assert.match(yaml, /^permissions: \{\}$/m);
  const job = jobs(yaml).get('analyse');
  assert.match(job, /if: github\.ref == 'refs\/heads\/main'/);
  const rights = job.match(/ {4}permissions:\n((?: {6}.*\n)+)/)[1].trim().split('\n').map((l) => l.replace(/#.*/, '').trim());
  assert.deepEqual(rights.sort(), ['actions: read', 'contents: read', 'security-events: write']);
  assert.match(job, /publish_results: false/);
  assert.match(job, /uses: ossf\/scorecard-action@[0-9a-f]{40} /);
  assert.match(job, /uses: github\/codeql-action\/upload-sarif@[0-9a-f]{40} /);
});

test('every PR gets the dependency review against main and zizmor, and zizmor must stop the trial workflow', () => {
  const ci = jobs(read('.github/workflows/ci.yml'));
  const security = ci.get('security');
  assert.match(security, / {4}permissions:\n {6}contents: read\b[^\n]*\n {4}steps:/, 'the security job may only read');
  const review = security.slice(security.indexOf('dependency-review-action') - 200);
  assert.match(review, /if: github\.event_name == 'pull_request'/);
  const config = read(review.match(/config-file: \.\/(\S+)/)[1]);
  assert.match(config, /^fail-on-severity: high$/m);
  assert.match(config, /^allow-licenses:$/m);
  assert.doesNotMatch(config, /^ {2}- (?:A?GPL-\d\.\d(?:-only|-or-later)?|SSPL-1\.0)$/m, 'no strong copyleft without an exception');
  const tools = ci.get('tools');
  assert.match(tools, /uses: zizmorcore\/zizmor-action@[0-9a-f]{40} # v[\d.]+\n {8}with:\n(?: {10}.*\n)*? {10}min-severity: medium\n(?: {10}.*\n)*? {10}advanced-security: false/);
  const fixture = 'tools/github/fixtures/unsafe-pr-title.yml';
  assert.match(read(fixture), /run: .*\$\{\{ github\.event\.pull_request\.title \}\}/, 'the trial puts the PR title into a shell command');
  assert.match(tools, new RegExp(`if docker run [^\\n]*ghcr\\.io/zizmorcore/zizmor:[\\d.]+@sha256:[0-9a-f]{64}[\\s\\S]*?${fixture.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}; then\\n[^\\n]*exit 1`));
});

test('every finding accepted in the zizmor config has its reason above it', () => {
  const lines = read('.github/zizmor.yml').split('\n');
  const rules = lines.map((l, i) => [l, i]).filter(([l]) => /^ {2}[\w-]+:$/.test(l));
  assert.deepEqual(rules.map(([rule]) => rule.trim()), ['dangerous-triggers:'], 'the accepted rules were read, and there is no other');
  for (const [rule, i] of rules) assert.match(lines[i - 1], /^ {2}# \S/, `${rule.trim()} has a reason`);
});

// #465, OpenSSF Scorecard TokenPermissionsID (checks/raw/permissions.go of ossf/scorecard): a write right of GITHUB_TOKEN
// on statuses, checks, security-events, deployments, contents, packages or actions is a finding, at the top of a
// workflow or on a job, as is write-all. On a job only, Scorecard accepts security-events in a workflow that uploads
// SARIF, packages in one that publishes packages and contents in one of its known release tools. A job that must write
// takes a narrow token of the agent App instead (permission-<name> inputs), whose rights Scorecard does not count.
const OF_INTEREST = ['statuses', 'checks', 'security-events', 'deployments', 'contents', 'packages', 'actions'];
const SARIF = /uses: (?:github\/codeql-action\/(?:analyze|upload-sarif)|ossf\/scorecard-action|haskell-actions\/hlint-scan|zizmorcore\/zizmor-action)@/;
const PACKAGES = /uses: docker\/(?:login-action|build-push-action)@|docker (?:buildx bake[^\n]*--push|push)\b|npm publish|mvn[^\n]*deploy/;
const RELEASES = /uses: (?:relekang\/python-semantic-release|goreleaser\/goreleaser-action|peaceiris\/actions-gh-pages|slsa-framework\/slsa-github-generator\/)|(?:npx|pnpm|yarn)[^\n]*semantic-release|mvn[^\n]*release:prepare/;

/** The write rights of GITHUB_TOKEN in a workflow that Scorecard reports, as `<line> <top|job> <name>`. */
export function tokenWrites(yaml) {
  const ignored = new Set([
    ...(SARIF.test(yaml) ? ['security-events'] : []),
    ...(PACKAGES.test(yaml) ? ['packages'] : []),
    ...(RELEASES.test(yaml) ? ['contents'] : []),
  ]);
  const lines = yaml.split('\n');
  const found = [];
  lines.forEach((line, i) => {
    const block = line.match(/^( *)permissions:\s*(\S.*?)?\s*(?:#.*)?$/);
    if (!block || line.trimStart().startsWith('#')) return;
    const level = block[1].length === 0 ? 'top' : 'job';
    const report = (name, at) => {
      if (name === 'write-all' || (OF_INTEREST.includes(name) && !(level === 'job' && ignored.has(name)))) found.push(`${at} ${level} ${name}`);
    };
    if (block[2] === 'write-all') return report('write-all', i + 1);
    if (block[2]) {
      for (const m of block[2].matchAll(/([\w-]+):\s*write\b/g)) report(m[1], i + 1);
      return;
    }
    for (let j = i + 1; j < lines.length; j++) {
      const entry = lines[j].match(/^( *)([\w-]+):\s*(\w[\w-]*)/);
      if (!entry || entry[1].length <= block[1].length) break;
      if (entry[3] === 'write') report(entry[2], j + 1);
    }
  });
  return found;
}

/** Workflows that only the owner may change (tools/guard/guard.mjs), each with the ticket that repairs it there. */
const TOKEN_WRITES_OF_THE_OWNER = { 'gate-guard.yml': ['12 top statuses'] };

test('tokenWrites reports the write rights of GITHUB_TOKEN that Scorecard reports, and only those', () => {
  // The jobs of first-failure.yml and caches.yml and the top of gate-guard.yml and codeql.yml before #465
  assert.deepEqual(tokenWrites('permissions: {}\njobs:\n  watch:\n    permissions:\n      actions: write\n    steps: []\n'), ['5 job actions']);
  assert.deepEqual(tokenWrites('permissions:\n  contents: read\n  pull-requests: read\n  statuses: write\njobs:\n'), ['4 top statuses']);
  assert.deepEqual(tokenWrites('permissions:\n  security-events: write\njobs:\n  a:\n    steps:\n      - uses: github/codeql-action/analyze@x\n'), ['2 top security-events']);
  assert.deepEqual(tokenWrites('permissions:\n  contents: write # notes\n  issues: write\n  pull-requests: write\n'), ['2 top contents']);
  assert.deepEqual(tokenWrites('permissions: write-all\n'), ['1 top write-all']);
  assert.deepEqual(tokenWrites('permissions: { actions: write, contents: read }\n'), ['1 top actions']);
  // On a job, Scorecard accepts what the kind of workflow needs
  const sarif = 'permissions: {}\njobs:\n  a:\n    permissions:\n      security-events: write\n    steps:\n      - uses: github/codeql-action/analyze@x\n';
  assert.deepEqual(tokenWrites(sarif), []);
  const image = 'jobs:\n  a:\n    permissions:\n      packages: write\n      contents: write\n    steps:\n      - uses: docker/login-action@x\n';
  assert.deepEqual(tokenWrites(image), ['5 job contents']);
  // Rights of an App token and comments are no rights of GITHUB_TOKEN
  assert.deepEqual(tokenWrites('jobs:\n  a:\n    permissions:\n      contents: read\n    steps:\n      - with:\n          permission-actions: write\n'), []);
  assert.deepEqual(tokenWrites('    # permissions:\n    #   actions: write\n'), []);
});

test('no workflow gives GITHUB_TOKEN a write right that Scorecard reports (TokenPermissionsID)', () => {
  const files = allWorkflows();
  assert.ok(files.length > 20, 'the workflows were read');
  for (const f of files) assert.deepEqual(tokenWrites(read(`.github/workflows/${f}`)), TOKEN_WRITES_OF_THE_OWNER[f] ?? [], f);
});

test('the agents use the newest model without naming a version, and a failed download does not stop them', () => {
  const action = read('.github/actions/agent/action.yml');
  assert.match(action, /--model \$\{\{ inputs\.model \|\| '[a-z]+' \}\}/, 'a name without a number');
  assert.match(action, /install-newest\.sh[\s\S]*" latest /);
  assert.match(action, /path_to_\w+: \$\{\{ steps\.newest\.outputs\.program \}\}/, 'empty when the download failed');
  const step = action.slice(action.indexOf('- id: newest'), action.indexOf('- id: run'));
  assert.doesNotMatch(step, /exit 1/);
});

/** The curl commands of a file that follow redirects, but may leave HTTPS on the way. */
export function insecureDownloads(text) {
  return text.replace(/\\\r?\n\s*/g, ' ').split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .flatMap((line) => line.split(/&&|\|\||[;|]/))
    .filter((command) => /\bcurl\s/.test(command) && /\s(?:-[a-zA-Z]*L[a-zA-Z]*|--location(?:-trusted)?)(?=\s|$)/.test(command))
    .filter((command) => !/\s--proto[ =](['"]?)=https\1(?=\s|$)/.test(command))
    .map((command) => command.trim());
}

// SonarQube (githubactions:S6506) looked at these files only after the merge, and then main was red for everybody (#601).
// Since #638 the job sonar-github judges them in the PR; this check also covers a PR without the token.
test('a download that follows redirects never leaves HTTPS', () => {
  const files = readdirSync(new URL('../../.github/', import.meta.url), { recursive: true })
    .map((f) => `.github/${f.replaceAll('\\', '/')}`).filter((f) => /\.(?:ya?ml|sh)$/.test(f));
  for (const known of ['.github/actions/agent/action.yml', '.github/workflows/ci.yml', '.github/scripts/caddy-ports-free.sh']) {
    assert.ok(files.includes(known), known);
  }
  assert.match(read('.github/actions/agent/action.yml'), /curl -fsSL --proto '=https' /);
  for (const file of files) assert.deepEqual(insecureDownloads(read(file)), [], file);
});

test('the check of the downloads finds the line that made main red, in every spelling', () => {
  const found = (text) => insecureDownloads(text).length;
  assert.equal(found('if curl -fsSL --max-time 30 https://example.org/install.sh -o "$installer" \\\n  && timeout 120 bash "$installer"'), 1);
  assert.equal(found('curl -fsS \\\n  --location https://example.org/a'), 1);
  assert.equal(found("curl -L https://example.org/a && curl -L --proto '=https' https://example.org/b"), 1);
  assert.equal(found("curl -fsSL \\\n  --proto '=https' https://example.org/a"), 0);
  assert.equal(found('curl -fsSk https://localhost/q/health/ready'), 0, 'follows no redirect');
  assert.equal(found('# curl -L https://example.org/a'), 0, 'a comment');
});

/** The repository scripts that a text of the shell names, as [path, text]; `from` is the folder of a script that names others. */
function scriptsIn(text, load, from = '') {
  const found = new Map();
  for (const [name] of text.matchAll(/[\w./-]+\.(?:sh|mjs|js)\b/g)) {
    // `.control/tools/x.sh` and `/opt/timetable/current/deploy/x.sh` are copies of tools/x.sh and deploy/x.sh
    const parts = name.split('/').filter((part) => part && part !== '.' && part !== '..');
    const paths = [...parts.map((_, i) => parts.slice(i).join('/')), `${from}${parts.at(-1)}`];
    const path = paths.find((p) => p.includes('/') && load(p) !== null);
    if (path) found.set(path, load(path));
  }
  return [...found];
}

const withoutComments = (text, mark) => text.split('\n').map((line) => line.replace(mark, '')).join('\n');
const SHELL_COMMENT = /(^|\s)#.*$/;
const shellLoop = (text) => text.match(/(?:^|[\s;(])(?:while|until|for)\s[\s\S]*\bdone\b/)?.[0] ?? '';
const asksGitHub = (text) => /\bgh"?\s+[a-z]|\$\{?gh\b|\$\{?GH\b|api\.github\.com|GITHUB_API_URL|github\.api_url|\bgit\s+(?:ls-remote|fetch)\b/.test(text);
const watches = (text) => /\bgh"?\s+run\s+watch\b|\bgh"?\s+pr\s+checks\b[^\n]*--watch\b/.test(text);

/** Whether a script, or a shell script that it calls, asks GitHub and sleeps in a loop. */
function scriptWaits([path, source], load, seen = new Set()) {
  if (seen.has(path)) return false;
  seen.add(path);
  if (!path.endsWith('.sh')) {
    const text = withoutComments(source, /(^|\s)(?:\/\/|\/?\*).*$/);
    const loops = [...text.matchAll(/^([ \t]*)(?:for|while|do)\b[^\n]*\{\n[\s\S]*?^\1\}/gm)].map((m) => m[0]);
    return /\/gh\.mjs'|api\.github\.com|GITHUB_API_URL|['"]gh['"]/.test(text) && loops.some((l) => /\bsetTimeout\(|\bsleep\(/.test(l));
  }
  const text = withoutComments(source, SHELL_COMMENT);
  const dir = path.replace(/[^/]*$/, '');
  // Each loop for itself, with the functions of the script that it calls: another part may ask GitHub once
  const loops = [...text.matchAll(/^([ \t]*)(?:while|until|for)\s(?:[^\n]*\bdone\b|[\s\S]*?^\1done\b)/gm)].map((m) => m[0]);
  const functions = [...text.matchAll(/^([\w-]+)\(\) *[{(](?:[^\n]*[})]$|[\s\S]*?^[})])/gm)];
  const waits = loops.some((loop) => {
    const all = [loop, ...functions.filter(([, name]) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(loop)).map((m) => m[0])].join('\n');
    return /\bsleep\s/.test(all) && (asksGitHub(all) || scriptsIn(all, load, dir).some(([, t]) => asksGitHub(withoutComments(t, SHELL_COMMENT))));
  });
  return waits || watches(text) || scriptsIn(text, load, dir).some((s) => scriptWaits(s, load, seen));
}

const loadScript = (path) => (existsSync(new URL(`../../${path}`, import.meta.url)) ? read(path) : null);

/**
 * The steps of a workflow or action that wait for GitHub (#624): a loop with `sleep` that calls GitHub, or a command of
 * gh that watches, in the step itself or in a repository script that it calls. `load` gives the text of a script or null.
 * It reads the text only: a pause hidden in another module of JavaScript is not seen.
 * Named by `name`, else by `id`, else by a `run` of one line, else by the first line.
 */
export function waitingSteps(yaml, load = loadScript) {
  const code = withoutComments(yaml, SHELL_COMMENT);
  return code.split(/^ {4,6}- (?=[\w-]+:)/m).slice(1).filter((step) => {
    const loop = shellLoop(step);
    const asks = asksGitHub(loop) || scriptsIn(loop, load).some(([, text]) => asksGitHub(withoutComments(text, SHELL_COMMENT)));
    return (asks && /\bsleep\s/.test(loop)) || watches(step) || scriptsIn(step, load).some((script) => scriptWaits(script, load));
  }).map((step) => (step.match(/^\s*name: *(.+)$/m) ?? step.match(/^\s*id: *(.+)$/m) ?? step.match(/^\s*(run: *[^|>\s].*)$/m) ?? step.match(/^(.*)$/m))[1].trim());
}

/** Steps that may ask GitHub in a loop, as `<file>: <step>`, each with its reason. A job that only waits is none. */
const MAY_WAIT = {
  'workflows/pulse.yml: Next pulse': 'waits only after a refused start, until the requests of the hour are renewed; giving up would stop the automation',
  'workflows/ci.yml: Client coverage of the client-tests jobs and build of the backend-services job are uploaded (#196)': 'the job does its own checks first; its Sonar step needs the files of four jobs that are usually finished by then',
  'workflows/agent.yml: Tell the agent about checks that fail while it works': 'runs in the background next to the model, which works meanwhile (out of scope of #624)',
  "workflows/agent.yml: Rehearse the plan's limit": 'runs in the background next to the model, only in a rehearsal started by hand',
  'workflows/orchestrator.yml: run: node tools/orchestrator/run.mjs': 'seconds after its own request, at most 30, until GitHub lists the started run or can merge; without it work would start twice',
  'workflows/ticket-upkeep.yml: run: node tools/orchestrator/epics.mjs': 'epics.mjs pauses half a second between its own changes, because GitHub limits rapid ones; it waits for no run',
};

test('waitingSteps finds a step that asks GitHub in a loop with sleep, and no other loop', () => {
  const step = (...run) => ['jobs:', '  watch:', '    steps:', '      - name: Look', '        run: |', ...run.map((l) => `          ${l}`), '      - run: echo end', ''].join('\n');
  // The loop of first-failure.yml before #624, with the loop over the runs inside
  assert.deepEqual(waitingSteps(step('while sleep 45; do # often', '  runs=$(gh api "repos/x/actions/runs") || continue', '  for run in $runs; do', '    echo "$run"', '  done', 'done')), ['Look']);
  assert.deepEqual(waitingSteps(step('for i in 1 2; do', '  for j in a b; do echo $j; done', '  sleep 20', '  gh run view 1', 'done')), ['Look'], 'after an inner loop');
  assert.deepEqual(waitingSteps(step('until curl -fsS "$GITHUB_API_URL/repos/x" | grep -q done; do sleep 5; done')), ['Look'], 'without gh');
  assert.deepEqual(waitingSteps(step('gh run watch 12')), ['Look']);
  assert.deepEqual(waitingSteps('runs:\n  steps:\n    - id: wait\n      run: while sleep 9; do gh api x; done\n'), ['wait'], 'an action');
  assert.deepEqual(waitingSteps(step('for i in 1 2; do curl -fsS https://localhost/ready && break; sleep 5; done')), [], 'waits for its own server');
  assert.deepEqual(waitingSteps(step('for pr in 1 2; do gh pr view $pr; done')), [], 'does not wait');
  assert.deepEqual(waitingSteps(step('sleep 25', 'gh api x')), [], 'no loop');
  assert.deepEqual(waitingSteps(step('# while sleep 5; do gh api x; done', 'echo a')), [], 'a comment');
});

test('waitingSteps looks into the scripts that a step calls', () => {
  const scripts = {
    'tools/ci/wait.sh': 'gh="${GH:-gh}"\nlisted() { "$gh" api x | grep -q y; }\nuntil listed; do\n  sleep "$wait"\ndone\n',
    'tools/ci/outer.sh': '"$(dirname "$0")/wait.sh" a\n',
    'tools/ci/look.sh': '"$gh" api x\n',
    'tools/ci/apart.sh': 'gh api x\nfor i in 1 2; do\n  curl -fsS localhost && break\n  sleep 1\ndone\n',
    'tools/ci/server.sh': '# gh api x\nuntil curl -fsS localhost; do sleep 1; done\n',
    'tools/ci/watch.mjs': "import { api } from './gh.mjs';\nfor (;;) {\n  await api('x');\n  await new Promise((r) => setTimeout(r, 9));\n}\n",
    'tools/ci/once.mjs': "import { api } from './gh.mjs';\nawait new Promise((r) => setTimeout(r, 9));\nfor (const x of y) {\n  await api(x);\n}\n",
  };
  const waits = (run) => waitingSteps(`jobs:\n  a:\n    steps:\n      - name: Look\n        run: ${run}\n`, (path) => scripts[path] ?? null).length === 1;
  assert.ok(waits('tools/ci/wait.sh a b'));
  assert.ok(waits('nohup bash .control/tools/ci/wait.sh a &'), 'from another checkout');
  assert.ok(waits('tools/ci/outer.sh'), 'a script that calls the script');
  assert.ok(waits('until tools/ci/look.sh; do sleep 5; done'), 'the loop in the step, the question in the script');
  assert.ok(waits('node tools/ci/watch.mjs'));
  assert.ok(!waits('tools/ci/look.sh'), 'asks once');
  assert.ok(!waits('tools/ci/apart.sh'), 'the loop itself asks only its own server');
  assert.ok(!waits('tools/ci/server.sh'), 'waits for its own server');
  assert.ok(!waits('node tools/ci/once.mjs'), 'sleeps outside the loop');
  assert.ok(!waits('tools/ci/gone.sh'), 'no script of the repository');
  assert.deepEqual(waitingSteps('jobs:\n  a:\n    steps:\n      - run: tools/ci/wait-artifact.sh a b\n'), ['run: tools/ci/wait-artifact.sh a b'], 'the real script');
});

test('no workflow keeps a machine to wait for other runs, except with a reason (#624)', () => {
  const actions = readdirSync(ACTION_DIR, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.ya?ml$/.test(f));
  const files = [...allWorkflows().map((f) => `workflows/${f}`), ...actions.map((f) => `actions/${f}`)];
  assert.ok(files.length > 20, 'the workflows were read');
  assert.ok(!files.includes('workflows/first-failure.yml'));
  const found = files.flatMap((f) => waitingSteps(read(`.github/${f}`)).map((step) => `${f}: ${step}`));
  assert.deepEqual(found.sort(), Object.keys(MAY_WAIT).sort());
  for (const [step, reason] of Object.entries(MAY_WAIT)) assert.ok(reason.length > 20, step);
});

// #456: without a permission-<name> input a token of the agent App carries every right of the installation, so a bug or
// an injected instruction could push, start workflows or merge. docs/agents/setup.md lists the rights of each token.
const APP_RIGHTS = ['actions', 'checks', 'contents', 'issues', 'pull-requests', 'statuses', 'workflows'];

/**
 * The steps of a workflow that create a token of the agent App: `id`, and `rights` as `{ name: level }` from the
 * `permission-<name>` inputs. An input without a value does not count, because the action ignores it.
 */
export function appTokens(yaml) {
  const lines = withoutComments(yaml, SHELL_COMMENT).split('\n');
  const indent = (line) => line.match(/^ */)[0].length;
  return lines.flatMap((line, i) => {
    if (!/^\s*(?:- )?uses:\s*['"]?actions\/create-github-app-token@/.test(line)) return [];
    let from = i;
    while (!/^\s*- /.test(lines[from])) from--;
    let to = i + 1;
    while (to < lines.length && (!lines[to].trim() || indent(lines[to]) > indent(lines[from]))) to++;
    const step = lines.slice(from, to).join('\n');
    const inputs = [...step.matchAll(/(?:^\s*|[{,]\s*)permission-([\w-]+):[ \t]*(\$\{\{.*?\}\}|[^\s,}]+)/gm)]
      .map((m) => [m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]).filter(([, level]) => level);
    return [{ id: step.match(/^\s*(?:- )?id:\s*(\S+)/m)?.[1] ?? '', rights: Object.fromEntries(inputs) }];
  });
}

/** The files whose findings of a rule .github/zizmor.yml accepts. */
export function accepted(config, rule) {
  const block = config.split(new RegExp(`^ {2}${rule}:\\n`, 'm'))[1]?.split(/^ {0,2}\S/m)[0] ?? '';
  return [...block.matchAll(/^ +- ([\w.-]+)/gm)].map((m) => m[1]);
}

const isWide = (token) => Object.keys(token.rights).length === 0;
const tokensByFile = () => new Map(allWorkflows().map((f) => [f, appTokens(read(`.github/workflows/${f}`))]).filter(([, tokens]) => tokens.length));

test('appTokens reads the rights of a narrow step and none of a wide one', () => {
  const yaml = [
    'jobs:',
    '  a:',
    '    steps:',
    '      - uses: actions/create-github-app-token@x # v3',
    '        id: narrow',
    '        with:',
    '          app-id: 1',
    '          # permission-contents: write',
    '          permission-issues: write # comments',
    "          permission-actions: ${{ inputs.x == 'y' && 'write' || 'read' }}",
    '      - name: Wide',
    '        id: wide',
    '        uses: actions/create-github-app-token@x',
    '        with:',
    '          permission-issues:',
    "          permission-checks: ''",
    '          app-id: 1',
    '      - run: echo "permission-contents: write"',
    '      - uses: actions/create-github-app-token@x',
    '        with: { app-id: 1, permission-contents: read }',
    '',
  ].join('\n');
  const tokens = appTokens(yaml);
  assert.deepEqual(tokens, [
    { id: 'narrow', rights: { issues: 'write', actions: "${{ inputs.x == 'y' && 'write' || 'read' }}" } },
    { id: 'wide', rights: {} },
    { id: '', rights: { contents: 'read' } },
  ]);
  assert.deepEqual(tokens.map(isWide), [false, true, false]);
});

test('accepted reads the files of one rule only', () => {
  const config = 'rules:\n  a:\n    ignore:\n      - one.yml\n  # why\n  b:\n    ignore:\n      - two.yml\n      - three.yml\n';
  assert.deepEqual(accepted(config, 'a'), ['one.yml']);
  assert.deepEqual(accepted(config, 'b'), ['two.yml', 'three.yml']);
  assert.deepEqual(accepted(config, 'c'), []);
});

test('zizmor.yml has no github-app rule, which means that no file may have a wide token (#457)', () => {
  const config = read('.github/zizmor.yml');
  assert.doesNotMatch(config, /github-app/);
  assert.deepEqual(accepted(config, 'github-app'), []);
  assert.deepEqual(accepted(config, 'dangerous-triggers'), ['gate-guard.yml', 'orchestrator.yml', 'unreliable-tests.yml'], 'the other rule is still read');
});

test('every token of the agent App is narrow, in every workflow', () => {
  const files = tokensByFile();
  assert.ok(files.size > 10, 'the token steps were read');
  const wide = [...files].filter(([, tokens]) => tokens.some(isWide)).map(([f]) => f);
  assert.deepEqual(wide, []);
});

test('no token asks for a right that the agent App does not have', () => {
  for (const [file, tokens] of tokensByFile()) {
    for (const { id, rights } of tokens) {
      for (const [name, level] of Object.entries(rights)) {
        const at = `${file} ${id}: permission-${name}: ${level}`;
        assert.ok(APP_RIGHTS.includes(name), at);
        assert.match(level, /^(?:read|write|\$\{\{.*\}\})$/, at);
        if (name === 'checks') assert.equal(level, 'read', at);
      }
    }
  }
});

test('held-updates may only write issues, and dependency-analysis says why it may change workflows', () => {
  assert.deepEqual(tokensByFile().get('held-updates.yml').map((t) => t.rights), [{ issues: 'write' }]);
  assert.match(read('.github/workflows/dependency-analysis.yml'), /permission-workflows: write # Dependabot PRs of github-actions change workflow files/);
});

test('the tokens of the orchestrator and the agent job have exactly the rights that their scripts use (#457)', () => {
  const files = tokensByFile();
  const rights = (file, id) => files.get(file).find((t) => t.id === id).rights;
  assert.deepEqual(rights('orchestrator.yml', 'app'), {
    actions: 'write', checks: 'read', contents: 'write', issues: 'write', 'pull-requests': 'write', statuses: 'read', workflows: 'write',
  });
  // prepare.mjs only reads issues and PRs; branch.sh and checkpoint.sh fetch and push
  assert.deepEqual(rights('agent.yml', 'app'), { contents: 'write', issues: 'read', 'pull-requests': 'read', workflows: 'write' });
  assert.deepEqual(rights('agent.yml', 'last'), {
    actions: 'write', contents: 'write', issues: 'write', 'pull-requests': 'write', statuses: 'write', workflows: 'write',
  });
});

test('the table in docs/agents/setup.md lists the rights of every token and the call that needs each write right', () => {
  const section = read('docs/agents/setup.md').split('## Rights of the App token per workflow\n')[1].split('\n## ')[0];
  const rows = section.split('\n').filter((l) => l.startsWith('| `')).map((l) => l.split('|').slice(1, -1).map((cell) => cell.trim()));
  // A level that depends on the run is listed as the highest one
  const level = (value) => (/\bwrite\b/.test(value) ? 'write' : 'read');
  const rightsOf = (token) => Object.entries(token.rights).map(([name, value]) => `${name}: ${level(value)}`).sort().join(', ');
  const real = [...tokensByFile()].flatMap(([file, tokens]) => tokens.map((t) => `\`${file}\` \`${t.id}\` ${rightsOf(t)}`));
  assert.deepEqual(rows.map((row) => row.slice(0, 3).join(' ')).sort(), real.sort());
  for (const [file, , rights, calls] of rows) {
    const reasons = calls.split('; ');
    for (const [, name] of rights.matchAll(/([\w-]+): write/g)) {
      assert.ok(reasons.some((r) => r.startsWith(`${name}: `) && r.includes('`')), `${file} names the call for ${name}`);
    }
  }
});

/**
 * What lets a slow Ubuntu mirror or a hanging download cancel a job that needs the browser (#836).
 * @param {string} browser the npm script `e2e:browser`
 * @param {Record<string, string>} files workflows and actions, by name
 */
export function browserProblems(browser, files) {
  const problems = browser.includes('--with-deps') ? ['package.json: e2e:browser installs system packages (--with-deps)'] : [];
  for (const [file, source] of Object.entries(files)) {
    const yaml = withoutComments(source, SHELL_COMMENT);
    if (yaml.includes('--with-deps')) problems.push(`${file}: uses --with-deps`);
    if (yaml.includes('e2e:browser:deps')) problems.push(`${file}: calls e2e:browser:deps`);
    const install = /npm run e2e:browser(?![\w:-])/;
    if (!/^jobs:/m.test(yaml)) {
      // The steps of a composite action cannot have a time limit
      if (install.test(yaml)) problems.push(`${file}: installs the browser in an action, where a step has no timeout-minutes`);
      continue;
    }
    for (const [name, job] of jobs(yaml)) {
      const at = `${file} ${name}`;
      const jobLimit = Number(job.match(/^ {4}timeout-minutes: (\d+)\s*$/m)?.[1] ?? 360); // the default of GitHub
      for (const step of job.split(/^ {6}- /m).slice(1).filter((s) => install.test(s))) {
        const limit = Number(step.match(/^(?: {8})?timeout-minutes: (\d+)\s*$/m)?.[1]);
        if (!limit) problems.push(`${at}: the browser step has no timeout-minutes`);
        else if (limit >= jobLimit) problems.push(`${at}: the browser step may take ${limit} min, the job ${jobLimit}`);
        if (!/^(?: {8})?run: npm run e2e:browser\s*$/m.test(step)) problems.push(`${at}: the browser step does something else as well`);
      }
    }
  }
  return problems;
}

test('browserProblems finds system packages, a missing or too long time limit and a shared step', () => {
  const plain = 'playwright install chromium';
  const step = (run, limit) => `      - name: Browser\n${limit ? `        timeout-minutes: ${limit}\n` : ''}        run: ${run}\n`;
  const workflow = (steps, limit = '    timeout-minutes: 15\n') => `jobs:\n  ui:\n${limit}    steps:\n      - run: npm ci\n${steps}      - run: npm run e2e:client\n`;
  const found = (yaml, script = plain) => browserProblems(script, { 'x.yml': yaml });
  const good = workflow(step('npm run e2e:browser', 5));
  assert.deepEqual(found(good), []);
  assert.deepEqual(found(workflow(`      # never --with-deps\n${step('npm run e2e:browser', 5)}`)), [], 'a comment may name it');
  assert.deepEqual(found(good, 'playwright install --with-deps chromium'), ['package.json: e2e:browser installs system packages (--with-deps)']);
  assert.deepEqual(found(workflow(step('npm run e2e:browser:deps', 5))), ['x.yml: calls e2e:browser:deps']);
  assert.deepEqual(found(workflow(step('npm exec -- playwright install --with-deps chromium', 5))), ['x.yml: uses --with-deps']);
  assert.deepEqual(found(workflow(step('npm run e2e:browser'))), ['x.yml ui: the browser step has no timeout-minutes']);
  assert.deepEqual(found(workflow('      - run: npm run e2e:browser\n')), ['x.yml ui: the browser step has no timeout-minutes']);
  assert.deepEqual(found(workflow(step('npm run e2e:browser', 15))), ['x.yml ui: the browser step may take 15 min, the job 15']);
  assert.deepEqual(found(workflow(step('npm run e2e:browser', 400), '')), ['x.yml ui: the browser step may take 400 min, the job 360']);
  assert.deepEqual(found(workflow(step('npm ci && npm run e2e:browser', 5))), ['x.yml ui: the browser step does something else as well']);
  const action = 'runs:\n  using: composite\n  steps:\n    - run: npm run e2e:browser\n';
  assert.deepEqual(found(action), ['x.yml: installs the browser in an action, where a step has no timeout-minutes']);
});

test('the browser jobs of CI get Chromium without apt-get, in a step that ends before its job (#836)', () => {
  const { scripts } = JSON.parse(read('frontend/package.json'));
  const files = Object.fromEntries([
    ...allWorkflows().map((f) => [f, read(`.github/workflows/${f}`)]),
    ...readdirSync(ACTION_DIR).map((d) => [`actions/${d}`, read(`.github/actions/${d}/action.yml`)]),
  ]);
  assert.deepEqual(browserProblems(scripts['e2e:browser'], files), []);
  assert.equal(scripts['e2e:browser:deps'], 'playwright install --with-deps chromium');
  const withBrowser = [...jobs(files['ci.yml'])].filter(([, job]) => /run: npm run e2e:browser$/m.test(job)).map(([name]) => name);
  assert.deepEqual(withBrowser.sort(), ['client-pages', 'design', 'e2e', 'ui-speed']);
});

test('the design job starts no stack without its browser, and its crash report names the browser step (#836)', () => {
  const steps = jobs(read('.github/workflows/ci.yml')).get('design').split(/^ {6}- /m);
  const step = (text) => steps.find((s) => s.includes(text)) ?? '';
  assert.match(step('run: npm run e2e:browser'), /^ {8}id: browser$/m);
  assert.match(step('run: node tools/e2e/stack.mjs\n'), /^ {8}if: .*&& steps\.browser\.outcome == 'success'/m);
  assert.match(step('--crash'), /WHY: .*browser \$\{\{ steps\.browser\.outcome \}\}/);
});
