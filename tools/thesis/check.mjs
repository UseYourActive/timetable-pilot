// The rules of thesis/rules.md that a script can check. Every finding names file and line.
import { execFileSync } from "node:child_process";
import { citations, isWritten, outlineParts, references } from "./sections.mjs";
import { columnRoom, columnWidths, letters, number, tableWords } from "./docx.mjs";

/** Words per page of Normal text: 13 pt on exactly 17 pt, 159 mm wide, about 40 lines of 10 words. */
export const WORDS_PER_PAGE = 400;
/** The minimum for a master's degree without appendices (thesis/template.md, "Изискван обем"). */
export const MIN_PAGES = 120;
/** Appendix А, the source code, has at most 30 pages (thesis/template.md, "Приложение А Изходен код"). */
export const SOURCE_CODE_PAGES = 30;
/** Sections with an upper limit in thesis/rules.md; others may be longer than planned. */
const LIMITED = new Set(["1", "2.5", "6"]);
const TOLERANCE = 0.25;
const MARK = /\[АВТОР:/g;

export const format = (f) => `${f.file}:${f.line}: ${f.level}: ${f.message}`;

/** Page targets from the outline table: section number to pages. */
export function outlinePages(outline) {
  return new Map(outlineParts(outline).map((part) => [part.section, part.pages]));
}

/**
 * Words of a table that are longer than the column the Word build gives them (`columnWidths`), so that Word
 * breaks them in the middle. `column` and `room` are those of the first broken word; `rooms` holds every column.
 */
export function brokenWords(block) {
  const rooms = columnWidths(block.rows).map(columnRoom);
  const words = [];
  let column;
  for (const row of block.rows) {
    row.forEach((cell, c) => {
      for (const word of tableWords(cell)) {
        if (letters(word) > rooms[c]) {
          words.push(word);
          column ??= c;
        }
      }
    });
  }
  return { column, room: rooms[column], rooms, words };
}

/** Estimated printed pages of a section. */
export function estimatePages(section) {
  let pages = 0;
  for (const block of section.blocks) {
    if (block.type === "figure") pages += 0.4;
    else if (block.type === "table") pages += 0.05 * (block.rows.length + 1);
    else if (block.type === "listing") pages += 0.04 * (block.code.length + 2);
    else if (block.type === "equation") pages += 0.06;
    else if (block.type === "heading") pages += 0.06;
    else pages += (block.text.split(/\s+/).filter(Boolean).length + 4) / WORDS_PER_PAGE;
  }
  return pages;
}

const normalize = (text) => text.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The text without HTML comments, each replaced by a line break so that lines keep their style marks.
 * A comment may span lines and may end in `--!>`; one that is never closed runs to the end, as in a browser.
 * The text is scanned once from left to right, so no `<!--` is left behind.
 */
export function stripComments(text) {
  const close = /--!?>/g;
  let result = "";
  let from = 0;
  for (let start = text.indexOf("<!--"); start !== -1; start = text.indexOf("<!--", from)) {
    result += text.slice(from, start) + "\n";
    close.lastIndex = start + 4;
    const end = close.exec(text);
    if (!end) return result;
    from = end.index + end[0].length;
  }
  return result + text.slice(from);
}

/** Sentences of the template text long enough to be recognised when copied. */
export function templateSentences(template) {
  const sentences = new Set();
  for (const raw of stripComments(template).split("\n")) {
    const line = raw.replace(/^\[[^\]]+\]\s*/, "");
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      // Headings have no final stop; a heading of the template is also a heading of the thesis.
      if (/[.!?]$/.test(sentence) && sentence.split(/\s+/).length >= 6) sentences.add(normalize(sentence));
    }
  }
  return [...sentences];
}

function lineOf(section, index) {
  return section.text.slice(0, index).split("\n").length;
}

/** All text of a block that is printed, without the code of a listing. */
const blockText = (block) => [block.text, block.caption, ...(block.rows ?? []).flat()].filter(Boolean).join("\n");

/** The line of the first comment opener at or after the start of a block, or the start of the block. */
function commentLine(section, block) {
  const lines = section.text.split("\n");
  const at = lines.findIndex((line, index) => index >= block.line - 1 && line.includes("<!--"));
  return at === -1 ? block.line : at + 1;
}

/** Last change of a path in seconds: now when it has uncommitted changes, otherwise its last commit. */
export function gitLastChange(path) {
  try {
    if (execFileSync("git", ["status", "--porcelain", "--", path], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()) return Date.now() / 1000;
    const time = execFileSync("git", ["log", "-1", "--format=%ct", "--", path], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return time ? Number(time) : Date.now() / 1000;
  } catch {
    return Date.now() / 1000;
  }
}

/**
 * Checks the sections. `exists(path)` and `lastChange(path)` are injected so that tests need no files.
 * Returns findings `{ file, line, level, message }`; `final` turns the marks of the author into errors.
 */
export function check({ sections, sources, outline, template, exists, lastChange, cover = {}, coverFile = "cover.json", final = false, minPages = MIN_PAGES }) {
  const findings = [];
  const add = (file, line, level, message) => findings.push({ file, line, level, message });
  for (const [key, value] of Object.entries(cover)) {
    if (/^\[.*\]$/.test(String(value))) add(coverFile, 1, final ? "error" : "warning", `${key} is still the placeholder of the template`);
  }
  const targets = outlinePages(outline);
  const { objects } = number(sections);
  // A label used twice: every reference would show the number of only one of the two objects.
  const labelled = new Map();
  for (const { file, blocks } of sections) {
    for (const { id, line } of blocks) {
      if (!id) continue;
      if (labelled.has(id)) add(file, line, "error", `${id} is already the label of an object in ${labelled.get(id)}`);
      else labelled.set(id, `${file}:${line}`);
    }
  }
  const mentioned = new Set(sections.flatMap((s) => references(s.text)));
  const cited = new Set();
  const sentences = templateSentences(template);

  for (const section of sections) {
    const { file, meta } = section;
    // Pages against the outline.
    const target = targets.get(section.section);
    if (!section.section) add(file, 1, "error", "front matter has no section");
    if (meta.pages === undefined || Number.isNaN(meta.pages)) add(file, 1, "warning", "front matter has no pages");
    else if (target !== undefined && meta.pages !== target) add(file, 1, "warning", `pages ${meta.pages}, the outline plans ${target}`);
    const planned = meta.pages ?? target;
    if (planned) {
      const estimate = estimatePages(section);
      if (estimate > planned * (1 + TOLERANCE)) add(file, 1, final && LIMITED.has(section.section) ? "error" : "warning", `about ${estimate.toFixed(1)} pages, planned ${planned}`);
      else if (final && estimate < planned * (1 - TOLERANCE)) add(file, 1, "warning", `about ${estimate.toFixed(1)} pages, planned ${planned}`);
    }
    if (section.section === "А" && estimatePages(section) > SOURCE_CODE_PAGES) {
      add(file, 1, "error", `appendix А is about ${estimatePages(section).toFixed(1)} pages, at most ${SOURCE_CODE_PAGES} are allowed`);
    }
    // Words wider than their table column (figures against the outline are checked per part below).
    for (const block of section.blocks.filter((b) => b.type === "table" && b.rows.length)) {
      const { column, room, words } = brokenWords(block);
      if (words.length) add(file, block.line, "warning", `table column ${column + 1} has room for ${room} letters; Word breaks ${words.slice(0, 3).join(", ")}`);
    }
    // Objects that are not mentioned, and mentions of objects that do not exist.
    for (const block of section.blocks) {
      if (["figure", "table", "listing", "equation"].includes(block.type) && block.number && !block.id) {
        add(file, block.line, "error", `${block.type} has no id, so the text cannot mention it`);
      } else if (block.id && !mentioned.has(block.id)) {
        add(file, block.line, "error", `${block.id} is not mentioned in the text`);
      }
    }
    for (const match of section.text.matchAll(/(?<!\w)@((?:fig|tbl|lst|eq):[\w-]+)/g)) {
      if (!objects.has(match[1])) add(file, lineOf(section, match.index), "error", `${match[1]} does not exist`);
    }
    // Sources: cited but not listed, and files of the repository that do not exist.
    for (const match of section.text.matchAll(/\[(@[\w-]+(?:\s*;\s*@[\w-]+)*)\]/g)) {
      for (const key of citations(match[0])) {
        cited.add(key);
        if (!sources.has(key)) add(file, lineOf(section, match.index), "error", `source ${key} is not in sources.md`);
      }
    }
    for (const path of meta.sources ?? []) {
      if (!exists(path)) add(file, 1, "error", `source file ${path} does not exist`);
    }
    // Sample text of the template.
    const text = normalize(section.text);
    for (const sentence of sentences) {
      const at = text.indexOf(sentence);
      if (at >= 0) {
        const original = section.text.toLowerCase().indexOf(sentence.split(" ").slice(0, 3).join(" "));
        add(file, original >= 0 ? lineOf(section, original) : 1, "error", `sample text of the template: "${sentence.slice(0, 60)}…"`);
      }
    }
    // Marks of the author.
    for (const match of section.text.matchAll(MARK)) {
      add(file, lineOf(section, match.index), final ? "error" : "warning", "mark [АВТОР: …] is left");
    }
    // HTML comments that would be printed: everything but the code of a listing reaches the document.
    for (const block of section.blocks) {
      if (block.type === "listing" || !blockText(block).includes("<!--")) continue;
      add(file, commentLine(section, block), "error", "an HTML comment is left in the text; put it on a line of its own");
    }
    // Sources of the repository that changed after the section.
    const written = lastChange(file);
    for (const path of meta.sources ?? []) {
      if (exists(path) && lastChange(path) > written) add(file, 1, "warning", `${path} changed after the section; read it again`);
    }
  }
  for (const source of sources.values()) {
    if (!cited.has(source.key)) add(source.file, source.line, "warning", `source ${source.key} is never cited`);
  }
  // Figures against the outline, for parts that are written. A chapter without parts counts itself.
  const state = thesisState({ sections, outline });
  for (const part of state.parts) {
    if (!part.written) {
      if (final) add("outline.md", 1, "error", `${part.section} ${part.title} is not written`);
      continue;
    }
    if (part.figures < part.plannedFigures) add(part.file, 1, final ? "error" : "warning", `${part.figures} figures, the outline plans at least ${part.plannedFigures}`);
  }
  if (final && state.pages < minPages) add("outline.md", 1, "error", `about ${Math.floor(state.pages)} pages in the chapters, at least ${minPages} are required`);
  return findings;
}

/**
 * The state of the thesis against the outline, the numbers of the check: estimated pages of the chapters, and per
 * part of the outline without subparts whether it is written, its estimated pages and its figures against the plan.
 */
export function thesisState({ sections, outline }) {
  const all = outlineParts(outline);
  const parts = all.filter((part) => !all.some((p) => p.section.startsWith(`${part.section}.`))).map((part) => {
    const own = sections.filter((s) => s.section === part.section || s.section.startsWith(`${part.section}.`));
    return {
      section: part.section,
      title: part.title,
      written: isWritten(part.section, sections),
      file: own[0]?.file ?? null,
      plannedPages: part.pages,
      pages: own.reduce((sum, s) => sum + estimatePages(s), 0),
      plannedFigures: part.figures,
      figures: own.flatMap((s) => s.blocks).filter((b) => b.type === "figure").length,
    };
  });
  const pages = sections.filter((s) => /^\d/.test(s.section ?? "")).reduce((sum, s) => sum + estimatePages(s), 0);
  return { pages, minPages: MIN_PAGES, parts };
}
