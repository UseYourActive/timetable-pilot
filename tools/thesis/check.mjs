// The rules of thesis/rules.md that a script can check. Every finding names file and line.
import { execFileSync } from "node:child_process";
import { citations, references } from "./sections.mjs";
import { number } from "./docx.mjs";

/** Words per page of Normal text: 13 pt on exactly 17 pt, 159 mm wide, about 40 lines of 10 words. */
export const WORDS_PER_PAGE = 400;
const TOLERANCE = 0.25;
const MARK = /\[АВТОР:/g;

export const format = (f) => `${f.file}:${f.line}: ${f.level}: ${f.message}`;

/** Page targets from the outline table: section number to pages. */
export function outlinePages(outline) {
  const pages = new Map();
  for (const line of outline.split("\n")) {
    const match = /^\|\s*\**\s*(\d+(?:\.\d+)*)\s[^|]*\|\s*\**([\d.]+)\**\s*\|/.exec(line);
    if (match) pages.set(match[1], Number(match[2]));
  }
  return pages;
}

/** Planned figures from the column "Figures" of the outline table, when it has one: section number to count. */
export function outlineFigures(outline) {
  const figures = new Map();
  let column = -1;
  for (const line of outline.split("\n")) {
    const cells = line.split("|").slice(1, -1).map((c) => c.replace(/\*/g, "").trim());
    if (cells[0] === "Part") column = cells.indexOf("Figures");
    const match = /^(\d+(?:\.\d+)*)\s/.exec(cells[0] ?? "");
    if (match && column > 0 && /^\d+$/.test(cells[column] ?? "")) figures.set(match[1], Number(cells[column]));
  }
  return figures;
}

/** Table Text is 13 pt Times New Roman; a letter is about 0.55 em, a cell loses about 0.19 cm to its margins. */
const CELL_MARGIN_TWIPS = 216;
export const lettersPerColumn = (columns) => Math.floor((9026 / columns - CELL_MARGIN_TWIPS) / 20 / (13 * 0.55));

/** Words of a table that are longer than their column holds, so that Word breaks them in the middle. */
export function brokenWords(block) {
  const columns = block.rows[0]?.length ?? 1;
  const room = lettersPerColumn(columns);
  const words = [];
  for (const row of block.rows) {
    for (const cell of row) {
      for (const word of cell.replace(/\[@[^\]]*\]/g, "[1]").split(/\s+|(?<=[–-])/)) {
        if ([...word.replace(/\*/g, "")].length > room) words.push(word);
      }
    }
  }
  return { room, words };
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
export function check({ sections, sources, outline, template, exists, lastChange, cover = {}, coverFile = "cover.json", final = false }) {
  const findings = [];
  const add = (file, line, level, message) => findings.push({ file, line, level, message });
  for (const [key, value] of Object.entries(cover)) {
    if (/^\[.*\]$/.test(String(value))) add(coverFile, 1, final ? "error" : "warning", `${key} is still the placeholder of the template`);
  }
  const targets = outlinePages(outline);
  const plannedFigures = outlineFigures(outline);
  const { objects } = number(sections);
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
      if (estimate > planned * (1 + TOLERANCE)) add(file, 1, final ? "error" : "warning", `about ${estimate.toFixed(1)} pages, planned ${planned}`);
      else if (final && estimate < planned * (1 - TOLERANCE)) add(file, 1, "warning", `about ${estimate.toFixed(1)} pages, planned ${planned}`);
    }
    // Figures against the outline, and words wider than their table column.
    const figures = section.blocks.filter((b) => b.type === "figure").length;
    const wanted = plannedFigures.get(section.section);
    if (wanted !== undefined && figures < wanted) add(file, 1, "warning", `${figures} figures, the outline plans at least ${wanted}`);
    for (const block of section.blocks.filter((b) => b.type === "table" && b.rows.length)) {
      const { room, words } = brokenWords(block);
      if (words.length) add(file, block.line, "warning", `table has ${block.rows[0].length} columns of ${room} letters; Word breaks ${words.slice(0, 3).join(", ")}`);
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
    // Sources of the repository that changed after the section.
    const written = lastChange(file);
    for (const path of meta.sources ?? []) {
      if (exists(path) && lastChange(path) > written) add(file, 1, "warning", `${path} changed after the section; read it again`);
    }
  }
  for (const source of sources.values()) {
    if (!cited.has(source.key)) add(source.file, source.line, "warning", `source ${source.key} is never cited`);
  }
  return findings;
}
