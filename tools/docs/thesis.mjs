// Writes docs/thesis.md, the thesis page of the site: links to the newest thesis.pdf and thesis.docx of main under
// a fixed address, the date and commit of the version, and the state of every part against thesis/outline.md.
// Run while the site is built (site/package.json "generate"), after node tools/thesis/build.mjs --pdf; the page and
// the copied files are not committed. Without a built file the page says that it is missing, and the site is built all the same.
// The numbers come from thesisState of tools/thesis/check.mjs, the same as the check of the build.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { thesisState } from '../thesis/check.mjs';
import { readSections } from '../thesis/sections.mjs';

const REPOSITORY = 'https://github.com/UseYourActive/timetable-pilot';
const BASE = '/timetable-pilot/';
/** The fixed folder of the files on the site, below the base. */
export const FOLDER = 'thesis';
export const FILES = ['thesis.pdf', 'thesis.docx'];

/** Braces as entities, because VitePress compiles each page as a Vue template; `|` would end a table cell. */
const escape = (s) => String(s).replace(/[\\|<>&{}]/g, (c) => ({ '\\': '\\\\', '|': '\\|', '<': '&lt;', '>': '&gt;', '&': '&amp;', '{': '&#123;', '}': '&#125;' })[c]);
const pages = (n) => (Math.round(n * 10) / 10).toFixed(1);
const HEAD = '# Thesis\n\nGenerated from `thesis/` of `main` by `tools/docs/thesis.mjs` every time the site is built. Do not edit.\n';

/**
 * The Markdown of the page.
 * @param state thesisState of tools/thesis/check.mjs
 * @param version `{ date, commit }` of the build, either may be null
 * @param files names of FILES that were built and are published
 */
export function thesisPage({ state, version = {}, files = [] }) {
  const link = (name, text) => `<a href="${BASE}${FOLDER}/${name}">${text}</a>`;
  const pdf = files.includes('thesis.pdf');
  const docx = files.includes('thesis.docx');
  const downloads = [
    pdf ? `- ${link('thesis.pdf', 'thesis.pdf')}: opens in the browser, always under the same address` : null,
    docx ? `- ${link('thesis.docx', 'thesis.docx')}: the Word file` : null,
  ].filter(Boolean).join('\n');
  const missing = FILES.filter((f) => !files.includes(f));
  const warning = missing.length
    ? `\n::: warning The ${missing.length === 1 ? 'file is' : 'files are'} missing\n${missing.map((f) => `\`${f}\``).join(' and ')} could not be built for this version, `
      + 'so the site has no copy this time. A new copy comes with the next build that succeeds; the reason is in the log of the '
      + `[docs site workflow](${REPOSITORY}/actions/workflows/pages.yml).\n:::\n`
    : '';
  const commit = version.commit ? `[\`${version.commit.slice(0, 7)}\`](${REPOSITORY}/commit/${version.commit})` : 'unknown';
  const date = version.date ? new Date(version.date).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'unknown';
  const planned = state.parts.reduce((sum, p) => sum + p.plannedPages, 0);
  const plannedFigures = state.parts.reduce((sum, p) => sum + p.plannedFigures, 0);
  const figures = state.parts.reduce((sum, p) => sum + p.figures, 0);
  const notWritten = state.parts.filter((p) => !p.written);
  const rows = state.parts.map((p) => `| ${p.section} | ${escape(p.title)} | ${p.written ? pages(p.pages) : '–'} | ${p.plannedPages} | ${p.figures} | ${p.plannedFigures} | ${p.written ? 'written' : '**not written**'} |`).join('\n');
  return `${HEAD}
${downloads ? `${downloads}\n` : ''}${warning}
## Version

| Date | Commit | Estimated pages | Figures |
| --- | --- | --- | --- |
| ${date} | ${commit} | about ${pages(state.pages)} of at least ${state.minPages} (planned ${pages(planned)}) | ${figures} of ${plannedFigures} planned |

The pages are estimated the way the check of the build counts them (\`tools/thesis/check.mjs\`): about 400 words per page,
plus the space of figures, tables, listings and headings. Appendices do not count.

## Not written yet

${notWritten.length ? notWritten.map((p) => `- ${p.section} ${escape(p.title)}`).join('\n') : '_Every part of the outline is written._'}

## Parts against the plan

| Part | Title | Pages | Planned | Figures | Planned | State |
| --- | --- | ---: | ---: | ---: | ---: | --- |
${rows}

The plan is the [outline](${REPOSITORY}/blob/main/thesis/outline.md); how the thesis is written is in [its README](${REPOSITORY}/blob/main/thesis/README.md).
`;
}

const git = (args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
};

/** Copies the built files to `public`, writes the page and returns the names of the published files. */
export function main({ thesis = 'thesis', built = join(thesis, 'out'), public: publicDir = join('docs', 'public', FOLDER), out = 'docs/thesis.md', version } = {}) {
  rmSync(publicDir, { recursive: true, force: true });
  const files = FILES.filter((f) => existsSync(join(built, f)));
  if (files.length) mkdirSync(publicDir, { recursive: true });
  for (const f of files) copyFileSync(join(built, f), join(publicDir, f));
  const sections = existsSync(join(thesis, 'chapters')) ? readSections(join(thesis, 'chapters')) : [];
  const state = thesisState({ sections, outline: readFileSync(join(thesis, 'outline.md'), 'utf8') });
  const v = version ?? { date: git(['log', '-1', '--format=%cI']), commit: git(['rev-parse', 'HEAD']) };
  writeFileSync(out, thesisPage({ state, version: v, files }));
  for (const f of FILES.filter((name) => !files.includes(name))) console.warn(`Thesis page without ${f}: it was not built`);
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
