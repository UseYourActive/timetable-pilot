// Chooses the languages that CodeQL analyses in a pull request from its changed files (#622). The analysis of a
// language reads only files of that language, so the others can find nothing new. Outside a pull request (main, the
// weekly run, manual runs) and whenever the changed files are unknown, every language is analysed.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

/** The files of each language, tests included. */
const FILES = {
  'java-kotlin': [/\.(java|kt)$/, /(^|\/)pom\.xml$/],
  'javascript-typescript': [/\.([cm]?[jt]s|[jt]sx|html?|vue)$/],
  actions: [/^\.github\/workflows\//, /(^|\/)action\.ya?ml$/],
};

/** What decides how the analysis works or which languages it covers: a change is tried with all of them. */
const ANALYSIS = [/^\.github\/workflows\/codeql\.yml$/, /^\.github\/codeql\//, /^tools\/ci\/codeql-languages\.mjs$/];

export const LANGUAGES = Object.keys(FILES);

/**
 * @param {string} event name of the event that started the run
 * @param {string[]} files changed paths, relative to the repository root; empty when unknown
 * @returns {string[]} the languages to analyse; empty when the pull request changes no file of any
 */
export function languagesFor(event, files) {
  const touched = (patterns) => files.some((f) => patterns.some((re) => re.test(f)));
  if (event !== 'pull_request' || !files.length || touched(ANALYSIS)) return LANGUAGES;
  return LANGUAGES.filter((language) => touched(FILES[language]));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { EVENT, BASE, GITHUB_OUTPUT } = process.env;
  let files = [];
  if (EVENT === 'pull_request' && BASE) {
    // -z: without it git puts names with other than ASCII letters in quotes, which hides their ending;
    // --no-renames: otherwise a moved file is listed by its new name only, and its old place is not seen
    files = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', BASE, 'HEAD'], { encoding: 'utf8' }).split('\0').filter(Boolean);
    console.log(files.join('\n'));
  }
  const line = `languages=${JSON.stringify(languagesFor(EVENT, files))}`;
  console.log(line);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${line}\n`);
}
