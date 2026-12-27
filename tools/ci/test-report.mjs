// Readable test results (#327): reads the JUnit XML of every test tool (Surefire, Vitest, node --test),
// turns it into one format, and writes a summary per job (tests, failures with message and place, slowest
// tests) to the step summary, plus `test-results.json` for tools/ci/unreliable.mjs.
// It never fails the step: the result of the job stays the one of its tests (#327).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text) => text
  .replace(/<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)/g, (_, cdata) => cdata.replace(/[<>&]/g, (c) => `&${{ '<': 'lt', '>': 'gt', '&': 'amp' }[c]};`))
  .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, e) => {
    if (e[0] !== '#') return ENTITIES[e] ?? whole;
    return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1)));
  });

const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*?`;
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
  .map(([, name, a, b]) => [name, decode(a ?? b)]));

/** The first line of the stack that points into a test file: the place of the failure. */
function placeIn(text, classname) {
  const js = text.match(/(?:file:\/\/)?((?:\/|[A-Za-z]:\\|\w)[^\s():]*\.(?:test|spec)\.[mc]?[jt]sx?):(\d+)(?::\d+)?/);
  if (js) return { file: js[1], line: Number(js[2]) };
  if (classname) {
    const outer = classname.split('$')[0];
    const escaped = outer.replace(/[.$]/g, (c) => `\\${c}`);
    const java = text.match(new RegExp(`at ${escaped}[\\w$.]*\\.[\\w$<>]+\\((\\w+\\.java):(\\d+)\\)`));
    if (java) {
      const pkg = outer.split('.').slice(0, -1).join('/');
      return { file: `${pkg ? `${pkg}/` : ''}${java[1]}`, line: Number(java[2]), java: true };
    }
  }
  return {};
}

/**
 * The text with each XML comment replaced by one space, scanned once from left to right. The space keeps the text
 * around a removed comment apart, so no "<!--" is joined together from its parts (as from `<!<!---->--`); a comment
 * left open by a cut-off report ends the text.
 * @param {string} xml
 */
export function withoutComments(xml) {
  let out = '';
  let at = 0;
  for (let start = xml.indexOf('<!--'); start !== -1; start = xml.indexOf('<!--', at)) {
    out += `${xml.slice(at, start)} `;
    const end = xml.indexOf('-->', start + 4);
    if (end === -1) return out;
    at = end + 3;
  }
  return out + xml.slice(at);
}

/**
 * Reads one JUnit XML report. A report that ends early (a killed run) gives the tests it holds and `complete: false`.
 * @param {string} xml
 * @param {{tool?: string, source?: string, root?: string, cwd?: string}} where tool name, report path, folder of the
 *   tests' files, and the repository root that absolute file names are made relative to
 * @returns {{tests: object[], complete: boolean}}
 */
export function parseJUnit(xml, { tool = 'test', source = '', root = '', cwd = '' } = {}) {
  const tests = [];
  const body = withoutComments(xml);
  const opened = body.match(/<testsuites?\b/g)?.length ?? 0;
  const complete = opened > 0 && /<\/testsuites>\s*$|<\/testsuite>\s*$|<testsuites?\b[^>]*\/>\s*$/.test(body.trim());
  const suites = [];
  // Attribute values may hold a raw ">" (node --test writes them so), never a raw "<"
  const re = new RegExp(`<testsuite\\b(${ATTRS})(\\/?)>|<\\/testsuite>|<testcase\\b(${ATTRS})(\\/>|>([\\s\\S]*?)(?:<\\/testcase>|(?=<testcase\\b|<\\/testsuite>)|$))`, 'g');
  for (const m of body.matchAll(re)) {
    if (m[0].startsWith('<testsuite') && !m[0].startsWith('<testsuites')) {
      if (!m[2]) suites.push(attributes(m[1]).name ?? '');
      continue;
    }
    if (m[0] === '</testsuite>') { suites.pop(); continue; }
    if (m[3] === undefined) continue;
    const a = attributes(m[3]);
    const inner = m[5] ?? '';
    const problem = inner.match(new RegExp(`<(failure|error)\\b(${ATTRS})(?:\\/>|>([\\s\\S]*?)(?:<\\/\\1>|$))`));
    const failedAttribute = a.failure !== undefined;
    const skipped = /<skipped\b/.test(inner);
    const detail = problem ? decode(problem[3] ?? '') : (a.failure ?? '');
    const message = (problem ? attributes(problem[2]).message : undefined) ?? a.failure ?? detail.trim().split('\n')[0] ?? '';
    const classname = a.classname ?? '';
    let { file, line } = placeIn(detail, classname);
    if (a.file) file = a.file;
    if (a.line) line = Number(a.line);
    if (!file && /\.(?:test|spec)\.[mc]?[jt]sx?$/.test(classname)) file = classname;
    if (!file && /^[\w$]+(?:\.[\w$]+)+$/.test(classname)) file = `${classname.split('$')[0].replaceAll('.', '/')}.java`;
    const named = (s) => s && !['test', 'suite'].includes(s) && s !== file && !/\.(?:test|spec)\.[mc]?[jt]sx?$/.test(s);
    const suite = [classname, suites.at(-1) ?? ''].find(named) ?? '';
    if (file && root && !file.startsWith('/') && !/^[A-Za-z]:\\/.test(file)) file = `${root}/${file}`;
    file = file?.replace(/^file:\/\//, '');
    if (file && cwd && file.startsWith(`${cwd}/`)) file = file.slice(cwd.length + 1);
    const name = a.name ?? '';
    tests.push({
      tool,
      id: `${tool}:${file ?? ''}:${suite ? `${suite} > ` : ''}${name}`,
      name: suite && !name.startsWith(suite) ? `${suite} > ${name}` : name,
      file: file ?? '',
      line: line ?? null,
      time: Number(a.time) || 0,
      status: problem || failedAttribute ? 'failed' : skipped ? 'skipped' : 'passed',
      message: problem || failedAttribute ? oneLine(message || detail) : '',
      source,
    });
  }
  return { tests, complete };
}

const oneLine = (text) => {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const joined = lines.slice(0, 3).join(' ');
  return joined.length > 300 ? `${joined.slice(0, 297)}...` : joined;
};

/** Every *.xml file under the given files or folders; a missing path is left out. */
export function reportFiles(paths) {
  const files = [];
  const walk = (path) => {
    if (!existsSync(path)) return;
    if (statSync(path).isDirectory()) for (const entry of readdirSync(path).sort()) walk(join(path, entry));
    else if (path.endsWith('.xml')) files.push(path);
  };
  for (const path of paths) walk(path);
  return files;
}

/** The folder whose files the tests of a report are named relative to: the module of a Surefire report. */
function rootOf(file, cwd) {
  const rel = relative(cwd, file).split(sep).join('/');
  const module = rel.match(/^(.*?)\/?target\/(?:surefire|failsafe)-reports\//);
  if (module) return { tool: 'java', root: `${module[1] ? `${module[1]}/` : ''}src/test/java` };
  return { tool: /(^|\/)frontend\//.test(rel) ? 'client' : 'tool', root: /(^|\/)frontend\//.test(rel) ? 'frontend' : '' };
}

/** Reads every report; an unreadable file becomes a problem, never an exception. */
export function collect(paths, cwd = process.cwd()) {
  const tests = [];
  const problems = [];
  for (const file of reportFiles(paths)) {
    const { tool, root } = rootOf(file, cwd);
    try {
      const result = parseJUnit(readFileSync(file, 'utf8'), { tool, source: relative(cwd, file), root, cwd });
      if (!result.complete) problems.push(`${relative(cwd, file)} ends early; it shows only the tests it holds`);
      tests.push(...result.tests);
    } catch (error) {
      problems.push(`${relative(cwd, file)} could not be read: ${error.message}`);
    }
  }
  return { tests, problems };
}

const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
const place = (t) => (t.file ? `\`${t.file}${t.line ? `:${t.line}` : ''}\`` : 'unknown file');

/** The Markdown summary of one job: failures first, then counts and the slowest tests. */
export function summary({ job, tests, problems = [], expected = true }, { slowest = 5 } = {}) {
  const failed = tests.filter((t) => t.status === 'failed');
  const count = (status) => tests.filter((t) => t.status === status).length;
  const lines = [`## Tests of ${job}`, ''];
  if (failed.length) {
    lines.push(`**${failed.length} failed** of ${tests.length}:`, '');
    for (const t of failed) lines.push(`- ✖ **${t.name}** in ${place(t)}: ${t.message || 'no message'}`);
    lines.push('');
  }
  if (!tests.length) lines.push(expected ? 'No test report was found: the tests did not run or stopped before writing one.' : 'No tests ran.', '');
  else lines.push(`${tests.length} tests: ${count('passed')} passed, ${failed.length} failed, ${count('skipped')} skipped.`, '');
  for (const p of problems) lines.push(`> ⚠ ${p}`, '');
  const slow = tests.filter((t) => t.time > 0).sort((a, b) => b.time - a.time).slice(0, slowest);
  if (slow.length) {
    lines.push('<details><summary>Slowest tests</summary>', '', '| Seconds | Test | File |', '| ---: | --- | --- |');
    for (const t of slow) lines.push(`| ${t.time.toFixed(2)} | ${cell(t.name)} | ${cell(t.file)} |`);
    lines.push('', '</details>', '');
  }
  return lines.join('\n');
}

/** The record for tools/ci/unreliable.mjs: each test once, failures with their place. */
export function record({ job, tests, problems = [] }, env = process.env) {
  return {
    job,
    sha: env.GITHUB_SHA ?? '',
    runId: env.GITHUB_RUN_ID ?? '',
    attempt: Number(env.GITHUB_RUN_ATTEMPT ?? 1),
    complete: problems.length === 0,
    passed: [...new Set(tests.filter((t) => t.status === 'passed').map((t) => t.id))].sort(),
    failed: tests.filter((t) => t.status === 'failed').map(({ id, name, file, line, message }) => ({ id, name, file, line, message })),
  };
}

/** node tools/ci/test-report.mjs --job <name> [--out test-results.json] <report file or folder>... */
export function main(argv = process.argv.slice(2), env = process.env, cwd = process.cwd()) {
  try {
    const job = argv[argv.indexOf('--job') + 1] && argv.includes('--job') ? argv[argv.indexOf('--job') + 1] : 'tests';
    const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'test-results.json';
    const paths = argv.filter((a, i) => !a.startsWith('--') && !['--job', '--out'].includes(argv[i - 1]));
    const result = { job, ...collect(paths, cwd) };
    const text = summary(result);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
    console.log(text);
    writeFileSync(out, `${JSON.stringify(record(result, env), null, 2)}\n`);
  } catch (error) {
    // Never change the result of the job; say only that the summary is missing.
    console.log(`No test summary: ${error.message}`);
  }
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
