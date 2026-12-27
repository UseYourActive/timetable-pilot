#!/usr/bin/env node
// Builds thesis/out/thesis.docx (and thesis.pdf with --pdf) from the files in thesis/, then runs the check.
// Usage: node tools/thesis/build.mjs [--pdf] [--final] [--dir thesis] [--out thesis/out]
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { check, format, gitLastChange } from "./check.mjs";
import { buildDocx, flattenChapterFields, loadTemplate } from "./docx.mjs";
import { parseSources, readSections, resolveListings, withUnwritten } from "./sections.mjs";
import { checkSpelling } from "./spelling.mjs";

const here = dirname(fileURLToPath(import.meta.url));

export function buildThesis(dir, outDir, { pdf = false } = {}) {
  const template = loadTemplate(readFileSync(join(dir, "template.docx")));
  const sections = existsSync(join(dir, "chapters")) ? readSections(join(dir, "chapters"), join(dir, "chapters")) : [];
  // Listings with include= are copied from the code of the repository; a missing file or line fails the build.
  const root = resolve(dir, "..");
  resolveListings(sections, (path) => readFileSync(resolve(root, path), "utf8"));
  const sourcesFile = join(dir, "sources.md");
  const sources = existsSync(sourcesFile) ? parseSources(readFileSync(sourcesFile, "utf8"), sourcesFile) : new Map();
  const cover = JSON.parse(readFileSync(join(dir, "cover.json"), "utf8"));
  const outlineFile = join(dir, "outline.md");
  const all = existsSync(outlineFile) ? withUnwritten(sections, readFileSync(outlineFile, "utf8")) : sections;
  const result = buildDocx({ template, sections: all, sources, cover, readImage: (path) => readFileSync(resolve(dir, path)) });
  mkdirSync(outDir, { recursive: true });
  const docx = join(outDir, "thesis.docx");
  writeFileSync(docx, result.buffer);
  if (pdf) {
    const forPdf = join(outDir, "thesis-for-pdf.docx");
    writeFileSync(forPdf, flattenChapterFields(result.buffer));
    const done = spawnSync("python3", [join(here, "pdf.py"), forPdf, join(outDir, "thesis.pdf")], { stdio: "inherit" });
    if (done.status !== 0) throw new Error("PDF conversion failed");
  }
  return { ...result, sections, sources, docx };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const dir = option("--dir", "thesis");
  const out = option("--out", join(dir, "out"));
  const built = buildThesis(dir, out, { pdf: args.includes("--pdf") });
  console.log(`wrote ${built.docx}${args.includes("--pdf") ? " and thesis.pdf" : ""}`);
  const findings = check({
    sections: built.sections,
    sources: built.sources,
    outline: readFileSync(join(dir, "outline.md"), "utf8"),
    template: readFileSync(join(dir, "template.md"), "utf8"),
    exists: (path) => existsSync(path),
    lastChange: gitLastChange,
    cover: JSON.parse(readFileSync(join(dir, "cover.json"), "utf8")),
    coverFile: join(dir, "cover.json"),
    final: args.includes("--final"),
  });
  // Spelling of the Bulgarian text; without Hunspell it is a warning, in CI (CI=true) an error.
  const wordsFile = join(dir, "words.txt");
  findings.push(...checkSpelling({
    sections: built.sections,
    wordList: existsSync(wordsFile) ? readFileSync(wordsFile, "utf8") : "",
    wordsFile,
    required: process.env.CI === "true",
  }));
  for (const finding of findings) console.log(format(finding));
  const errors = findings.filter((f) => f.level === "error").length;
  console.log(`${errors} errors, ${findings.length - errors} warnings`);
  process.exitCode = errors ? 1 : 0;
}
