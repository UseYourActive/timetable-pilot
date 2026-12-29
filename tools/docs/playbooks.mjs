// Checks the playbooks in agents/playbooks: every file they name exists, each is short and has the
// same sections, AGENTS.md lists each one, each curl to a protected endpoint sends the token, and no Maven command names a
// component test that its profile skips. Pure functions here; playbooks.test.mjs runs them.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { componentTests, javaSources } from '../workspace/check.mjs';

export const DIR = 'agents/playbooks';
/** The access rules of the API; AccessRulesTest keeps the table equal to the contract and the code. */
export const ACCESS = 'docs/architecture/access.md';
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

/** The rows of the access table: method, path with its {ids}, and rule (public, published or staff). */
export function accessRules(text) {
  return [...text.matchAll(/^\| *\w+ *\| *([A-Z]+) *\| *(\/api\/\S*) *\| *(\w+) *\|/gm)]
    .map(([, method, path, rule]) => ({ method, path, rule }));
}

/**
 * The command lines in code blocks and code spans. A command that continues on the next line with a
 * backslash is one line; comments are left out.
 */
function commandLines(text) {
  const blocks = /^[ \t]*```[^\n]*\n([\s\S]*?)^[ \t]*```/gm;
  const code = [
    ...[...text.matchAll(blocks)].map((m) => m[1]),
    ...[...text.replace(blocks, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1]),
  ];
  return code.flatMap((c) => c.replace(/\\\n\s*/g, ' ').split('\n'))
    .map((line) => line.replace(/(^|\s)#.*$/, ''));
}

/** The curl calls of a text, each up to the next curl or the end of its command. */
export function curls(text) {
  return commandLines(text)
    .flatMap((line) => line.split(/(?=\bcurl\s)/).filter((part) => /^curl\s/.test(part)));
}

// In double quotes: in single quotes the shell would send the text $(cat ...) itself.
const TOKEN = /(?:-H|--header)\s+"Authorization: Bearer \$\(cat \.run\/staff-token\)"/;

function methodOf(curl) {
  const named = curl.match(/\s(?:-[a-zA-Z]*X|--request)[\s=]*["']?([A-Za-z]+)/);
  if (named) return named[1].toUpperCase();
  return /\s(?:-[a-zA-Z]*[dF]|--data[\w-]*|--json|--form)[\s=]/.test(curl) ? 'POST' : 'GET';
}

/** The curl calls of a playbook that the server refuses or answers only in part, as they send no token. */
export function tokenProblems(file, text, rules) {
  const found = [];
  for (const curl of curls(text)) {
    const path = curl.match(/\/api\/[^\s?#|;&)]+/)?.[0].replace(/["']/g, '').replace(/\/$/, '');
    if (!path || TOKEN.test(curl)) continue;
    const method = methodOf(curl);
    const rule = rules.find((r) => r.method === method
      && new RegExp(`^${r.path.replace(/\{\w+\}/g, '[^/]+')}$`).test(path));
    if (rule && rule.rule !== 'public') {
      found.push(`${file}: curl to ${method} ${path} (${rule.rule}) without -H "Authorization: Bearer $(cat .run/staff-token)"`);
    }
  }
  return found;
}

/**
 * The component tests that a Maven command of a playbook names together with the profile `fast`, which
 * skips them while the build stays green. `component` holds the names of the component test classes.
 */
export function skippedTestProblems(file, text, component) {
  const found = [];
  for (const command of commandLines(text).flatMap((line) => line.split(/&&|[;|]/))) {
    if (!/\bmvnw\b/.test(command) || !/\s(?:-P|--activate-profiles)[\s=]*["']?(?:[\w.-]+,)*fast\b/.test(command)) continue;
    const named = command.match(/\s["']?-Dtest=(\S+)/)?.[1].replace(/["']/g, '').split(',') ?? [];
    for (const name of named.map((n) => n.replace(/#.*$/, '').split('.').pop())) {
      if (component.has(name)) found.push(`${file}: mvnw with -Pfast skips the component test ${name}; leave out -Pfast`);
    }
  }
  return found;
}

/** Problems of one playbook; empty when it is fine. */
export function problems(file, text, exists = existsSync, rules = [], component = new Set()) {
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
  return [...found, ...tokenProblems(file, text, rules), ...skippedTestProblems(file, text, component)];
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

/** All problems of the playbooks of the repository. */
export function checkAll(root = '.') {
  const dir = join(root, DIR);
  const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
  const exists = repoExists(root);
  const rules = accessRules(readFileSync(join(root, ACCESS), 'utf8'));
  const component = componentTests(javaSources(root));
  return {
    files,
    problems: [
      ...(rules.length ? [] : [`${ACCESS}: no table of access rules found`]),
      ...(component.size ? [] : ['no test class with @Tag("component") found']),
      ...files.flatMap((f) => problems(`${DIR}/${f}`, readFileSync(join(dir, f), 'utf8'), exists, rules, component)),
      ...indexProblems(readFileSync(join(root, 'AGENTS.md'), 'utf8'), files),
    ],
  };
}
