// The Node version of CI stands in one file, .nvmrc (#606): every actions/setup-node step reads it through
// node-version-file, and the client image (frontend/Dockerfile) has the same major version. Dependabot moves only
// the image, so without this check CI could test with another Node than the one that builds the client.
import { execFileSync } from 'node:child_process';

/** The workflows that do not have main in the root when setup-node runs; all others read .nvmrc. */
export const OTHER_PATH = {
  // The root may be on a ticket branch that is older than .nvmrc; .control is always main.
  '.github/workflows/agent.yml': '.control/.nvmrc',
  // Checks out into branch/ and main/; its runner comes from main.
  '.github/workflows/agent-eval.yml': 'main/.nvmrc',
};

/** The workflows that start only for listed paths and have to start when the Node version changes. */
export const STARTED_BY_NVMRC = ['benchmark', 'design', 'load', 'pages'].map((name) => `.github/workflows/${name}.yml`);

/** The lines of a YAML text without comments; the line numbers stay. */
const linesOf = (yaml) => yaml.split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd());
const indent = (line) => line.match(/^ */)[0].length;
const unquote = (text) => text.trim().replace(/^(['"])(.*)\1$/, '$2');

/** The value of an input in the text of a step, or undefined; `with: { … }` and `with:` over several lines. */
function input(step, name) {
  const m = step.match(new RegExp(`(?:^|[\\s{,])(['"]?)${name}\\1:\\s*('[^']*'|"[^"]*"|[^,}\\n]*)`));
  return m ? unquote(m[2]) : undefined;
}

/** The setup-node steps of a workflow or action, as { line, version, file }; an input that is not given is undefined. */
export function setupNodeSteps(yaml) {
  const lines = linesOf(yaml);
  return lines.flatMap((text, i) => {
    if (!/^\s*(- +)?uses:\s*['"]?actions\/setup-node@/.test(text)) return [];
    let start = i;
    // `uses` may stand after `name` or `with`: the step begins at the dash that is less indented than its keys.
    if (!/^\s*- /.test(text)) {
      while (start > 0 && !(/^\s*- /.test(lines[start]) && indent(lines[start]) < indent(text))) start--;
    }
    let end = i + 1;
    while (end < lines.length && (!lines[end] || indent(lines[end]) > indent(lines[start]))) end++;
    const step = lines.slice(start, end).join('\n');
    return [{ line: i + 1, version: input(step, 'node-version'), file: input(step, 'node-version-file') }];
  });
}

/** What is wrong with the setup-node steps of a file, each with file and line. */
export function stepProblems(path, yaml) {
  const wanted = OTHER_PATH[path] ?? '.nvmrc';
  return setupNodeSteps(yaml).flatMap(({ line, version, file }) => {
    const at = `${path}:${line}`;
    if (version !== undefined) return [`${at} sets node-version: ${version}; use node-version-file: ${wanted}`];
    if (file === undefined) return [`${at} has no node-version-file; use node-version-file: ${wanted}`];
    return file === wanted ? [] : [`${at} reads ${file} instead of ${wanted}`];
  });
}

/** The version in .nvmrc, or null when it is not one line with only a major version. */
export const nvmrcMajor = (text) => text.match(/^(\d+)\r?\n?$/)?.[1] ?? null;

/** The node images of a Dockerfile, as { line, image, major }; major is null for a tag without a number. */
export function nodeImages(dockerfile) {
  return dockerfile.split(/\r?\n/).flatMap((text, i) => {
    const image = text.match(/^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/i)?.[1];
    const node = image?.match(/^(?:docker\.io\/)?(?:library\/)?node(?::(\d+)?|@|$)/);
    return node ? [{ line: i + 1, image, major: node[1] ?? null }] : [];
  });
}

/** What keeps .nvmrc and the node images of a Dockerfile from having the same major version. */
export function imageProblems(nvmrc, path, dockerfile) {
  const major = nvmrcMajor(nvmrc);
  if (!major) return ['.nvmrc:1 must be one line with only a major version, such as 26'];
  const images = nodeImages(dockerfile);
  if (!images.length) return [`${path} has no node image to compare with .nvmrc`];
  return images.filter((i) => i.major !== major)
    .map((i) => `${path}:${i.line} uses Node ${i.major ?? 'without a version'} (${i.image}), .nvmrc says ${major}; change both together`);
}

/** The `paths:` lists of the triggers of a workflow, written as [a, b] on one line or as one `- a` per line. */
export function pathLists(yaml) {
  const lines = linesOf(yaml);
  return lines.flatMap((text, i) => {
    const m = text.match(/^\s+paths:\s*(?:\[(.*)\])?$/);
    if (!m) return [];
    if (m[1] !== undefined) return [m[1].split(',').map(unquote)];
    const list = [];
    for (const item of lines.slice(i + 1)) {
      if (!item) continue;
      const entry = item.match(/^\s+- +(.+)$/);
      if (!entry) break;
      list.push(unquote(entry[1]));
    }
    return [list];
  });
}

/** The workflows and composite actions git knows of, relative to the repository root. */
export const actionFiles = (cwd) =>
  execFileSync('git', ['ls-files', '--', '.github'], { cwd, encoding: 'utf8' }).split('\n').filter((f) => /^\.github\/(workflows|actions)\/.*\.ya?ml$/.test(f));
