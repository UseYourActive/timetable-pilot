#!/usr/bin/env node
// Renders every PlantUML diagram of the thesis to SVG and PNG and checks the result (ADR 0016).
// Usage: node tools/thesis/diagrams.mjs [--dir thesis/diagrams]
// Fails when a diagram does not render, when its text would print smaller than 9 pt on A4,
// when it uses a colour other than black and white, when its text is not Bulgarian,
// or when a start or end symbol is not filled.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_FIGURE_HEIGHT_PX } from "./docx.mjs";

const here = dirname(fileURLToPath(import.meta.url));

export const PLANTUML = {
  version: "1.2026.10",
  sha256: "71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e",
};
const TEXT_WIDTH_PX = 9026 / 15; // the text width of the template (159.2 mm) at 96 dpi, as tools/thesis/docx.mjs places images
export const MIN_PRINTED_PT = 9;
// Marker colour for UML extension arrows (profile diagrams): PlantUML draws every triangle head hollow,
// the post-processing fills the heads drawn in this colour.
export const EXTENSION_COLOUR = "#010101";
const ALLOWED_COLOURS = new Set(["#000", "#000000", "#fff", "#ffffff", "none", "transparent", EXTENSION_COLOUR]);
// UML 2.5.1 keywords and operators that stay in English in any language.
const UML_KEYWORDS = new Set([
  "sd", "ref", "alt", "opt", "loop", "par", "break", "critical", "neg", "seq", "strict", "assert", "ignore", "consider",
  "else", "include", "extend", "import", "access", "merge", "apply", "use", "create", "destroy", "metaclass", "stereotype",
  "profile", "component", "interface", "artifact", "device", "executionEnvironment", "manifest", "deploy", "abstract",
  "enumeration", "datatype", "primitive", "signal", "actor", "subsystem", "entry", "exit", "do", "after", "when", "all",
  "and", "or", "not", "true", "false", "null", "self", "new", "void", "int", "String", "long", "boolean", "ms", "s", "h", "min",
]);

const RETRIED = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Downloads a file. Maven Central answers 429 when many runners download at once, so a rate limit,
 * a server error or a failed connection is tried again after 1, 2, 4, 8 and 16 s (the Retry-After header wins if shorter
 * than 30 s). Four tries within 7 s were not enough on CI; there the jar is also kept in the Actions cache.
 */
export async function download(url, { fetchImpl = fetch, tries = 6, wait = sleep, delayMs = 1000 } = {}) {
  let last = "";
  for (let attempt = 1; attempt <= tries; attempt++) {
    let response;
    try {
      response = await fetchImpl(url);
    } catch (error) {
      last = error.message;
    }
    if (response?.ok) return Buffer.from(await response.arrayBuffer());
    if (response) {
      last = String(response.status);
      if (!RETRIED.has(response.status)) break;
    }
    if (attempt < tries) {
      const after = Number(response?.headers?.get?.("retry-after"));
      await wait(after > 0 && after <= 30 ? after * 1000 : delayMs * 2 ** (attempt - 1));
    }
  }
  throw new Error(`download of PlantUML failed: ${last} ${url}`);
}

export async function plantumlJar() {
  if (process.env.PLANTUML_JAR) return process.env.PLANTUML_JAR;
  const jar = join(here, ".cache", `plantuml-${PLANTUML.version}.jar`);
  // No check before the write, so that the file cannot change in between (CodeQL js/file-system-race, #329):
  // the jar of an earlier run is read and must have the expected hash, otherwise it is downloaded again.
  const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
  let cached = null;
  try {
    cached = readFileSync(jar);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (!cached || sha256(cached) !== PLANTUML.sha256) {
    mkdirSync(dirname(jar), { recursive: true });
    const url = `https://repo1.maven.org/maven2/net/sourceforge/plantuml/plantuml/${PLANTUML.version}/plantuml-${PLANTUML.version}.jar`;
    const bytes = await download(url);
    const hash = sha256(bytes);
    if (hash !== PLANTUML.sha256) throw new Error(`PlantUML jar has sha256 ${hash}, expected ${PLANTUML.sha256}`);
    writeFileSync(jar, bytes);
  }
  return jar;
}

export function listDiagrams(dir) {
  const found = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...listDiagrams(path));
    else if (name.endsWith(".puml")) found.push(path);
  }
  return found;
}

function plantuml(jar, args) {
  return spawnSync("java", ["-Djava.awt.headless=true", "-jar", jar, "-charset", "UTF-8", "-failfast2", ...args], { encoding: "utf8" });
}

/** Fills the triangle heads of extension arrows and turns their marker colour into black. */
export function fillExtensionHeads(svg) {
  return svg
    .replace(/<polygon([^>]*)fill="none"([^>]*stroke:#010101[^>]*)\/>/g, '<polygon$1fill="#000000"$2/>')
    .replaceAll(`stroke:${EXTENSION_COLOUR}`, "stroke:#000000");
}

const decode = (text) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

// A word in Latin letters is allowed when it is a UML keyword, an acronym, or a name from code or a file name.
function isCodeOrKeyword(word) {
  return UML_KEYWORDS.has(word) || word.length === 1 || /^[A-Z0-9]{2,}$/.test(word) || /[./_\-\d()]/.test(word) ||
    /[a-z][A-Z]/.test(word) || /^[«<]/.test(word);
}

/** Checks a rendered SVG; returns a list of problems. */
export function checkSvg(svg, source = "") {
  const latin = new Set((/^\s*'\s*латиница:(.*)$/m.exec(source)?.[1] ?? "").split(/[\s,]+/).filter(Boolean));
  const problems = [];
  const width = Number(/<svg[^>]*\swidth="([\d.]+)px"/.exec(svg)?.[1] ?? /viewBox="[\d.]+ [\d.]+ ([\d.]+)/.exec(svg)?.[1]);
  if (!width) return ["the SVG has no width"];
  // A figure higher than its page is made smaller by docx.mjs, and its text with it.
  const height = Number(/<svg[^>]*\sheight="([\d.]+)px"/.exec(svg)?.[1] ?? /viewBox="[\d.]+ [\d.]+ [\d.]+ ([\d.]+)/.exec(svg)?.[1] ?? 0);
  const scale = Math.min(1, TEXT_WIDTH_PX / width, height ? MAX_FIGURE_HEIGHT_PX / height : 1);
  const texts = [...svg.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)].map(([, attributes, content]) => ({ attributes, content: decode(content) }));
  for (const { attributes, content } of texts) {
    const size = Number(/font-size="([\d.]+)"/.exec(attributes)?.[1]);
    const printed = size * 0.75 * scale;
    if (printed < MIN_PRINTED_PT - 1e-9) {
      problems.push(`"${content}" prints at ${printed.toFixed(1)} pt (font ${size}px, ${width}x${height}px), at least ${MIN_PRINTED_PT} pt needed`);
    }
    const fill = /fill="([^"]+)"/.exec(attributes)?.[1]?.toLowerCase() ?? "#000";
    if (fill !== "#000" && fill !== "#000000") problems.push(`"${content}" is not black (${fill})`);
    for (const token of content.split(/\s+/)) {
      const word = token.replace(/^[^A-Za-z«<]+|[^A-Za-z0-9»>]+$/g, "");
      if (!/[A-Za-z]/.test(word) || latin.has(word) || isCodeOrKeyword(word) || /[./_]/.test(token)) continue;
      if (/[«<]{1,2}[^»>]*$/.test(content.slice(0, content.indexOf(token)))) continue; // inside a stereotype
      problems.push(`"${content}" has the word "${word}" that is not Bulgarian (allowed: UML keywords, stereotypes, names from code, ' латиница: list)`);
    }
  }
  problems.push(...crossedTexts(svg), ...hollowSymbols(svg));
  if (texts.length > 0 && !texts.some(({ content }) => /[А-Яа-я]/.test(content))) problems.push("no Bulgarian text");
  for (const [, colour] of svg.matchAll(/(?:fill|stroke|stop-color)(?:="|:)\s*(#[0-9A-Fa-f]{3,8}|[a-z]+)/g)) {
    if (!ALLOWED_COLOURS.has(colour.toLowerCase())) problems.push(`uses the colour ${colour}; only black on white is allowed`);
  }
  return [...new Set(problems)];
}

// PlantUML draws the start symbol as a circle with radius 10 and the inside of the end symbol as one with radius 6;
// no other shape of the thesis has these radii (actors and interfaces 8, mockups 2 and 5).
const SYMBOLS = new Map([[10, "start symbol"], [6, "end symbol"]]);

/** Start and end symbols of state and activity diagrams that are not filled black, as UML 2.5.1 draws them. */
export function hollowSymbols(svg) {
  const problems = [];
  for (const [, attributes] of svg.matchAll(/<ellipse([^>]*)>/g)) {
    const value = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(attributes)?.[1];
    const symbol = value("rx") === value("ry") && SYMBOLS.get(Number(value("rx")));
    const fill = value("fill")?.toLowerCase() ?? "#000"; // black is the default of SVG
    if (symbol && fill !== "#000" && fill !== "#000000") {
      problems.push(`the ${symbol} at x=${value("cx")}, y=${value("cy")} is not filled black (${fill}), as UML 2.5.1 draws it`);
    }
  }
  return problems;
}

/**
 * Texts that the border of a rectangle cuts through, such as a port label on the edge of its classifier.
 * The visible part of a text is its textLength without leading and trailing spaces; a border inside it by more than 1 px is a problem.
 */
export function crossedTexts(svg) {
  const number = (attributes, name) => Number(new RegExp(`\\s${name}="([\\d.-]+)"`).exec(attributes)?.[1]);
  const rects = [...svg.matchAll(/<rect([^>]*)\/?>/g)].filter(([, a]) => /stroke:#|stroke="#/.test(a)).map(([, a]) => ({ x: number(a, "x"), y: number(a, "y"), w: number(a, "width"), h: number(a, "height") }));
  const problems = [];
  for (const [, attributes, raw] of svg.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)) {
    const content = decode(raw);
    const visible = content.trim();
    if (!visible) continue;
    const size = number(attributes, "font-size");
    const perChar = number(attributes, "textLength") / content.length;
    const left = number(attributes, "x") + perChar * (content.length - content.trimStart().length);
    const right = left + perChar * visible.length;
    const bottom = number(attributes, "y");
    const top = bottom - size * 0.75;
    for (const r of rects) {
      const vertical = [r.x, r.x + r.w].some((x) => x > left + 1 && x < right - 1) && r.y < bottom && r.y + r.h > top;
      const horizontal = [r.y, r.y + r.h].some((y) => y > top + 1 && y < bottom - 1) && r.x < right && r.x + r.w > left;
      if (vertical || horizontal) {
        problems.push(`"${visible}" is cut by the border of a rectangle at x=${r.x}, y=${r.y}`);
        break;
      }
    }
  }
  return problems;
}

/** Renders all diagrams below dir; returns { rendered, problems } with problems per file. */
export async function renderDiagrams(dir, { jar } = {}) {
  const files = listDiagrams(dir);
  const problems = [];
  if (files.length === 0) return { rendered: [], problems };
  jar ??= await plantumlJar();
  for (const format of ["-tsvg", "-tpng"]) {
    const done = plantuml(jar, [format, ...files]);
    if (done.error) throw done.error;
    if (done.status !== 0) {
      const output = `${done.stdout}${done.stderr}`.trim();
      problems.push(`PlantUML failed (${done.status}): ${output}`);
      return { rendered: [], problems };
    }
  }
  for (const file of files) {
    const svgPath = file.replace(/\.puml$/, ".svg");
    // Read without a check before, so that the file cannot change in between (CodeQL js/file-system-race, #329).
    let written;
    try {
      written = readFileSync(svgPath, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      problems.push(`${relative(process.cwd(), file)}: no SVG was written`);
      continue;
    }
    const svg = fillExtensionHeads(written);
    writeFileSync(svgPath, svg);
    for (const problem of checkSvg(svg, readFileSync(file, "utf8"))) problems.push(`${relative(process.cwd(), file)}: ${problem}`);
  }
  return { rendered: files, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args.includes("--dir") ? args[args.indexOf("--dir") + 1] : "thesis/diagrams";
  const { rendered, problems } = await renderDiagrams(dir);
  for (const problem of problems) console.error(`error: ${problem}`);
  console.log(`rendered ${rendered.length} diagrams, ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}
