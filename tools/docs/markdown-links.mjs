// Checks the links of every markdown file in the repository, as GitHub shows them: a linked file must exist, and a
// linked heading must exist in the markdown file it points to. With --external it also asks every other site; only
// an answer "not found" (404, 410) counts as broken, an outage, a time-out or a refusal of that site is only reported.
// Usage: node tools/docs/markdown-links.mjs [--external]
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';

/** Links to files of this repository on GitHub are checked like relative links. */
export const OWN = 'https://github.com/UseYourActive/timetable-pilot/';
const OWN_FILE = /^https:\/\/github\.com\/UseYourActive\/timetable-pilot\/(?:blob|tree)\/main\/([^?#]*)(#.*)?$/;

const blank = (s) => s.replace(/[^\n]/g, ' ');

/** The markdown without fenced code blocks and HTML comments, line breaks kept. */
export function withoutBlocks(text) {
  return text.replaceAll('\r\n', '\n')
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[^\n]*$|(?![\s\S]))/gm, blank);
}

/** The markdown without code blocks, inline code and HTML comments, line breaks kept. */
export function prose(text) {
  return withoutBlocks(text).replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, blank);
}

/** @returns {string[]} the targets of all links and pictures, in order */
export function links(text) {
  const body = prose(text);
  const found = [];
  for (const m of body.matchAll(/\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+"[^"]*")?\s*\)/g)) found.push(m[1].replace(/^<|>$/g, ''));
  for (const m of body.matchAll(/^ {0,3}\[[^\]]+\]:\s*(\S+)/gm)) found.push(m[1].replace(/^<|>$/g, ''));
  for (const m of body.matchAll(/<(?:a|img)\b[^>]*?\s(?:href|src)="([^"]+)"/g)) found.push(m[1]);
  for (const m of body.matchAll(/<(https?:\/\/[^>\s]+)>/g)) found.push(m[1]);
  return found;
}

/** GitHub's anchor of a heading: lower case, punctuation removed, spaces as hyphens. */
export function slug(heading) {
  let text = heading.trim().toLowerCase().replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  for (let before = ''; before !== text;) {
    before = text;
    text = text.replace(/<[^>]*>/g, '');
  }
  return text
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

/** @returns {Set<string>} every anchor of a markdown text: its headings (repeated ones with -1, -2) and HTML ids */
export function anchors(text) {
  const body = withoutBlocks(text);
  const seen = new Map();
  const ids = new Set();
  for (const [, heading] of body.matchAll(/^ {0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/gm)) {
    const base = slug(heading);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    ids.add(count ? `${base}-${count}` : base);
  }
  for (const [, id] of text.matchAll(/<[a-z]+\b[^>]*?\s(?:id|name)="([^"]+)"/g)) ids.add(id);
  return ids;
}

/**
 * @param {string[]} files markdown files, relative to the root
 * @param {(path: string) => string | null} read the text of a file, null when it is no file
 * @param {(path: string) => boolean} isDir whether a path is a folder
 * @returns {{ broken: string[], external: Map<string, string[]> }} broken links, and the other sites with their pages
 */
export function check(files, read, isDir) {
  const broken = [];
  const external = new Map();
  const anchorsOf = new Map();
  const anchorsIn = (path) => {
    if (!anchorsOf.has(path)) anchorsOf.set(path, anchors(read(path) ?? ''));
    return anchorsOf.get(path);
  };
  for (const file of files) {
    const text = read(file);
    if (text === null) continue;
    for (const raw of links(text).filter((link) => !/\{[a-z]+\}/i.test(link))) {
      const own = OWN_FILE.exec(raw);
      let href = own ? `/${own[1]}${own[2] ?? ''}` : raw;
      if (!own && /^[a-z][a-z+.-]*:/i.test(href)) {
        if (/^https?:/i.test(href)) external.set(href, [...(external.get(href) ?? []), file]);
        continue;
      }
      const [path, hash = ''] = href.split(/#(.*)/s);
      let target;
      try {
        target = path === '' ? file : posix.normalize(path.startsWith('/') ? decodeURI(path.slice(1)) : posix.join(posix.dirname(file), decodeURI(path)));
      } catch {
        broken.push(`${file}: ${raw} is no valid address`);
        continue;
      }
      target = target.replace(/\/$/, '') || '.';
      if (target.startsWith('../')) {
        broken.push(`${file}: ${raw} points outside the repository`);
        continue;
      }
      const folder = isDir(target);
      if (!folder && read(target) === null) {
        broken.push(`${file}: ${raw} does not exist`);
        continue;
      }
      const page = folder ? [`${target}/README.md`].find((p) => read(p) !== null) : target;
      const anchor = decodeURIComponent(hash);
      if (anchor && page?.endsWith('.md') && !/^L\d+/.test(anchor) && !anchorsIn(page).has(anchor)) {
        broken.push(`${file}: ${raw} has no such heading`);
      }
    }
  }
  return { broken, external };
}

const gone = (status) => status === 404 || status === 410;

/**
 * Asks each other site; one that answers not found is asked once more after a pause, since some sites answer 404
 * for a moment. Only 404 and 410 twice are broken; everything else that fails is an outage of that site.
 * @param {Map<string, string[]>} external addresses and the files that link them
 * @param {number} pause milliseconds before a not found is asked again
 * @returns {Promise<{ broken: string[], unreachable: string[] }>}
 */
export async function checkExternal(external, get = fetchStatus, pause = 10000) {
  const broken = [];
  const unreachable = [];
  const queue = [...external.keys()];
  const ask = (url) => get(url).catch((error) => String(error.cause?.code ?? error.name ?? error));
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      let status = await ask(url);
      if (gone(status)) {
        await new Promise((resolve) => setTimeout(resolve, pause));
        status = await ask(url);
      }
      const where = `${external.get(url).join(', ')}: ${url}`;
      if (gone(status)) broken.push(`${where} answers ${status}`);
      else if (typeof status !== 'number' || status >= 400) unreachable.push(`${where} answers ${status}`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return { broken: broken.sort(), unreachable: unreachable.sort() };
}

async function fetchStatus(url) {
  const ask = (method) => fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'link-check' } });
  const head = await ask('HEAD');
  return head.status === 404 || head.status === 405 || head.status === 403 ? (await ask('GET')).status : head.status;
}

/**
 * Markdown files that are documentation. Left out: the thesis chapters, whose pictures its own build makes and checks
 * (tools/thesis), and the fixtures of tests. Links with a {placeholder} are parts of templates and not checked.
 */
export const NOT_CHECKED = [/^thesis\/chapters\//, /^tools\/[^/]+\/fixtures\//];

/** @returns {string[]} the markdown files of the repository that are checked */
export function markdownFiles() {
  return execFileSync('git', ['ls-files', '*.md'], { encoding: 'utf8' }).split('\n')
    .filter((file) => file && !NOT_CHECKED.some((pattern) => pattern.test(file)));
}

if (process.argv[1]?.endsWith('markdown-links.mjs')) {
  const read = (path) => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return null; // missing, or a directory
    }
  };
  const isDir = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
  const files = markdownFiles();
  const { broken, external } = check(files, read, isDir);
  if (process.argv.includes('--external')) {
    const result = await checkExternal(external);
    broken.push(...result.broken);
    for (const line of result.unreachable) console.log(`::warning::not checked, the site did not answer: ${line}`);
  }
  console.log(broken.join('\n') || `All links of ${files.length} markdown files work`);
  process.exitCode = broken.length ? 1 : 0;
}
