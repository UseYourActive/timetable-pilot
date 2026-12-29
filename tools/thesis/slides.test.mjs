import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SAMPLE_EXAMS, sampleOf, sampleSessionOf, studentNumber } from "./demo.mjs";
import { differences, parseSlides, presentation, seconds } from "./slides.mjs";
import { checkSpelling, compareWords } from "./spelling.mjs";
import { readZip } from "./zip.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const thesis = join(root, "thesis");
const file = (name) => readFileSync(join(thesis, "presentation", name), "utf8");
const { buffer, slides, sections } = presentation(thesis);
const parts = readZip(buffer);
const xml = (name) => parts.get(name).toString("utf8");

/** The time planned until question T10 is answered, and the words a speaker says in a minute. */
const MINUTES = 10;
const WORDS_PER_MINUTE = 130;

const NUMBER = /(?<![\p{L}\d.,-])\d+(?:[.,]\d+)*(?![\p{L}\d])/gu;
const numbersOf = (text) => [...text.matchAll(NUMBER)].map((match) => match[0]);
const cover = readFileSync(join(thesis, "cover.json"), "utf8");
const known = new Set(numbersOf(`${sections.map((s) => s.text).join("\n")}\n${cover}`));
const unknown = (text) => numbersOf(text).filter((n) => !known.has(n));

/** Right words of these files only; thesis/words.txt holds those of the chapters and must not list others. */
const OWN_WORDS = ["инж", "Колесниченко", "микроуслуги", "Орозов", "слайд", "слайдове", "слайдовете", "фак"].sort(compareWords);

/** The questions as `{ title, body, see }`. */
const questions = file("questions.md").split(/^### /m).slice(1).map((text) => {
  const [title, ...body] = text.split(/^## /m)[0].trim().split("\n");
  return { title, body: body.filter((l) => !l.startsWith("Виж: ")).join("\n"), see: body.filter((l) => l.startsWith("Виж: ")).join("\n") };
});

test("the stored presentation is built from today's text and figures", () => {
  const changed = differences(readFileSync(join(thesis, "presentation", "defence.pptx")), buffer);
  assert.deepEqual(changed, [], "run node tools/thesis/slides.mjs");
});

test("10 to 15 slides fit into the planned time, and their notes can be spoken in it", () => {
  assert.ok(slides.length >= 10 && slides.length <= 15, `${slides.length} slides`);
  const total = slides.reduce((sum, slide) => sum + seconds(slide.time), 0);
  assert.ok(total <= MINUTES * 60, `${total} s`);
  for (const slide of slides) {
    const words = slide.notes.join(" ").split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
    assert.ok(words > 0, `${slide.title}: no notes`);
    if (seconds(slide.time)) assert.ok(words <= (seconds(slide.time) / 60) * WORDS_PER_MINUTE, `${slide.title}: ${words} words in ${slide.time}`);
  }
});

test("every number of the slides, notes and answers is in the thesis", () => {
  for (const slide of slides) {
    // References to other slides and the limit for a failing demonstration are no facts of the thesis.
    const text = [slide.title, ...slide.points, ...slide.notes].join("\n").replace(/слайдове \d+ и \d+|[Сс]лайд \d+|до 15 секунди/g, "");
    assert.deepEqual(unknown(text), [], slide.title);
  }
  for (const { title, body } of questions) assert.deepEqual(unknown(`${title.replace(/^\d+\. /, "")}\n${body.replace(/\[АВТОР:[^\]]*\]/g, "")}`), [], title);
  assert.deepEqual(unknown("точно 98765 и 12,34567 %"), ["98765", "12,34567"]);
});

test("at least 20 questions, and every answer names a section and a file that exist", () => {
  assert.ok(questions.length >= 20);
  questions.forEach(({ title, body, see }, i) => {
    assert.ok(title.startsWith(`${i + 1}. `), title);
    assert.ok(body.length > 40, title);
    const named = [...see.matchAll(/раздел (\d+(?:\.\d+)*)/g)].map((m) => m[1]);
    const files = [...see.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    assert.ok(named.length && files.length, `${title}: ${see}`);
    for (const section of named) assert.ok(sections.some((s) => s.section === section), `${title}: section ${section}`);
    for (const path of files) assert.ok(existsSync(join(root, path)), `${title}: ${path}`);
  });
});

test("the slides the plan for a failing demonstration names show the steps", () => {
  const plan = file("demo.md");
  for (const [number, figure] of [[9, "4.4-generate"], [14, "4.4-publish"], [15, "4.4-search"]]) {
    assert.match(plan, new RegExp(`(слайд |\`)${number}\\b`));
    assert.equal(slides[number - 1].figure, figure);
  }
  assert.ok(plan.includes(studentNumber(readFileSync(join(root, "data/synthetic/students.csv"), "utf8"))));
});

test("the demonstration is prepared only on an empty server or one with the sample", () => {
  assert.equal(sampleOf([]), null);
  assert.equal(sampleOf([{ name: "a", lessons: 251 }]).name, "a");
  assert.throws(() => sampleOf([{ name: "a", lessons: 251 }, { name: "истински", lessons: 2437 }]), /истински/);
  assert.equal(sampleSessionOf([]), null);
  assert.equal(sampleSessionOf([{ name: "a", exams: SAMPLE_EXAMS }]).name, "a");
  assert.throws(() => sampleSessionOf([{ name: "a", exams: SAMPLE_EXAMS }, { name: "сесия", exams: 438 }]), /сесия/);
  assert.equal(JSON.parse(readFileSync(join(root, "data/synthetic/exam-session-regular.json"), "utf8")).exams.length, SAMPLE_EXAMS);
});

test("the package is complete: every relationship has its part, every part its type, every slide its notes", () => {
  const types = xml("[Content_Types].xml");
  for (const name of parts.keys()) {
    if (name.endsWith(".rels")) {
      const base = name.replace(/_rels\/[^/]+$/, "");
      const ids = [...xml(name).matchAll(/Id="(\w+)"[^>]*Target="([^"]+)"/g)];
      for (const [, , target] of ids) assert.ok(parts.has(join(base, target).replaceAll("\\", "/")), `${name}: ${target}`);
      const source = name.replace("_rels/", "").replace(/\.rels$/, "");
      if (parts.has(source)) for (const [, id] of xml(source).matchAll(/r:(?:id|embed)="(\w+)"/g)) assert.ok(ids.some((r) => r[1] === id), `${source}: ${id}`);
    } else if (name.endsWith(".xml") && name !== "[Content_Types].xml") {
      assert.ok(types.includes(`PartName="/${name}"`), name);
    }
  }
  slides.forEach((slide, i) => assert.ok(xml(`ppt/notesSlides/notesSlide${i + 1}.xml`).includes(`Време: ${slide.time}`)));
});

test("a figure names its number in the thesis, and an unknown line or figure stops the build", () => {
  assert.match(xml("ppt/slides/slide2.xml"), /Фиг\. 2\.\d+ от дипломната работа, раздел 2\.1/);
  assert.throws(() => parseSlides("## A\ntime: 0:10\nfigura: x"), /slides\.md:3/);
  assert.throws(() => parseSlides("## A\nlayout: none"), /no layout/);
});

test("the Bulgarian text is spelled right", (t) => {
  const texts = ["slides.md", "questions.md", "demo.md"].map((name) => ({
    file: `thesis/presentation/${name}`,
    // Notes and fields are read as plain lines.
    text: file(name).replace(/^(time|layout|figure|crop): .*$/gm, "").replace(/^> ?/gm, ""),
  }));
  const findings = checkSpelling({ sections: texts, wordList: [...new Set([...readFileSync(join(thesis, "words.txt"), "utf8").split("\n").filter(Boolean), ...OWN_WORDS])].sort(compareWords).join("\n"), required: process.env.CI === "true" });
  if (findings.every((f) => f.level === "warning") && findings.length) return t.skip(findings[0].message);
  assert.deepEqual(findings.map((f) => `${f.file}:${f.line} ${f.message}`), []);
});
