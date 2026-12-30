// Reads the Markdown section files of the thesis into blocks with their line numbers.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const APPENDIX = /^[А-Я]$/u;

/** Parses the small YAML subset used in front matter: scalars, quoted strings and flow lists. */
export function parseFrontMatter(text) {
  const data = {};
  for (const raw of text.split("\n")) {
    const match = /^(\w+):\s*(.*)$/.exec(raw.trim());
    if (!match) continue;
    const value = match[2].trim();
    if (value.startsWith("[")) {
      data[match[1]] = value.replace(/^\[|\]$/g, "").split(",").map(unquote).filter(Boolean);
    } else {
      data[match[1]] = unquote(value);
    }
  }
  if (data.pages !== undefined) data.pages = Number(data.pages);
  return data;
}

function unquote(value) {
  return value.trim().replace(/^(['"])(.*)\1$/, "$2");
}

const ID = String.raw`\{#((?:fig|tbl|lst|eq):[\w-]+)\}`;
const FIGURE = new RegExp(String.raw`^!\[(.*)\]\(([^)]+)\)\s*(?:${ID})?\s*$`);
const CAPTION = new RegExp(String.raw`^(Table|Listing):\s*(.*?)\s*(?:${ID})?\s*$`);
const EQUATION = new RegExp(String.raw`^\$\$(.+)\$\$\s*(?:${ID})?\s*$`);

/**
 * Index of the line after HTML comments that start line `i` and end a line, or -1 when there is none.
 * A comment may span lines and may end in `--!>`, which browsers also accept. The text is scanned, not
 * stripped, so no half comment can be left behind.
 */
function commentEnd(lines, i) {
  if (!lines[i].trim().startsWith("<!--")) return -1;
  const text = lines.slice(i).join("\n");
  const close = /--!?>/g;
  let start = text.indexOf("<!--");
  for (;;) {
    close.lastIndex = start + 4;
    const end = close.exec(text);
    if (!end) return -1;
    const after = end.index + end[0].length;
    const newline = text.indexOf("\n", after);
    const lineEnd = newline === -1 ? text.length : newline;
    const rest = text.slice(after, lineEnd).trim();
    if (rest === "") return i + text.slice(0, lineEnd).split("\n").length;
    if (!rest.startsWith("<!--")) return -1;
    start = text.indexOf("<!--", after);
  }
}

/** Splits the body of a section into blocks. Each block keeps the line where it starts. */
export function parseBody(text, firstLine = 1) {
  const lines = text.split("\n");
  const blocks = [];
  let pendingCaption = null;
  let i = 0;
  const lineOf = (index) => firstLine + index;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === "") { i++; continue; }
    const afterComment = commentEnd(lines, i);
    if (afterComment !== -1) { i = afterComment; continue; }
    let match;
    if ((match = /^(#{1,4})\s+(.*)$/.exec(trimmed))) {
      blocks.push({ type: "heading", level: match[1].length, text: match[2], line: lineOf(i) });
      i++;
    } else if ((match = CAPTION.exec(trimmed))) {
      pendingCaption = { kind: match[1] === "Table" ? "tbl" : "lst", caption: match[2], id: match[3], line: lineOf(i) };
      i++;
    } else if (trimmed.startsWith("```")) {
      const start = i;
      const include = parseInclude(trimmed.slice(3));
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i++]);
      i++;
      const caption = pendingCaption?.kind === "lst" ? pendingCaption : null;
      if (caption) pendingCaption = null;
      blocks.push({ type: "listing", code, caption: caption?.caption, id: caption?.id, line: caption?.line ?? lineOf(start), ...(include && { include }) });
    } else if (trimmed.startsWith("|")) {
      const start = i;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
        if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) rows.push(cells);
        i++;
      }
      const caption = pendingCaption?.kind === "tbl" ? pendingCaption : null;
      if (caption) pendingCaption = null;
      blocks.push({ type: "table", rows, caption: caption?.caption, id: caption?.id, line: caption?.line ?? lineOf(start) });
    } else if ((match = FIGURE.exec(trimmed))) {
      blocks.push({ type: "figure", caption: match[1], path: match[2], id: match[3], line: lineOf(i) });
      i++;
    } else if ((match = EQUATION.exec(trimmed))) {
      blocks.push({ type: "equation", text: match[1].trim(), id: match[2], line: lineOf(i) });
      i++;
    } else if ((match = /^(-|\d+\.)\s+(.*)$/.exec(trimmed))) {
      blocks.push({ type: "item", numbered: match[1] !== "-", marker: match[1], text: match[2], line: lineOf(i) });
      i++;
      while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !lines[i].trim().startsWith("<!--")) blocks.at(-1).text += " " + lines[i++].trim();
    } else {
      const start = i;
      const parts = [];
      while (i < lines.length && lines[i].trim() !== "" && !/^(#{1,4}\s|```|\||!\[|\$\$|-\s|\d+\.\s|(Table|Listing):|<!--)/.test(lines[i].trim())) {
        parts.push(lines[i++].trim());
      }
      if (parts.length === 0) parts.push(lines[i++].trim());
      blocks.push({ type: "paragraph", text: parts.join(" "), line: lineOf(start) });
    }
  }
  return blocks;
}

/**
 * The source of a listing that is copied from the code, from the info string of its fence:
 * ```java include=path/File.java from="first line text" to="last line text"
 * `path` is relative to the repository; the listing runs from the first line that contains `from` to the next
 * line (from there on) that contains `to`. Without `from` the whole file is copied.
 */
export function parseInclude(info) {
  const path = /(?:^|\s)include=(\S+)/.exec(info);
  if (!path) return null;
  const quoted = (name) => new RegExp(String.raw`(?:^|\s)${name}="((?:[^"\\]|\\.)*)"`).exec(info)?.[1].replace(/\\(.)/g, "$1");
  return { path: path[1], from: quoted("from"), to: quoted("to") };
}

/** The most lines a listing may copy from the code: more means that the text of `to` has moved, not that a reader wants them. */
export const LISTING_LINES = 60;

/** The lines a listing copies from the code; throws with file and line of the section when they are not found or too many. */
export function includedLines(include, read, where = "") {
  let text;
  try {
    text = read(include.path);
  } catch {
    throw new Error(`${where}: the listing refers to ${include.path}, which does not exist`);
  }
  const lines = text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  let first = 0;
  let last = lines.length - 1;
  if (include.from !== undefined) {
    first = lines.findIndex((line) => line.includes(include.from));
    if (first === -1) throw new Error(`${where}: the listing starts at "${include.from}", which ${include.path} no longer contains`);
    last = first;
  }
  if (include.to !== undefined) {
    last = lines.findIndex((line, i) => i >= first && line.includes(include.to));
    if (last === -1) throw new Error(`${where}: the listing ends at "${include.to}", which ${include.path} no longer contains after its start`);
  }
  const part = lines.slice(first, last + 1);
  if (part.length > LISTING_LINES) {
    const hint = include.to === undefined ? "choose a part with from and to" : `the text of to ("${include.to}") may have moved`;
    throw new Error(`${where}: the listing copies ${part.length} lines of ${include.path}, at most ${LISTING_LINES} are allowed; ${hint}`);
  }
  const indent = Math.min(...part.filter((line) => line.trim()).map((line) => /^\s*/.exec(line)[0].length));
  return part.map((line) => line.slice(indent).replace(/\s+$/, ""));
}

/** Fills the listings that are copied from the code; `read(path)` reads a file of the repository. */
export function resolveListings(sections, read) {
  for (const section of sections) {
    for (const block of section.blocks) {
      if (block.type === "listing" && block.include) block.code = includedLines(block.include, read, `${section.file}:${block.line}`);
    }
  }
  return sections;
}

/** Parses one section file. */
export function parseSection(text, file) {
  const normalized = text.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(normalized);
  const meta = match ? parseFrontMatter(match[1]) : {};
  const offset = match ? match[0].split("\n").length - (match[0].endsWith("\n") ? 1 : 0) : 0;
  const body = match ? normalized.slice(match[0].length) : normalized;
  const section = String(meta.section ?? "");
  return { file, meta, section, appendix: APPENDIX.test(section), blocks: parseBody(body, offset + 1), text: normalized };
}

/** Orders sections: chapters by number, then appendices by letter. */
export function compareSections(a, b) {
  if (a.appendix !== b.appendix) return a.appendix ? 1 : -1;
  if (a.appendix) return a.section.localeCompare(b.section, "bg");
  const left = a.section.split(".").map(Number);
  const right = b.section.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? -1) - (right[i] ?? -1);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Reads all section files of a directory. */
export function readSections(dir, base = dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => parseSection(readFileSync(join(dir, name), "utf8"), join(base, name)))
    .sort(compareSections);
}

/** The numbered parts of the outline table in their order: number, title, pages and least number of figures. */
export function outlineParts(outline) {
  return outline.split("\n").flatMap((line) => {
    const match = /^\|\s*\**\s*(\d+(?:\.\d+)*)\s([^|]*?)\**\s*\|\s*\**([\d.]+)\**\s*\|(?:\s*\**(\d+)\**\s*\|)?/.exec(line);
    return match ? [{ section: match[1], title: match[2].replace(/\s*\([^)]*\)\s*$/, "").trim(), pages: Number(match[3]), figures: Number(match[4] ?? 0) }] : [];
  });
}

/** Whether a part of the outline has text: its own file, or files of its subsections. */
export const isWritten = (part, sections) => sections.some((s) => s.section === part || s.section.startsWith(`${part}.`));

export const NOT_WRITTEN = "[Тази част още не е написана.]";

/**
 * The sections with a heading for every part that is not written yet. Word counts the headings, so without them
 * chapter 2 would be called "Глава 1", while its tables are "Таблица 2.1".
 */
export function withUnwritten(sections, outline) {
  const gaps = [];
  for (const { section, title } of outlineParts(outline)) {
    const chapter = !section.includes(".");
    const written = isWritten(section, sections);
    const titled = sections.some((s) => s.section.split(".")[0] === section && s.blocks.some((b) => b.type === "heading" && b.level === 1));
    if (chapter ? titled : written) continue;
    const level = Math.min(section.split(".").length, 3); // 1 chapter, 2 section, 3 subsection
    const blocks = [{ type: "heading", level, text: title, line: 1 }];
    if (!written) blocks.push({ type: "paragraph", text: NOT_WRITTEN, line: 1 });
    gaps.push({ file: "outline.md", meta: {}, section, appendix: false, blocks, text: "" });
  }
  return [...sections, ...gaps].sort(compareSections);
}

/** Reads the list of sources: lines `- [key] entry`. */
export function parseSources(text, file = "sources.md") {
  const sources = new Map();
  text.replace(/\r\n/g, "\n").split("\n").forEach((line, index) => {
    const match = /^-\s+\[([\w-]+)\]\s+(.+)$/.exec(line.trim());
    if (match) sources.set(match[1], { key: match[1], text: match[2], file, line: index + 1 });
  });
  return sources;
}

/** All citation keys of a text, as in `[@uml]` or `[@uml; @sparx]`. */
export function citations(text) {
  const keys = [];
  for (const group of text.matchAll(/\[(@[\w-]+(?:\s*;\s*@[\w-]+)*)\]/g)) {
    for (const key of group[1].split(";")) keys.push(key.trim().slice(1));
  }
  return keys;
}

/** All cross-references of a text, as in `@fig:classes`. */
export function references(text) {
  return [...text.matchAll(/(?<!\w)@((?:fig|tbl|lst|eq):[\w-]+)/g)].map((match) => match[1]);
}
