import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { languagesFor } from './codeql-languages.mjs';

const ALL = ['java-kotlin', 'javascript-typescript', 'actions'];
const inPr = (...files) => languagesFor('pull_request', files);

test('a change of one language is analysed in that language only, tests included', () => {
  for (const f of ['timetable-app/src/main/java/A.java', 'timetable-app/src/test/java/ATest.java', 'x/B.kt', 'pom.xml', 'timetable-app/pom.xml']) {
    assert.deepEqual(inPr(f), ['java-kotlin'], f);
  }
  for (const f of ['tools/ci/gate.mjs', 'tools/ci/ci.test.mjs', 'a.js', 'a.cjs', 'a.jsx', 'frontend/src/a.ts', 'a.mts', 'a.cts', 'frontend/src/App.tsx',
    'frontend/index.html', 'a.htm', 'site/.vitepress/theme/A.vue']) {
    assert.deepEqual(inPr(f), ['javascript-typescript'], f);
  }
  for (const f of ['.github/workflows/ci.yml', '.github/actions/agent/action.yml', 'action.yaml']) assert.deepEqual(inPr(f), ['actions'], f);
});

test('mixed changes are analysed in each language they touch', () => {
  assert.deepEqual(inPr('a/A.java', 'frontend/src/a.ts', 'docs/spec.md'), ['java-kotlin', 'javascript-typescript']);
  assert.deepEqual(inPr('.github/workflows/ci.yml', 'tools/ci/gate.mjs'), ['javascript-typescript', 'actions']);
  assert.deepEqual(inPr('.github/workflows/ci.yml', 'pom.xml'), ['java-kotlin', 'actions']);
  assert.deepEqual(inPr('.github/workflows/ci.yml', 'pom.xml', 'a.html'), ALL);
});

test('a change of the analysis itself is tried with every language', () => {
  for (const f of ['.github/workflows/codeql.yml', '.github/codeql/codeql-config.yml', 'tools/ci/codeql-languages.mjs']) {
    assert.deepEqual(inPr(f), ALL, f);
    assert.deepEqual(inPr('docs/spec.md', f), ALL, f);
  }
});

test('unknown files, main, the weekly run and manual runs are analysed in every language', () => {
  assert.deepEqual(inPr(), ALL);
  for (const event of ['push', 'schedule', 'workflow_dispatch', undefined]) {
    assert.deepEqual(languagesFor(event, []), ALL, event);
    assert.deepEqual(languagesFor(event, ['docs/spec.md']), ALL, event);
  }
});

test('documents and other files without a language need no analysis', () => {
  assert.deepEqual(inPr('docs/spec.md', 'README.md', 'thesis/text/01.md', 'docs/a.svg'), []);
  assert.deepEqual(inPr('docs/pom.xml.md', 'docs/reaction.yml', 'data/ai-sit.json'), []);
});

test('the script writes the languages of the difference to the base as JSON, and all without a base', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codeql-languages-'));
  try {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();
    const commit = (path) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), 'x');
      git('add', '-A');
      git('commit', '-qm', path);
      return git('rev-parse', 'HEAD');
    };
    const out = join(dir, '..', `${dir.split('/').at(-1)}.out`);
    const answer = (event, base) => {
      writeFileSync(out, '');
      execFileSync(process.execPath, [fileURLToPath(new URL('./codeql-languages.mjs', import.meta.url))],
        { cwd: dir, env: { ...process.env, EVENT: event, BASE: base, GITHUB_OUTPUT: out } });
      const text = readFileSync(out, 'utf8');
      rmSync(out);
      return text;
    };
    git('init', '-q');
    const base = commit('a.mjs');
    const docs = commit('docs/a.md');
    assert.equal(answer('pull_request', base), 'languages=[]\n');
    commit('src/Седмица.java');
    assert.equal(answer('pull_request', docs), 'languages=["java-kotlin"]\n', 'also with a Bulgarian name');
    // git reports a move of an unchanged file by its new name only, unless told otherwise
    const move = (from, to) => {
      const before = git('rev-parse', 'HEAD');
      mkdirSync(dirname(join(dir, to)), { recursive: true });
      git('mv', from, to);
      git('commit', '-qm', `${from} to ${to}`);
      return before;
    };
    commit('.github/codeql/codeql-config.yml');
    assert.equal(answer('pull_request', move('.github/codeql/codeql-config.yml', 'docs/codeql-config.yml')), `languages=${JSON.stringify(ALL)}\n`, 'moved out of the analysis');
    commit('A.java');
    assert.equal(answer('pull_request', move('A.java', 'docs/A.txt')), 'languages=["java-kotlin"]\n', 'moved to a document');
    assert.equal(answer('pull_request', ''), `languages=${JSON.stringify(ALL)}\n`);
    assert.equal(answer('push', ''), `languages=${JSON.stringify(ALL)}\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
