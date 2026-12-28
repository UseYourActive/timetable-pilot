import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseSection, readSections } from "./sections.mjs";
import { checked, checkSpelling, compareWords, hunspell, isAllowed, parseHunspell, parseWordList, prose, words } from "./spelling.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const thesis = join(here, "..", "..", "thesis");
const installed = spawnSync("hunspell", ["-a", "-d", "bg_BG"], { input: "", encoding: "utf8" }).status === 0;
// CI installs hunspell-bg for these tests; only a machine without it skips the tests that need the dictionary.
const withoutHunspell = !installed && process.env.CI !== "true" && "hunspell-bg is not installed here; CI installs it";

/** A lookup that knows a few words, like Hunspell with the dictionary. */
const fake = (right) => (list) => new Map(list.map((word) => [word, right.includes(word.toLowerCase()) ? { ok: true, suggestions: [] } : { ok: false, suggestions: ["грешка"] }]));

const section = (body, file = "chapters/2.1-x.md") => parseSection(`---\nsection: '2.1'\ntitle: Анализ\npages: 1\nsources: [data/ai-sit.json]\n---\n\n${body}`, file);

test("a wrong word is reported with file, line and suggestions as an error", () => {
  const findings = checkSpelling({ sections: [section("# Анализ\n\nПърви ред.\nВтори ред с гриешка.\n")], lookup: fake(["анализ", "първи", "ред", "втори", "с"]) });
  assert.equal(findings.length, 1);
  assert.deepEqual({ ...findings[0], message: undefined }, { file: "chapters/2.1-x.md", line: 11, level: "error", message: undefined });
  assert.match(findings[0].message, /"гриешка" is not in the dictionary; suggestions: грешка/);
});

test("code, file names, web addresses, sources, references and requirement numbers are left out", () => {
  const body = [
    "Текст с `код вътре` и файла data/ai-sit.json, също ai-sit.json и `thesis/rules.md`.",
    "Адресът е https://umo.tu-varna.bg/разписи и www.пример.бг, източникът е [@umo; @умо].",
    "Изискванията ФИ-01, НФИ-12 и ТС-03, съкращенията УМО и СИТ, Quarkus и Timefold.",
    "Вижте @fig:планиране и @tbl:данни.",
    "![Надпис](diagrams/грешнофайл.png){#fig:планиране}",
    "<!-- коментаррр\nна два реда -->",
    "[АВТОР: опишете [@umo] нещооо\nна два реда]",
    "```java",
    "грешкаа в кода",
    "```",
    "$$ сума = брой / общо $$ {#eq:формула}",
  ].join("\n");
  const found = words(section(body).text).map((w) => w.word);
  assert.deepEqual(found, ["Текст", "файла", "също", "Адресът", "източникът", "Изискванията", "съкращенията", "Вижте", "Надпис"]);
  assert.equal(prose("---\nsection: '2.1'\n---\nред").split("\n").length, 4, "lines keep their numbers");
});

test("only Cyrillic words of more than one letter that are not abbreviations are checked", () => {
  assert.equal(checked("разпис"), true);
  assert.equal(checked("ТУ-Варна"), true);
  assert.equal(checked("УМО"), false);
  assert.equal(checked("ФИ-01"), false);
  assert.equal(checked("Quarkus"), false);
  assert.equal(checked("л"), false);
});

test("the word list allows names as written and terms also with a capital first letter", () => {
  const { allowed, problems } = parseWordList("решател\nсолвър\nЧен\n");
  assert.deepEqual(problems, []);
  assert.equal(isAllowed("Решател", allowed), true);
  assert.equal(isAllowed("Чен", allowed), true);
  assert.equal(isAllowed("чен", allowed), false);
  assert.equal(isAllowed("решател-солвър", allowed), true);
  const findings = checkSpelling({ sections: [section("Решателят и решател.\n")], wordList: "решател\n", lookup: fake(["и"]) });
  assert.deepEqual(findings.map((f) => f.message.match(/"(.+?)"/)[1]), ["Решателят"], "each form is listed");
});

test("the word list must be sorted, without repeats and one word per line", () => {
  const { problems } = parseWordList("токен\nрешател\nрешател\nдве думи\n", "thesis/words.txt");
  assert.deepEqual(problems.map((p) => `${p.file}:${p.line}`), ["thesis/words.txt:2", "thesis/words.txt:3", "thesis/words.txt:4"]);
  assert.ok(compareWords("Чен", "чен") > 0 && compareWords("агрегация", "Чен") < 0);
});

test("the word list of the thesis is sorted and every word in it is used in the text", () => {
  const text = readFileSync(join(thesis, "words.txt"), "utf8");
  const { allowed, problems } = parseWordList(text, "thesis/words.txt");
  assert.deepEqual(problems, []);
  const used = new Set(readSections(join(thesis, "chapters")).flatMap((s) => words(s.text).map((w) => w.word)));
  const unused = [...allowed].filter((word) => !used.has(word) && !used.has(word[0].toUpperCase() + word.slice(1)));
  assert.deepEqual(unused, []);
});

test("without Hunspell spelling is not checked: a warning, and an error when it is required", () => {
  const sections = [section("Текст.\n")];
  const [local] = checkSpelling({ sections, lookup: () => null });
  assert.equal(local.level, "warning");
  assert.match(local.message, /spelling was not checked/);
  assert.equal(checkSpelling({ sections, lookup: () => null, required: true })[0].level, "error");
  const missing = hunspell(["текст"], { run: () => ({ error: new Error("spawnSync hunspell ENOENT") }) });
  assert.equal(missing, null);
  assert.equal(hunspell(["текст"], { run: () => ({ status: 1, stderr: "Can't open affix or dictionary files" }) }), null);
});

test("the answers of hunspell -a are read per word", () => {
  const output = "@(#) International Ispell Version 3.2.06 (but really Hunspell 1.7.2)\n*\n\n& гриешка 2 0: грешка, рибешка\n\n# хцщ 0\n\n+ ред\n\n";
  assert.deepEqual(parseHunspell(output), [
    { ok: true, suggestions: [] },
    { ok: false, suggestions: ["грешка", "рибешка"] },
    { ok: false, suggestions: [] },
    { ok: true, suggestions: [] },
  ]);
});

test("with Hunspell and bg_BG a wrong word gets suggestions and a hyphenated word is right", { skip: withoutHunspell }, () => {
  const answers = hunspell(["грешка", "гриешка", "по-долу"]);
  assert.equal(answers.get("грешка").ok, true);
  assert.equal(answers.get("гриешка").ok, false);
  assert.ok(answers.get("гриешка").suggestions.includes("грешка"));
  assert.equal(answers.get("по-долу").ok, true);
});

test("the text written so far passes the spell check", { skip: withoutHunspell }, () => {
  const findings = checkSpelling({ sections: readSections(join(thesis, "chapters"), "thesis/chapters"), wordList: readFileSync(join(thesis, "words.txt"), "utf8"), wordsFile: "thesis/words.txt", required: true });
  assert.deepEqual(findings, []);
});

test("in CI a wrong word in a chapter fails the build with file, line and suggestions", { skip: withoutHunspell }, () => {
  const dir = mkdtempSync(join(tmpdir(), "thesis-spelling-"));
  for (const name of ["template.docx", "template.md", "cover.json"]) copyFileSync(join(thesis, name), join(dir, name));
  writeFileSync(join(dir, "outline.md"), "");
  mkdirSync(join(dir, "chapters"));
  writeFileSync(join(dir, "chapters", "2.1-x.md"), "---\nsection: '2.1'\ntitle: Анализ\npages: 1\n---\n\n## Анализ\n\nТекстът съдържа една гриешка.\n");
  const done = spawnSync(process.execPath, [join(here, "build.mjs"), "--dir", dir], { encoding: "utf8", env: { ...process.env, CI: "true" } });
  assert.equal(done.status, 1, done.stdout + done.stderr);
  assert.match(done.stdout, /chapters[\\/]2\.1-x\.md:9: error: spelling: "гриешка" is not in the dictionary; suggestions: [^\n]*грешка/);
});
