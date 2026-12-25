// Checks the playbooks in agents/playbooks: every file they name exists, each is short and has the
// same sections, and AGENTS.md lists each one. Pure functions here; playbooks.test.mjs runs them.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

export const DIR = 'agents/playbooks';
export const MAX_LINES = 150;
/** The sections every playbook has, in this order; the check comes last. */
export const SECTIONS = ['Steps', 'Commands', 'Example', 'Known mistakes', 'Check'];

const PATH = /^(?:\.{1,2}\/)?[\w.-]+(?:\/[\w.-]+)+\/?$/;
const MEDIA = /^(?:text|application|image|multipart)\//;

/** A token that names a file or folder of the repository, without a line or anchor suffix. */
export function asPath(token) {
  const bare = token.replace(/[),.;]+$/, '').replace(/#.*$/, '').replace(/:\d+(?:-\d+)?$/, '');
  if (!PATH.test(bare) || MEDIA.test(bare) || /^\.{1,2}\/?$/.test(bare)) return null;
  return bare;
}

/**
 * The repository paths a playbook names: tokens with a slash in code spans and code blocks, and the
 * targets of relative links. Code paths are relative to the root, link targets to the playbook.
 */
export function namedPaths(text, file) {
  const found = new Set();
  const code = [
    ...[...text.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((m) => m[1]),
    ...[...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1]),
  ];
  for (const span of code) {
    for (const token of span.split(/[\s"'=(]+/)) {
      const path = asPath(token);
      if (path) found.add(normalize(path));
    }
  }
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/i.test(target) || target.startsWith('#')) continue;
    const path = target.replace(/#.*$/, '');
    if (path) found.add(normalize(join(dirname(file), path)));
  }
  return [...found].sort();
}

/** The level-two headings of a playbook, in order. */
export function sections(text) {
  return [...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
}

/** Problems of one playbook; empty when it is fine. */
export function problems(file, text, exists = existsSync) {
  const found = [];
  const lines = text.replace(/\n$/, '').split('\n').length;
  if (lines >= MAX_LINES) found.push(`${file}: ${lines} lines, fewer than ${MAX_LINES} allowed`);
  const headings = sections(text);
  const order = SECTIONS.map((s) => headings.indexOf(s));
  SECTIONS.forEach((s, i) => {
    if (order[i] < 0) found.push(`${file}: no section "## ${s}"`);
  });
  if (order.every((i) => i >= 0) && order.some((i, k) => k > 0 && i < order[k - 1])) {
    found.push(`${file}: sections must come in the order ${SECTIONS.join(', ')}`);
  }
  if (order.at(-1) >= 0 && order.at(-1) !== headings.length - 1) found.push(`${file}: "## Check" must be the last section`);
  for (const path of namedPaths(text, file)) {
    if (!exists(path)) found.push(`${file}: names ${path}, which does not exist`);
  }
  return found;
}

/** Problems of the index in AGENTS.md: each playbook listed once, nothing listed that is missing. */
export function indexProblems(agents, files) {
  const found = [];
  const listed = [...agents.matchAll(new RegExp(`${DIR}/([\\w.-]+\\.md)`, 'g'))].map((m) => m[1]);
  for (const file of files) {
    const count = listed.filter((l) => l === file).length;
    if (count !== 1) found.push(`AGENTS.md: lists ${DIR}/${file} ${count} times, expected once`);
  }
  for (const file of new Set(listed)) {
    if (!files.includes(file)) found.push(`AGENTS.md: lists ${DIR}/${file}, which does not exist`);
  }
  return found;
}

/**
 * Whether a named path is part of the repository: it is in the checkout, or git ignores it because a
 * build or a run creates it (the generated client, the agent notes). An ignored path is accepted
 * without the file, so the result is the same in a fresh CI checkout and in a built workspace.
 */
export function repoExists(root = '.') {
  const ignored = (p) => spawnSync('git', ['check-ignore', '-q', '--', p], { cwd: root }).status === 0;
  return (p) => existsSync(join(root, p)) || ignored(p);
}

/** All problems of the playbooks in the working directory. */
export function checkAll(root = '.') {
  const dir = join(root, DIR);
  const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
  const exists = repoExists(root);
  return {
    files,
    problems: [
      ...files.flatMap((f) => problems(`${DIR}/${f}`, readFileSync(join(dir, f), 'utf8'), exists)),
      ...indexProblems(readFileSync(join(root, 'AGENTS.md'), 'utf8'), files),
    ],
  };
}
