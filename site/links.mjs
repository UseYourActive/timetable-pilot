// The pages are written for GitHub: they link README.md files and files outside docs. This turns such links into
// addresses that exist on the site.
import { existsSync } from 'node:fs';
import { posix } from 'node:path';

const MAIN = 'https://github.com/UseYourActive/timetable-pilot/blob/main';
/** Files in docs that are no pages. */
export const NOT_PAGES = ['templates/**', 'lessons/**', 'blueprint.md'];
const noPage = (path) => path.startsWith('templates/') || path.startsWith('lessons/') || path === 'blueprint.md';

/**
 * @param {string} href a link as written in the page
 * @param {string} page path of the page inside docs, for example decisions/0011-autonomous-agents.md
 * @param {(path: string) => boolean} exists whether a path from the root of the repository exists
 */
export function siteLink(href, page, exists = (path) => existsSync(`../${path}`)) {
  if (/^([a-z][a-z+.-]*:|\/|#)/i.test(href)) return href;
  const [path, hash] = href.split(/(?=#)/);
  const target = posix.join('docs', posix.dirname(page), decodeURI(path));
  const inDocs = target.startsWith('docs/') && !noPage(target.slice(5));
  if (!inDocs || !target.endsWith('.md')) {
    // A file that does not exist stays as it is, so that the check of the links finds it
    return exists(target) ? `${MAIN}/${encodeURI(target)}${hash ?? ''}` : href;
  }
  return target.endsWith('/README.md') ? `${path.replace(/README\.md$/, '') || './'}${hash ?? ''}` : href;
}

/**
 * For markdown.config of VitePress: rewrites the links, and keeps Vue from evaluating double braces in inline code.
 * VitePress itself protects only code blocks.
 */
export function repositoryPages(md) {
  md.core.ruler.push('repository-pages', (state) => {
    for (const block of state.tokens) {
      for (const token of block.children ?? []) {
        if (token.type === 'link_open') token.attrSet('href', siteLink(token.attrGet('href'), state.env.relativePath));
        if (token.type === 'code_inline') token.attrSet('v-pre', '');
      }
    }
  });
}
