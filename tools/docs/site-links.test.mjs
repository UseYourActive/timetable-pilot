import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { repositoryPages, siteLink } from '../../site/links.mjs';
import { brokenLinks } from './site-links.mjs';

const link = (href, page = 'index.md', exists = () => true) => siteLink(href, page, exists);
const MAIN = 'https://github.com/UseYourActive/timetable-pilot/blob/main';

test('README files are the pages of their folders', () => {
  assert.equal(link('agents/README.md'), 'agents/');
  assert.equal(link('../agents/README.md#epics', 'decisions/0011.md'), '../agents/#epics');
  assert.equal(link('README.md', 'agents/setup.md'), './');
  assert.equal(link('spec.md#goal'), 'spec.md#goal');
});

test('files that are no pages open on GitHub, missing ones stay broken', () => {
  assert.equal(link('../../data/a.json', 'decisions/0012.md'), `${MAIN}/data/a.json`);
  assert.equal(link('umo-analysis.txt', 'reference/README.md'), `${MAIN}/docs/reference/umo-analysis.txt`);
  assert.equal(link('example.png', 'reference/README.md'), `${MAIN}/docs/reference/example.png`);
  assert.equal(link('blueprint.md'), `${MAIN}/docs/blueprint.md`);
  assert.equal(link('lessons/ci/1-a.md'), `${MAIN}/docs/lessons/ci/1-a.md`);
  assert.equal(link('../gone.json', 'spec.md', () => false), '../gone.json');
  for (const other of ['https://example.org/README.md', '#goal', '/spec']) assert.equal(link(other), other);
});

test('inline code is not evaluated by Vue, and links are rewritten', () => {
  let rule;
  repositoryPages({ core: { ruler: { push: (_name, added) => { rule = added; } } } });
  const token = (type, attrs = {}) => ({ type, attrs, attrGet: (name) => attrs[name] ?? null, attrSet: (name, value) => { attrs[name] = value; } });
  const code = token('code_inline');
  const open = token('link_open', { href: 'agents/README.md' });
  const text = token('text');
  rule({ tokens: [{ children: null }, { children: [code, open, text] }], env: { relativePath: 'index.md' } });
  assert.deepEqual(code.attrs, { 'v-pre': '' });
  assert.deepEqual(open.attrs, { href: 'agents/' });
  assert.deepEqual(text.attrs, {});
});

test('missing pages, pictures and headings are found', () => {
  const dir = mkdtempSync(join(tmpdir(), 'site-'));
  try {
    mkdirSync(join(dir, 'agents'));
    writeFileSync(join(dir, 'agents', 'index.html'), '<h2 id="epics">x</h2><a href="/b/">home</a>');
    writeFileSync(join(dir, 'spec.html'), '');
    writeFileSync(join(dir, 'index.html'), '<a class="x" href="/b/agents/#epics">1</a><a href="/b/spec">2</a><a href="https://example.org/gone">3</a>'
      + '<a href="/b/agents/README.html">4</a><a href="/b/agents/#no">5</a><img src="/b/no.png"><a href="/data/x.json">6</a>');
    assert.deepEqual(brokenLinks(dir, '/b/').map((l) => l.split(' ')[1]), ['/b/agents/README.html', '/b/agents/#no', '/b/no.png', '/data/x.json']);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the links of the thesis page to thesis.pdf and thesis.docx are checked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'site-'));
  try {
    writeFileSync(join(dir, 'thesis.html'), '<a href="/b/thesis/thesis.pdf">thesis.pdf</a><a href="/b/thesis/thesis.docx">thesis.docx</a>');
    assert.deepEqual(brokenLinks(dir, '/b/'), ['thesis.html: /b/thesis/thesis.pdf does not exist', 'thesis.html: /b/thesis/thesis.docx does not exist']);
    mkdirSync(join(dir, 'thesis'));
    writeFileSync(join(dir, 'thesis', 'thesis.pdf'), '%PDF');
    assert.deepEqual(brokenLinks(dir, '/b/'), ['thesis.html: /b/thesis/thesis.docx does not exist']);
    writeFileSync(join(dir, 'thesis', 'thesis.docx'), 'docx');
    assert.deepEqual(brokenLinks(dir, '/b/'), []);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
