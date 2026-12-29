// The lessons learned: one file each in docs/lessons/<group>/, so that two PRs with a new lesson never conflict (#621).
// Usage: node tools/docs/lessons.mjs          prints the headings with their files, by group and newest first
//        node tools/docs/lessons.mjs --page   writes docs/all-lessons.md, the page of the site (site/package.json
//                                             "generate"); it is not committed, for a list would conflict again
// lessons.test.mjs checks the form of every lesson.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DIR = 'docs/lessons';
/** How to add a lesson; it holds no lesson itself. */
export const INTRO = 'docs/lessons.md';
export const PAGE = 'docs/all-lessons.md';
export const MAX_LINES = 5;
/** The folders of the groups with their names, in the order they are shown. */
export const GROUPS = {
  agents: 'Agents and automation',
  ci: 'CI and outside services',
  data: 'Data and domain',
  planning: 'Planning',
  application: 'Application',
  thesis: 'Thesis',
  documentation: 'Documentation',
  windows: 'Working on Windows',
};

const PATH = /^docs\/lessons\/([^/]+)\/(?:\d+-)?[a-z][a-z0-9-]*\.md$/;

/** One lesson: its group, date, heading (null when missing), the text below and the lines of it that are not empty. */
export function parse(path, content) {
  const [, front = '', rest] = /^(?:---\n([\s\S]*?)\n---\n)?([\s\S]*)$/.exec(content.replaceAll('\r\n', '\n'));
  const [, heading = null, text] = /^\s*(?:# +(\S[^\n]*)(?:\n|$))?([\s\S]*)$/.exec(rest);
  return {
    path,
    group: path.split('/').at(-2),
    date: /^date: *(\d{4}-\d{2}-\d{2}) *$/m.exec(front)?.[1] ?? null,
    heading: heading?.trim() ?? null,
    text: text.trim(),
    lines: text.split('\n').filter((l) => l.trim()),
  };
}

/** Every file below docs/lessons, so that a misplaced one is found too. */
export function readLessons(root = '.') {
  if (!existsSync(join(root, DIR))) return [];
  return readdirSync(join(root, DIR), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => parse(file.slice(join(root, DIR).length - DIR.length).replaceAll('\\', '/'), readFileSync(file, 'utf8')));
}

const issue = (lesson) => Number(/^\d+(?=-)/.exec(basename(lesson.path))?.[0] ?? 0);

/** The groups that have lessons, each newest first: by date, then by issue number, then by name. */
export function byGroup(lessons) {
  return Object.entries(GROUPS).map(([group, name]) => ({
    name,
    lessons: lessons.filter((l) => l.group === group).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')
      || issue(b) - issue(a) || a.path.localeCompare(b.path)),
  })).filter((g) => g.lessons.length);
}

const withoutLinks = (heading) => heading.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');

/** What a reader sees as the heading: without the date and links in brackets at its end, code marks and case. */
export function title(heading) {
  return withoutLinks(heading).replace(/\s*\([^()]*\)$/, '').replaceAll('`', '').trim().toLowerCase();
}

/** The headings with the path of each file, for the terminal; links show only their text. */
export function list(lessons) {
  return byGroup(lessons).map((g) => [`## ${g.name}`, ...g.lessons.map((l) => `- ${withoutLinks(l.heading ?? '(no heading)')}: ${l.path}`)].join('\n')).join('\n\n');
}

/** Relative links as they have to be on the page, which is two folders above the lesson; code stays as it is. */
function linksFromPage({ group }, text) {
  return text.replace(/(`+)[^`][\s\S]*?\1|\]\((?![a-z][a-z+.-]*:|[/#])([^)\s]+)/gi, (all, _code, target) => (
    target ? `](${posix.join('lessons', group, target)}` : all));
}

/** The page of the site with all lessons. */
export function page(lessons) {
  const head = '# All lessons\n\nWhat went wrong in this project, why, and what to do differently. Generated from the files in `docs/lessons` every time the site is built. Do not edit; [how to add a lesson](lessons.md).\n';
  return [head, ...byGroup(lessons).map((g) => [`## ${g.name}\n`, ...g.lessons.map((l) => linksFromPage(l, `### ${l.heading}\n\n${l.text}\n`))].join('\n'))].join('\n');
}

const realDate = (date) => !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);

/** Problems of the lessons, each with its file; empty when the form is right. */
export function problems(lessons) {
  const found = [];
  const seen = new Map();
  for (const { path, date, heading, lines } of [...lessons].sort((a, b) => a.path.localeCompare(b.path))) {
    const group = PATH.exec(path)?.[1];
    if (!group || !Object.hasOwn(GROUPS, group)) {
      found.push(`${path} is not ${DIR}/<group>/<issue>-<short-name>.md with one of the groups ${Object.keys(GROUPS).join(', ')}`);
    }
    if (!date || !realDate(date)) found.push(`${path} has no date: it starts with the lines "---", "date: YYYY-MM-DD" and "---"`);
    if (!lines.some((l) => l.startsWith('**Rule:**'))) found.push(`${path} has no line that starts with **Rule:**`);
    if (lines.length > MAX_LINES) found.push(`${path} has ${lines.length} lines of text, at most ${MAX_LINES} allowed`);
    if (lines.some((l) => /^#{1,6} /.test(l))) found.push(`${path} has a second heading; every lesson is a file of its own`);
    if (!heading) {
      found.push(`${path} has no heading: a line that starts with "# "`);
      continue;
    }
    const key = title(heading);
    if (seen.has(key)) found.push(`${path} has the same heading as ${seen.get(key)}; join the two`);
    else seen.set(key, path);
  }
  return found;
}

/** Lessons written into the introduction, as it was done before #621. */
export function introProblems(text) {
  return [...text.matchAll(/^### (.+)$/gm)].map((m) => `${INTRO} holds the lesson "${m[1]}"; it belongs into a file of its own in ${DIR}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lessons = readLessons();
  if (process.argv.includes('--page')) {
    writeFileSync(PAGE, page(lessons));
    console.log(`${PAGE}: ${lessons.length} lessons`);
  } else {
    console.log(list(lessons));
  }
}
