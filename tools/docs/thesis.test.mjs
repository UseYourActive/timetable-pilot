import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { thesisState } from '../thesis/check.mjs';
import { parseSection } from '../thesis/sections.mjs';
import { main, thesisPage } from './thesis.mjs';

const OUTLINE = `| Part | Pages | Figures |
| --- | ---: | ---: |
| **1 Увод** | **1** | **0** |
| **2 Анализ** | **3** | **2** |
| 2.1 Проблем | 2 | 1 |
| 2.2 Решения {x} | 1 | 1 |
`;
const words = (n) => Array.from({ length: n }, () => 'дума').join(' ');
const section = (number, body, file = `${number}.md`) => parseSection(`---\nsection: "${number}"\npages: 1\n---\n${body}\n`, file);
const FIGURE = '![Фигура](x.png){#fig:x}\n\nВиж @fig:x.';
const VERSION = { date: '2026-12-28T10:15:00+02:00', commit: '0123456789abcdef0123456789abcdef01234567' };
const ALL = [section('1', words(400)), section('2.1', `${words(800)}\n\n${FIGURE}`), section('2.2', words(10))];

test('the state comes from the check: pages, figures and written parts of the outline', () => {
  const state = thesisState({ sections: ALL.slice(1, 2), outline: OUTLINE });
  assert.deepEqual(state.parts.map((p) => [p.section, p.written, p.figures, p.plannedFigures]), [['1', false, 0, 0], ['2.1', true, 1, 1], ['2.2', false, 0, 1]]);
  assert.equal(state.minPages, 120);
  assert.ok(state.pages > 2 && state.pages < 3, String(state.pages));
});

test('all parts written: both files, date and commit, pages against 120, figures against the plan', () => {
  const page = thesisPage({ state: thesisState({ sections: ALL, outline: OUTLINE }), version: VERSION, files: ['thesis.pdf', 'thesis.docx'] });
  assert.match(page, /<a href="\/timetable-pilot\/thesis\/thesis\.pdf">thesis\.pdf<\/a>/);
  assert.match(page, /<a href="\/timetable-pilot\/thesis\/thesis\.docx">thesis\.docx<\/a>/);
  assert.match(page, /\| 2026-12-28 08:15 UTC \| \[`0123456`\]\(https:\/\/github\.com\/UseYourActive\/timetable-pilot\/commit\/0123456789abcdef/);
  assert.match(page, /about \d+\.\d of at least 120 \(planned 4\.0\)/);
  assert.match(page, /\| 1 of 2 planned \|/);
  assert.match(page, /_Every part of the outline is written\._/);
  assert.match(page, /\| 2\.1 \| Проблем \| \d+\.\d \| 2 \| 1 \| 1 \| written \|/);
  assert.match(page, /Решения &#123;x&#125;/, 'braces would run as a Vue template');
  assert.doesNotMatch(page, /missing/);
});

test('some parts missing: each part that is not written is named', () => {
  const page = thesisPage({ state: thesisState({ sections: ALL.slice(1, 2), outline: OUTLINE }), version: VERSION, files: ['thesis.pdf', 'thesis.docx'] });
  const missing = page.split('## Not written yet')[1].split('##')[0];
  assert.deepEqual(missing.trim().split('\n'), ['- 1 Увод', '- 2.2 Решения &#123;x&#125;']);
  assert.match(page, /\| 2\.2 \| Решения &#123;x&#125; \| – \| 1 \| 0 \| 1 \| \*\*not written\*\* \|/);
});

test('no PDF: the page says that the file is missing and does not link it', () => {
  const page = thesisPage({ state: thesisState({ sections: ALL, outline: OUTLINE }), version: VERSION, files: ['thesis.docx'] });
  assert.match(page, /::: warning The file is missing\n`thesis\.pdf` could not be built/);
  assert.doesNotMatch(page, /thesis\.pdf"/);
  assert.match(page, /thesis\.docx"/);
  const none = thesisPage({ state: thesisState({ sections: [], outline: OUTLINE }), version: {}, files: [] });
  assert.match(none, /The files are missing\n`thesis\.pdf` and `thesis\.docx`/);
  assert.match(none, /\| unknown \| unknown \|/);
});

test('main copies the built files to the fixed folder and leaves no stale copy behind', () => {
  const root = mkdtempSync(join(tmpdir(), 'thesis-page-'));
  const thesis = join(root, 'thesis');
  mkdirSync(join(thesis, 'chapters'), { recursive: true });
  mkdirSync(join(thesis, 'out'));
  writeFileSync(join(thesis, 'outline.md'), OUTLINE);
  writeFileSync(join(thesis, 'chapters', '2.1-x.md'), `---\nsection: "2.1"\npages: 2\n---\n${words(100)}\n`);
  writeFileSync(join(thesis, 'out', 'thesis.pdf'), '%PDF-1.7');
  writeFileSync(join(thesis, 'out', 'thesis.docx'), 'docx');
  const options = { thesis, public: join(root, 'public', 'thesis'), out: join(root, 'thesis.md'), version: VERSION };
  assert.deepEqual(main(options), ['thesis.pdf', 'thesis.docx']);
  assert.equal(readFileSync(join(root, 'public', 'thesis', 'thesis.pdf'), 'utf8'), '%PDF-1.7');
  assert.match(readFileSync(options.out, 'utf8'), /- 1 Увод\n- 2\.2 Решения/);

  rmSync(join(thesis, 'out', 'thesis.pdf'));
  assert.deepEqual(main(options), ['thesis.docx']);
  assert.equal(existsSync(join(root, 'public', 'thesis', 'thesis.pdf')), false, 'an old PDF would be shown as the new one');
  assert.match(readFileSync(options.out, 'utf8'), /The file is missing/);
});
