// Blocks pull requests that weaken the quality gates. Runs from main (pull_request_target), so a
// PR cannot change the rules that judge it. Pure functions here; the GitHub part is in run.mjs.

const PROTECTED = [/^\.github\/workflows\/gate-guard\.yml$/, /^tools\/guard\//];
const TEST_FILE = /(^|\/)src\/test\/|\.test\.(m?js|tsx?)$/;
const THRESHOLD = /<([\w.]*(?:minimum|threshold))>\s*([\d.]+)\s*</g;

const count = (text, re) => (text.match(re) ?? []).length;
const tests = (text) => count(text, /@(?:Test|ParameterizedTest|Property|RepeatedTest)\b|^\s*(?:it|test)(?:\.each\([^)]*\))?\(/gm);
const skips = (text) => count(text, /@Disabled\b|\b(?:it|test|describe)\.(?:skip|only|todo)\b/g);

/** Job ids of a workflow (two-space indent under "jobs:"). */
export function jobs(yaml) {
  const body = yaml.split(/^jobs:\s*$/m)[1] ?? '';
  return [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)].map((m) => m[1]);
}

/**
 * @param {{path: string, oldPath?: string, before: string|null, after: string|null}[]} changes
 * @returns {string[]} problems; empty when the gates are intact
 */
export function guard(changes) {
  const problems = [];
  let testsBefore = 0;
  let testsAfter = 0;
  for (const { path, oldPath, before, after } of changes) {
    const b = before ?? '';
    const a = after ?? '';
    if (PROTECTED.some((re) => re.test(path) || re.test(oldPath ?? ''))) {
      problems.push(`${path}: the gate guard itself can only be changed by the owner`);
    }
    if (TEST_FILE.test(path) || TEST_FILE.test(oldPath ?? '')) {
      testsBefore += tests(b);
      testsAfter += tests(a);
      if (skips(a) > skips(b)) problems.push(`${path}: adds skipped or focused tests`);
    }
    if (path.endsWith('pom.xml')) {
      const now = Object.fromEntries([...a.matchAll(THRESHOLD)].map((m) => [m[1], Number(m[2])]));
      for (const [, name, value] of b.matchAll(THRESHOLD)) {
        if (!(now[name] >= Number(value))) problems.push(`${path}: ${name} drops from ${value} to ${now[name] ?? 'nothing'}`);
      }
      if (count(a, /<skip(?:Tests|ITs)?>\s*true/g) > count(b, /<skip(?:Tests|ITs)?>\s*true/g)) {
        problems.push(`${path}: skips tests or checks`);
      }
    }
    if (path === '.github/workflows/ci.yml' || oldPath === '.github/workflows/ci.yml') {
      const left = new Set(path === '.github/workflows/ci.yml' ? jobs(a) : []);
      for (const job of jobs(b)) if (!left.has(job)) problems.push(`ci.yml: job "${job}" is removed`);
      const loose = /continue-on-error:\s*true|\|\|\s*true|if:\s*(?:\$\{\{\s*)?false/g;
      if (count(a, loose) > count(b, loose)) problems.push('ci.yml: a step may now fail without failing the build');
    }
  }
  if (testsAfter < testsBefore) problems.push(`The number of tests drops from ${testsBefore} to ${testsAfter} in the changed files`);
  return problems;
}
