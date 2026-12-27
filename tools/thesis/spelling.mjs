// Bulgarian spell check of the thesis text with Hunspell and the dictionary bg_BG (package hunspell-bg, GPL-2).
// Only the prose is checked: front matter, code, formulas, comments, marks of the author, citations,
// cross-references, web addresses, file names, requirement numbers, abbreviations and Latin words are left out.
// Words that the dictionary lacks but are right (names, terms) are in thesis/words.txt, one per line, sorted.
import { spawnSync } from "node:child_process";

export const DICTIONARY = "bg_BG";
export const INSTALL = "sudo apt-get install hunspell hunspell-bg";

/** Replaces every character except line breaks, so that the lines of the rest keep their numbers. */
const blank = (text) => text.replace(/[^\n]/g, " ");

/** Blanks the marks `[АВТОР: …]`, which may contain brackets and span lines; one never closed runs to the end. */
function blankMarks(text) {
  let result = "";
  let from = 0;
  for (let start = text.indexOf("[АВТОР:"); start !== -1; start = text.indexOf("[АВТОР:", from)) {
    let depth = 0;
    let end = start;
    for (; end < text.length; end++) {
      if (text[end] === "[") depth++;
      else if (text[end] === "]" && --depth === 0) break;
    }
    result += text.slice(from, start) + blank(text.slice(start, end + 1));
    from = end + 1;
  }
  return result + text.slice(from);
}

/** The text of a section file with everything blanked that is not prose. Lines keep their numbers. */
export function prose(text) {
  let rest = text.replace(/\r\n/g, "\n");
  rest = rest.replace(/^---\n[\s\S]*?\n---(?=\n|$)/, blank); // front matter
  rest = rest.replace(/<!--[\s\S]*?(?:--!?>|$)/g, blank); // HTML comments
  rest = rest.replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:^[ \t]*\1[^\n]*$|(?![\s\S]))/gm, blank); // code blocks
  rest = rest.replace(/\$\$[\s\S]*?\$\$/g, blank); // formulas
  rest = blankMarks(rest);
  return rest
    .split("\n")
    .map((line) =>
      line
        .replace(/`[^`]*`/g, blank) // inline code and file names in code
        .replace(/\]\([^)]*\)/g, (m) => "]" + blank(m.slice(1))) // targets of links and figures
        .replace(/\{#[^}]*\}/g, blank) // ids of objects
        .replace(/\[@[^\]]*\]/g, blank) // citations
        .replace(/(?<![\p{L}\p{N}_])@(?:fig|tbl|lst|eq):[\p{L}\p{N}_-]+/gu, blank) // cross-references
        .replace(/\b(?:https?:\/\/|www\.)\S+/g, blank) // web addresses
        .replace(/\S*[/\\]\S*/g, blank) // paths and file names, also outside code
        .replace(/[\p{L}\p{N}_-]+\.[A-Za-z0-9]{1,5}\b/gu, blank), // file names such as ai-sit.json
    )
    .join("\n");
}

/** Whether a word is checked: Cyrillic letters, longer than one letter, no digit, not an abbreviation in capitals. */
export function checked(word) {
  if (!/^[\p{Script=Cyrillic}-]+$/u.test(word)) return false; // Latin, digits (ФИ-01, ТС-01), mixed
  return word.split("-").some((part) => [...part].length > 1 && part !== part.toUpperCase());
}

/** The words of a section to check, with their line: `[{ word, line }]`. */
export function words(text) {
  const found = [];
  prose(text).split("\n").forEach((line, index) => {
    for (const match of line.matchAll(/[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*/gu)) {
      if (checked(match[0])) found.push({ word: match[0], line: index + 1 });
    }
  });
  return found;
}

/** Reads the list of allowed words; returns the words and the problems of the list (order, repeats, spaces). */
export function parseWordList(text, file = "words.txt") {
  const list = text.replace(/\r\n/g, "\n").split("\n");
  const allowed = new Set();
  const problems = [];
  let previous = null;
  list.forEach((raw, index) => {
    if (index === list.length - 1 && raw === "") return;
    const word = raw.trim();
    const line = index + 1;
    if (!word || word !== raw || /\s/.test(word)) problems.push({ file, line, level: "error", message: `"${raw}" is not one word on its own line` });
    else if (allowed.has(word)) problems.push({ file, line, level: "error", message: `"${word}" is listed twice` });
    else if (previous !== null && compareWords(previous, word) > 0) problems.push({ file, line, level: "error", message: `"${word}" is not sorted, it belongs before "${previous}"` });
    if (word) {
      allowed.add(word);
      previous = word;
    }
  });
  return { allowed, problems };
}

/** Order of the word list: Bulgarian alphabet, ignoring case first, then lower case before capital. */
export const compareWords = (a, b) => a.localeCompare(b, "bg", { sensitivity: "base" }) || a.localeCompare(b, "bg", { caseFirst: "lower" });

/** Whether the list allows a word: as written, or a listed lower case word with a capital first letter. */
export function isAllowed(word, allowed) {
  if (allowed.has(word)) return true;
  const lower = word[0].toLowerCase() + word.slice(1);
  if (allowed.has(lower)) return true;
  // A hyphenated word is right when each of its parts is allowed.
  return word.includes("-") && word.split("-").every((part) => !checked(part) || isAllowed(part, allowed));
}

/**
 * Asks Hunspell about words. Returns a map word to `{ ok, suggestions }`, or null when Hunspell or the
 * dictionary is not installed. A hyphenated word the dictionary lacks is right when each of its parts is right.
 */
export function hunspell(list, { dictionary = DICTIONARY, run = spawnSync } = {}) {
  const ask = [...new Set(list.flatMap((word) => [word, ...(word.includes("-") ? word.split("-").filter(checked) : [])]))];
  const done = run("hunspell", ["-a", "-d", dictionary], { input: ask.map((word) => `^${word}\n`).join(""), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (done.error || done.status !== 0 || /can't open/i.test(done.stderr ?? "")) return null;
  const answers = parseHunspell(done.stdout);
  if (answers.length !== ask.length) return null;
  const known = new Map(ask.map((word, i) => [word, answers[i]]));
  return new Map(
    list.map((word) => {
      const own = known.get(word);
      if (own.ok || !word.includes("-")) return [word, own];
      const parts = word.split("-").filter(checked);
      return [word, parts.every((part) => known.get(part).ok) ? { ok: true, suggestions: [] } : own];
    }),
  );
}

/** Parses the answers of `hunspell -a`, one per input line of one word: `*`, `+`, `-` right, `&`, `#` wrong. */
export function parseHunspell(output) {
  const answers = [];
  const lines = output.split("\n").slice(1); // the first line names the version
  let current = null;
  for (const line of lines) {
    if (line === "") {
      if (current) answers.push(current);
      current = null;
    } else if (!current) {
      const suggestions = line.startsWith("&") ? line.slice(line.indexOf(":") + 1).split(",").map((s) => s.trim()).filter(Boolean) : [];
      current = { ok: /^[*+-]/.test(line), suggestions };
    }
  }
  return answers;
}

/**
 * Spelling findings of the sections in the format of check.mjs. `lookup(words)` answers like `hunspell`;
 * when it returns null, spelling is not checked: a warning, or an error when `required` (in CI).
 */
export function checkSpelling({ sections, wordList = "", wordsFile = "words.txt", lookup = hunspell, required = false }) {
  const { allowed, problems } = parseWordList(wordList, wordsFile);
  const findings = [...problems];
  const occurrences = sections.filter((s) => s.text).flatMap((s) => words(s.text).map((w) => ({ ...w, file: s.file })));
  const unknown = [...new Set(occurrences.map((o) => o.word).filter((word) => !isAllowed(word, allowed)))];
  const answers = unknown.length ? lookup(unknown) : new Map();
  if (!answers) {
    findings.push({ file: wordsFile, line: 1, level: required ? "error" : "warning", message: `spelling was not checked: Hunspell with the dictionary ${DICTIONARY} is not installed (${INSTALL})` });
    return findings;
  }
  for (const { word, line, file } of occurrences) {
    const answer = answers.get(word);
    if (!answer || answer.ok) continue;
    const hint = answer.suggestions.length ? `; suggestions: ${answer.suggestions.slice(0, 5).join(", ")}` : "; no suggestions";
    findings.push({ file, line, level: "error", message: `spelling: "${word}" is not in the dictionary${hint} (a right word goes into ${wordsFile})` });
  }
  return findings;
}
