// Checks the `node --test` commands in the docs: Node 24 does not take a directory as a test argument
// (`Cannot find module` before any test runs). Node 26, the version of CI, does, but `engines` in frontend/package.json
// still allows 24, so a command must name test files or a glob, which both take.
// Pure functions here; node-test.test.mjs runs them over the docs of this repository.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The folders whose Markdown files are checked, and the single files. */
export const DIRS = ['docs', 'agents', 'thesis'];
export const FILES = ['AGENTS.md'];

const COMMAND = /\bnode\s+(?:-\S+\s+)*--test(?=\s|$)/g;
const END = /^(?:\||\|\||&&|;|>|>>|2>&1|2>|<|#.*)$/;

/** The code of a Markdown text, line by line: whole lines of fenced blocks and inline code spans. */
export function codeLines(text) {
  const found = [];
  let fence = null;
  text.split('\n').forEach((raw, i) => {
    const line = i + 1;
    const marker = raw.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      else found.push({ line, code: raw });
      return;
    }
    if (marker) {
      fence = marker[1];
      return;
    }
    for (const [, , code] of raw.matchAll(/(`+)([^`]+?)\1(?!`)/g)) found.push({ line, code });
  });
  return found;
}

/** The arguments of each `node --test` command in one piece of code, without flags and quotes. */
export function testArguments(code) {
  const args = [];
  for (const match of code.matchAll(COMMAND)) {
    const rest = code.slice(match.index + match[0].length);
    for (const token of rest.trim().split(/\s+/)) {
      if (!token || END.test(token)) break;
      const bare = token.replace(/^['"]|['"]$/g, '').replace(/[;|]+$/, '');
      if (bare.startsWith('-')) continue;
      if (bare) args.push(bare);
      if (/[;|]$/.test(token)) break;
    }
  }
  return args;
}

/**
 * The directory arguments of `node --test` in a Markdown text: `{ line, argument }` for each argument
 * that ends with `/` or is a directory by `isDirectory`.
 */
export function testDirectoryArguments(text, isDirectory) {
  const found = [];
  for (const { line, code } of codeLines(text)) {
    for (const argument of testArguments(code)) {
      if (argument.endsWith('/') || argument.endsWith('\\') || isDirectory(argument)) found.push({ line, argument });
    }
  }
  return found;
}

/** Whether a path relative to `root` is a directory; a glob or a missing path is none. */
export function repoDirectory(root = '.') {
  return (p) => !/[*?[{]/.test(p) && Boolean(statSync(join(root, p), { throwIfNoEntry: false })?.isDirectory());
}

/** The Markdown files that are checked, relative to `root`, with `/` as separator. */
export function markdownFiles(root = '.') {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.md')) files.push(path);
    }
  };
  DIRS.forEach(walk);
  return [...files, ...FILES].sort();
}

/** All problems of the docs under `root`, as `file:line: ...` messages. */
export function checkAll(root = '.') {
  const isDirectory = repoDirectory(root);
  return markdownFiles(root).flatMap((file) =>
    testDirectoryArguments(readFileSync(join(root, file), 'utf8'), isDirectory).map(
      ({ line, argument }) =>
        `${file}:${line}: node --test ${argument} names a directory, which Node 24 does not take; name test files or a glob such as "${argument.replace(/[/\\]+$/, '')}/*.test.mjs"`,
    ),
  );
}
