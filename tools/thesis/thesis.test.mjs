import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, estimatePages, MIN_PAGES, outlinePages, SOURCE_CODE_PAGES, stripComments, templateSentences } from "./check.mjs";
import { buildDocx, columnWidths, describe, flattenChapterFields, loadTemplate, MAX_FIGURE_HEIGHT_PX } from "./docx.mjs";
import { LISTING_LINES, NOT_WRITTEN, outlineParts, parseSection, parseSources, readSections, resolveListings, withUnwritten } from "./sections.mjs";
import { readZip, writeZip } from "./zip.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const thesis = join(here, "..", "..", "thesis");
const sample = join(here, "fixtures", "sample");
const templateBuffer = readFileSync(join(thesis, "template.docx"));

function buildSample(readImage = (path) => readFileSync(join(sample, path))) {
  const template = loadTemplate(templateBuffer);
  const sections = readSections(join(sample, "chapters"), "chapters");
  const sources = parseSources(readFileSync(join(sample, "sources.md"), "utf8"));
  const cover = JSON.parse(readFileSync(join(sample, "cover.json"), "utf8"));
  return buildDocx({ template, sections, sources, cover, readImage });
}

test("a PNG figure with an SVG next to it is embedded as vector with the PNG as fallback", () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10px" height="10px"/>');
  const withSvg = readZip(buildSample((path) => (path.endsWith(".svg") ? svg : readFileSync(join(sample, path)))).buffer);
  const document = withSvg.get("word/document.xml").toString("utf8");
  assert.equal((document.match(/<asvg:svgBlip /g) ?? []).length, 2);
  assert.ok([...withSvg.keys()].includes("word/media/thesis1.svg"));
  assert.ok([...withSvg.keys()].includes("word/media/thesis1.png"));
  assert.match(withSvg.get("[Content_Types].xml").toString("utf8"), /Extension="svg" ContentType="image\/svg\+xml"/);
  const withoutSvg = readZip(buildSample().buffer);
  assert.doesNotMatch(withoutSvg.get("word/document.xml").toString("utf8"), /svgBlip/);
  assert.ok(![...withoutSvg.keys()].some((name) => name.endsWith(".svg")));
});

test("layout: a high figure fits on a page with its caption, and nothing is left alone at the end of a page", () => {
  const template = loadTemplate(templateBuffer);
  const png = Buffer.from(readFileSync(join(sample, "images/wide.png")));
  png.writeUInt32BE(400, 16);
  png.writeUInt32BE(1249, 20);
  const code = Array.from({ length: 41 }, (_, i) => `line${i}();`).join("\n");
  const text = `---\nsection: '1'\ntitle: Увод\n---\n\n# Увод\n\n**ФИ-04 Правила** (F1; СУ-02)\n\nТекст.\n\n**Важно.** Текст след удебелен текст.\n\n- Доказателство: ${"a".repeat(45)}\n- кратка точка\n\n![Висока](diagrams/high.png){#fig:high}\n\nListing: Дълъг {#lst:long}\n\n\`\`\`java\n${code}\n\`\`\`\n`;
  const { buffer } = buildDocx({ template, sections: [parseSection(text, "1.md")], sources: new Map(), cover: {}, readImage: () => png });
  const xml = readZip(buffer).get("word/document.xml").toString("utf8");
  const paragraph = (words) => xml.split("<w:p>").find((p) => p.includes(words));
  assert.match(xml, new RegExp(`<wp:extent cx="${Math.round((400 * MAX_FIGURE_HEIGHT_PX * 9525) / 1249)}" cy="${MAX_FIGURE_HEIGHT_PX * 9525}"/>`));
  assert.match(paragraph("ФИ-04 Правила"), /<w:keepNext\/>/);
  assert.doesNotMatch(paragraph("Важно."), /<w:keepNext\/>/);
  assert.match(paragraph("Доказателство"), /<w:jc w:val="left"\/>/);
  assert.doesNotMatch(paragraph("кратка точка"), /<w:jc /);
  assert.match(paragraph("line40();"), /<w:keepLines w:val="0"\/>/);
});

test("zip: what is written is read back", () => {
  const entries = new Map([["a.xml", "<a>ж</a>"], ["dir/b.bin", Buffer.from([0, 1, 2, 255])]]);
  const back = readZip(writeZip(entries));
  assert.equal(back.get("a.xml").toString("utf8"), "<a>ж</a>");
  assert.deepEqual([...back.get("dir/b.bin")], [0, 1, 2, 255]);
});

test("sample text with every kind of object gives the expected structure", () => {
  const paragraphs = describe(buildSample().buffer).map((p) => `${p.style}|${p.text}`);
  const expected = [
    "Title|ДИПЛОМНА РАБОТА",
    "Subtitle|Автоматизирано генериране на учебни разписи и изпитни графици за висше учебно заведение",
    "No Indent|ОКС: магистър",
    "Front Heading|Оригинално задание за дипломна работа",
    "Front Heading|Съдържание",
    "heading 1|Увод",
    "Normal|Системата генерира учебни разписи [1]. Подробностите са в Фиг. 1.1 и Таблица 1.1.",
    "Figure Image|",
    "Figure Caption|Фиг. 1.1 Поток на данните",
    "Table Caption|Таблица 1.1 Зали по вид",
    "table|",
    "Table Text|Вид",
    "List Bullet|първа точка с удебелен и наклонен текст;",
    "heading 1|Анализ на проблема и избор на технологии",
    "heading 2|Анализ на проблема",
    "Normal|Проверката е в Листинг 2.1, а делът се смята по (2.1) [1; 2].",
    "Listing Caption|Листинг 2.1 Проверка на заглавие",
    "Code Example|boolean valid(String title) {    return title.length() &gt; 3;}",
    "Example Equation|P = N_усп / N_изп × 100 %(2.1)",
    "Figure Caption|Фиг. 2.1 Втора фигура",
    "heading 3|Подраздел",
    "References Heading|Използвани източници",
    "Appendix Heading|Приложение А Изходен код",
    "Appendix Heading|Приложение В Допълнителни материали към записката",
    "Supplement Heading|Списък на фигурите",
    "Supplement Heading|Списък на таблиците",
  ];
  let at = 0;
  for (const line of expected) {
    const found = paragraphs.indexOf(line, at);
    assert.ok(found >= 0, `missing or out of order: ${line}`);
    at = found + 1;
  }
  assert.ok(paragraphs.some((p) => p.startsWith("Normal|[1] Object Management Group.")));
});

test("numbers, references, contents and lists are Word fields", () => {
  const paragraphs = describe(buildSample().buffer);
  const fields = paragraphs.flatMap((p) => p.fields);
  assert.ok(fields.includes('TOC \\o &quot;1-3&quot; \\h \\z \\t &quot;Appendix Heading;1;References Heading;1&quot;'));
  assert.ok(fields.includes("TOC \\h \\z \\c &quot;Фигура&quot;"));
  assert.ok(fields.includes("TOC \\h \\z \\c &quot;Таблица&quot;"));
  assert.ok(fields.includes("SEQ Фигура \\* ARABIC \\s 1"));
  assert.ok(fields.includes("SEQ Таблица \\* ARABIC \\s 1"));
  assert.ok(fields.includes("SEQ Листинг \\* ARABIC \\s 1"));
  assert.ok(fields.includes("SEQ Уравнение \\* ARABIC \\s 1"));
  assert.ok(fields.includes("STYLEREF 1 \\s"));
  for (const ref of ["Ref_fig_flow", "Ref_tbl_rooms", "Ref_lst_check", "Ref_eq_share", "Ref_fig_second"]) {
    assert.ok(fields.includes(`REF ${ref} \\h`), ref);
  }
  const document = readZip(buildSample().buffer).get("word/document.xml").toString("utf8");
  for (const ref of ["Ref_fig_flow", "Ref_tbl_rooms", "Ref_lst_check", "Ref_eq_share"]) {
    assert.match(document, new RegExp(`<w:bookmarkStart w:id="\\d+" w:name="${ref}"/>`));
  }
});

test("fonts, spacing, margins and page numbers equal those of the template", () => {
  const original = readZip(templateBuffer);
  const built = readZip(buildSample().buffer);
  for (const part of ["word/styles.xml", "word/footer1.xml", "word/fontTable.xml", "word/theme/theme1.xml"]) {
    assert.ok(built.get(part).equals(original.get(part)), `${part} differs from the template`);
  }
  const sectPr = (xml) => /<w:sectPr[ >].*<\/w:sectPr>/s.exec(xml)[0].replace(/ w:rsid\w*="[^"]*"/g, "");
  assert.equal(sectPr(built.get("word/document.xml").toString("utf8")), sectPr(original.get("word/document.xml").toString("utf8")));
  // Below the title page (copied from the template) no paragraph sets fonts, sizes or spacing itself.
  const document = built.get("word/document.xml").toString("utf8");
  const body = document.slice(document.indexOf("Оригинално задание"));
  assert.doesNotMatch(body, /<w:rFonts|<w:sz |<w:spacing |<w:ind /);
});

test("the copy for LibreOffice has plain chapter numbers and explicit sequence values", () => {
  const document = readZip(flattenChapterFields(buildSample().buffer)).get("word/document.xml").toString("utf8");
  assert.doesNotMatch(document, /STYLEREF/);
  assert.match(document, /SEQ Фигура \\\* ARABIC \\r 1 /);
  assert.doesNotMatch(document, /\\s 1 /);
});

test("the template text gives no style that the build does not know", () => {
  const template = loadTemplate(templateBuffer);
  for (const name of ["heading 1", "heading 2", "heading 3", "Front Heading", "References Heading", "Appendix Heading",
    "Supplement Heading", "Figure Image", "Figure Caption", "Table Caption", "Listing Caption", "Table Text",
    "Code Example", "Example Equation", "List Bullet", "List Number", "No Indent", "toc 1", "table of figures"]) {
    assert.ok(template.styleIds.has(name), name);
  }
});

test("HTML comments are markers for generated text and do not reach the document", () => {
  const parsed = parseSection("---\nsection: '3.1'\n---\nTable: Участници {#tbl:actors}\n\n<!-- requirements:actors -->\n| А | Б |\n| --- | --- |\n| 1 | 2 |\n<!-- /requirements:actors -->\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => block.type), ["table"]);
  assert.equal(parsed.blocks[0].id, "tbl:actors");
});

test("HTML comments over several lines or ending in --!> do not reach the document", () => {
  const parsed = parseSection("---\nsection: '3.1'\n---\n<!-- a note\nover two lines -->\n\nТекст.\n\n<!-- ends the way browsers accept --!>\n<!-- first\n\nsecond -->\n<!-- one --> <!-- two\n-->\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => [block.type, block.text, block.line]), [["paragraph", "Текст.", 7]]);
});

test("text next to an HTML comment stays in the document", () => {
  const parsed = parseSection("<!-- note --> Текст.\n\n<!-- never closed\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => block.text), ["<!-- note --> Текст.", "<!-- never closed"]);
});

test("a comment opener hidden around another comment stays in the document", () => {
  const parsed = parseSection("<!<!-- a -->-- b -->\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => block.text), ["<!<!-- a -->-- b -->"]);
});

test("a comment right after a paragraph ends it and is not printed (the lines of section 3.1)", () => {
  const parsed = parseSection("---\nsection: '3.1'\n---\n#### Оттеглени изисквания\n\n<!-- requirements:withdrawn -->\nНяма оттеглени\nизисквания.\n<!-- /requirements:withdrawn -->\nСледващ абзац.\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => [block.type, block.text, block.line]), [
    ["heading", "Оттеглени изисквания", 4], ["paragraph", "Няма оттеглени изисквания.", 7], ["paragraph", "Следващ абзац.", 10]]);
});

test("a comment over several lines right after a paragraph is not printed", () => {
  const parsed = parseSection("Текст.\n<!-- a note\nover two lines --!>\nОще.\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => [block.type, block.text, block.line]), [["paragraph", "Текст.", 1], ["paragraph", "Още.", 4]]);
});

test("a comment right after a list ends it and is not printed, even when indented", () => {
  const parsed = parseSection("- първо\n  продължение\n  <!-- note -->\n- второ\n<!-- end -->\n1. трето\n<!-- /end -->\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => [block.type, block.text]), [["item", "първо продължение"], ["item", "второ"], ["item", "трето"]]);
});

test("a comment right after a table ends it and is not printed", () => {
  const parsed = parseSection("| А | Б |\n| --- | --- |\n| 1 | 2 |\n<!-- /requirements:actors -->\n| В |\n", "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => [block.type, block.rows]), [["table", [["А", "Б"], ["1", "2"]]], ["table", [["В"]]]]);
});

test("a comment in the code of a listing stays unchanged", () => {
  const code = ["<!-- a comment of the code -->", "<p>текст</p> <!-- inline -->", "<!-- over", "two lines -->"];
  const parsed = parseSection(`Listing: Пример {#lst:html}\n\`\`\`html\n${code.join("\n")}\n\`\`\`\n`, "chapters/3.1.md");
  assert.deepEqual(parsed.blocks.map((block) => [block.type, block.code]), [["listing", code]]);
});

test("the built document of the whole thesis contains no comment outside of listings", () => {
  const template = loadTemplate(templateBuffer);
  const sections = resolveListings(readSections(join(thesis, "chapters"), join(thesis, "chapters")), (path) => readFileSync(join(thesis, "..", path), "utf8"));
  const all = withUnwritten(sections, readFileSync(join(thesis, "outline.md"), "utf8"));
  const tiny = readFileSync(join(sample, "images", "wide.png"));
  const { buffer } = buildDocx({ template, sections: all, sources: parseSources(readFileSync(join(thesis, "sources.md"), "utf8")), cover: {}, readImage: () => tiny });
  const document = readZip(buffer).get("word/document.xml").toString("utf8");
  const printed = (document.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).filter((p) => !p.includes('w:val="CodeExample"') && p.includes("&lt;!--"));
  // The printed text of a paragraph is the text of its runs.
  const text = (p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
  assert.deepEqual(printed.map(text), []);
  const withdrawn = sections.find((s) => s.section === "3.1").blocks.find((b) => b.text?.startsWith("Няма оттеглени"));
  assert.deepEqual([withdrawn.type, withdrawn.text], ["paragraph", "Няма оттеглени изисквания."]);
  // A body paragraph in the Normal style has no properties of its own.
  assert.ok(document.includes('<w:p><w:r><w:t xml:space="preserve">Няма оттеглени изисквания.</w:t></w:r></w:p>'));
});

// The check: one good and one bad example per rule.
const OUTLINE = "| Part | Pages |\n| --- | ---: |\n| **1 Увод** | **1.5** |\n| 2.1 Анализ на проблема | 4 |\n";
/** The plan of the sample alone, for tests of the final check. */
const ONLY_2_1 = OUTLINE.replace("| **1 Увод** | **1.5** |\n", "");
const TEMPLATE = "[NoIndent] Заглавие\n\n[2] Анализ на проблема\n\nОписва се областта, в която ще се използва системата, и се представя конкретният проблем.\n";

function section(body, meta = "section: '2.1'\npages: 4\nsources: [docs/spec.md]") {
  return parseSection(`---\n${meta}\n---\n${body}`, "chapters/2.1-analiz.md");
}

function run(sections, options = {}) {
  return check({
    sections,
    sources: parseSources("- [uml] Object Management Group. UML.\n", "sources.md"),
    outline: OUTLINE,
    template: TEMPLATE,
    exists: () => true,
    lastChange: () => 1,
    minPages: 0, // the sample is one section; the test of the minimum uses the real value
    ...options,
  });
}

const FILLER = Array.from({ length: 1500 }, () => "дума").join(" ");
const GOOD = `## Анализ на проблема\n\nСистемата се описва [@uml].\n\n${FILLER}\n`;
const messages = (findings) => findings.map((f) => `${f.file}:${f.line}: ${f.level}: ${f.message}`);

test("check: a good section has no findings", () => {
  assert.deepEqual(messages(run([section(GOOD)])), []);
});

test("check: pages against the outline", () => {
  assert.deepEqual(outlinePages(OUTLINE), new Map([["1", 1.5], ["2.1", 4]]));
  const planned = messages(run([section(GOOD, "section: '2.1'\npages: 6\nsources: []")]));
  assert.ok(planned.includes("chapters/2.1-analiz.md:1: warning: pages 6, the outline plans 4"), planned.join("\n"));
  const long = section(`${GOOD}\n${FILLER} ${FILLER}\n`);
  assert.ok(estimatePages(long) > 5);
  assert.ok(messages(run([long], { final: true })).some((m) => /warning: about [\d.]+ pages, planned 4/.test(m)), "longer is no error");
  const limited = section(`${GOOD}\n${FILLER} ${FILLER}\n`, "section: '2.5'\npages: 4\nsources: []");
  assert.ok(messages(run([limited], { final: true })).some((m) => /error: about [\d.]+ pages, planned 4/.test(m)), "2.5 has an upper limit");
});

test("check: objects that are not mentioned or do not exist", () => {
  const good = section(`${GOOD}\nКакто показва @fig:flow.\n\n![Поток](images/wide.png){#fig:flow}\n`);
  assert.deepEqual(messages(run([good])), []);
  const bad = section(`${GOOD}\n![Поток](images/wide.png){#fig:flow}\n\nВиж @fig:none.\n`);
  const found = messages(run([bad]));
  assert.ok(found.includes("chapters/2.1-analiz.md:12: error: fig:flow is not mentioned in the text"), found.join("\n"));
  assert.ok(found.includes("chapters/2.1-analiz.md:14: error: fig:none does not exist"), found.join("\n"));
  const anonymous = messages(run([section(`${GOOD}\n![Поток](images/wide.png)\n`)]));
  assert.ok(anonymous.some((m) => m.endsWith("figure has no id, so the text cannot mention it")));
});

test("check: a label used twice, in one section or in two", () => {
  const twice = `${GOOD}\nКакто показва @fig:flow.\n\n![Поток](images/wide.png){#fig:flow}\n`;
  const one = section(twice);
  const found = messages(run([one, { ...section(twice), file: "chapters/2.2.md" }]));
  assert.ok(found.includes("chapters/2.2.md:14: error: fig:flow is already the label of an object in chapters/2.1-analiz.md:14"), found.join("\n"));
  const same = messages(run([section(`${twice}\n![Пак](images/wide.png){#fig:flow}\n`)]));
  assert.ok(same.some((m) => m.endsWith("error: fig:flow is already the label of an object in chapters/2.1-analiz.md:14")), same.join("\n"));
});

test("check: missing sources", () => {
  const found = messages(run([section(`${GOOD}\nСпоред [@uml; @missing].\n`)], { exists: (p) => p !== "docs/spec.md" }));
  assert.ok(found.includes("chapters/2.1-analiz.md:12: error: source missing is not in sources.md"), found.join("\n"));
  assert.ok(found.includes("chapters/2.1-analiz.md:1: error: source file docs/spec.md does not exist"));
  const uncited = messages(run([section(`## Анализ на проблема\n\n${FILLER}\n`)]));
  assert.ok(uncited.includes("sources.md:1: warning: source uml is never cited"));
});

test("check: sample text of the template", () => {
  assert.deepEqual(templateSentences(TEMPLATE), ["описва се областта, в която ще се използва системата, и се представя конкретният проблем."]);
  const copied = section(`${GOOD}\nОписва се областта, в която ще се използва системата,\nи се представя конкретният проблем.\n`);
  const found = messages(run([copied]));
  assert.ok(found.some((m) => m.startsWith("chapters/2.1-analiz.md:12: error: sample text of the template")), found.join("\n"));
});

test("check: comments of the template over several lines are not sample text", () => {
  const template = "<!-- Описва се областта, в която ще се използва системата,\nи се представя конкретният проблем. --!>\n[2] Анализ на проблема <!-- Тази бележка не е текст на шаблона изобщо.\n-->\n";
  assert.deepEqual(templateSentences(template), []);
});

test("check: a comment of the template that is never closed is not sample text", () => {
  const template = "[2] Анализ на проблема\n<!-- Описва се областта, в която ще се използва системата.\n";
  assert.deepEqual(templateSentences(template), []);
});

test("check: no comment opener is left when comments are removed", () => {
  for (const text of ["<!<!-- a -->-- b -->", "<!--<!-- a -->", "a <!-- b", "<<!-- a -->!-- b -->!--"]) {
    assert.ok(!stripComments(text).includes("<!--"), `${JSON.stringify(text)} -> ${JSON.stringify(stripComments(text))}`);
  }
  assert.equal(stripComments("a <!-- b\nc --!> d <!-- e --> f"), "a \n d \n f");
});

test("check: a comment left in the text of a paragraph fails with file and line", () => {
  const planted = section(`${GOOD}\nПърви ред на абзаца\nи текст <!-- бележка --> по средата.\n`);
  assert.ok(messages(run([planted])).includes("chapters/2.1-analiz.md:13: error: an HTML comment is left in the text; put it on a line of its own"));
  const inTable = section(`${GOOD}\n| А <!-- x --> |\n`);
  assert.ok(messages(run([inTable])).some((m) => m.startsWith("chapters/2.1-analiz.md:12: error: an HTML comment is left")));
  const ownLine = section(`${GOOD}\nАбзац.\n<!-- бележка -->\n\n\`\`\`html\n<!-- код -->\n\`\`\`\n`);
  assert.ok(!messages(run([ownLine])).some((m) => m.includes("HTML comment")), "a comment on its own line or in a listing is no finding");
});

test("check: marks of the author", () => {
  const marked = section(`${GOOD}\n[АВТОР: лична мотивация]\n`);
  assert.deepEqual(messages(run([marked])), ["chapters/2.1-analiz.md:12: warning: mark [АВТОР: …] is left"]);
  assert.deepEqual(messages(run([marked], { outline: ONLY_2_1, final: true })), ["chapters/2.1-analiz.md:12: error: mark [АВТОР: …] is left"]);
});

test("check: placeholders of the title page", () => {
  assert.deepEqual(messages(run([section(GOOD)], { cover: { author: "Иван Иванов" } })), []);
  assert.deepEqual(messages(run([section(GOOD)], { cover: { author: "[трите имена]" }, outline: ONLY_2_1, final: true })),
    ["cover.json:1: error: author is still the placeholder of the template"]);
});

test("check: sources of the repository that changed after the section", () => {
  const lastChange = (path) => (path === "docs/spec.md" ? 20 : 10);
  assert.deepEqual(messages(run([section(GOOD)], { lastChange })),
    ["chapters/2.1-analiz.md:1: warning: docs/spec.md changed after the section; read it again"]);
  assert.deepEqual(messages(run([section(GOOD)], { lastChange: (path) => (path === "docs/spec.md" ? 5 : 10) })), []);
});

test("check: the final thesis has at least the required pages, and the outline plans more", () => {
  const short = (final) => messages(run([section(GOOD)], { final, minPages: undefined })).filter((m) => m.includes("are required"));
  assert.deepEqual(short(false), []);
  assert.equal(short(true).length, 1);
  const many = Array.from({ length: 40 }, () => section(GOOD));
  assert.ok(!messages(run(many, { final: true, minPages: undefined })).some((m) => m.includes("are required")));
  const plan = outlinePages(readFileSync("thesis/outline.md", "utf8"));
  const sum = (keep) => [...plan].filter(([k]) => keep(k)).reduce((s, [, p]) => s + p, 0);
  assert.ok(sum((k) => !k.includes(".")) >= MIN_PAGES + 10, "the plan has a reserve");
  const children = (parent) => (k) => k.startsWith(`${parent}.`) && k.split(".").length === parent.split(".").length + 1;
  for (const chapter of ["2", "3", "4"]) assert.equal(sum(children(chapter)), plan.get(chapter), `chapter ${chapter}`);
  assert.equal(sum(children("3.4")), plan.get("3.4"), "the 14 UML diagram types add up to 3.4");
});

test("parts that are not written yet keep their place, so chapter 2 is never called 1", () => {
  const outline = "| Part | Pages | Figures |\n| --- | ---: | ---: |\n| **1 Увод** | **1.5** | **0** |\n| **2 Анализ** | **8** | **3** |\n| 2.1 Проблем | 4 | 1 |\n| 2.2 Решения (14 types) | 4 | 2 |\n";
  assert.deepEqual(outlineParts(outline)[3], { section: "2.2", title: "Решения", pages: 4, figures: 2 });
  const written = parseSection("---\nsection: '2.1'\n---\n# Анализ\n\n## Проблем\n", "2.1.md");
  const all = withUnwritten([written], outline);
  assert.deepEqual(all.map((s) => s.section), ["1", "2.1", "2.2"]);
  assert.deepEqual(all[2].blocks.map((b) => b.text), ["Решения", NOT_WRITTEN]);
  assert.deepEqual(withUnwritten([], outline).map((s) => s.section), ["1", "2", "2.1", "2.2"]);
});

test("a part of a section that is not written yet gets the heading of its level", () => {
  const outline = "| Part | Pages | Figures |\n| --- | ---: | ---: |\n| **3 Проектиране** | **8** | **3** |\n| 3.4 UML диаграми | 4 | 2 |\n| 3.4.1 Класове | 2 | 1 |\n| 3.4.10 Състояния | 2 | 1 |\n";
  const written = parseSection("---\nsection: '3.4.1'\n---\n# Проектиране\n\n## UML диаграми\n\n### Класове\n", "3.4.1.md");
  const all = withUnwritten([written], outline);
  assert.deepEqual(all.map((s) => s.section), ["3.4.1", "3.4.10"]);
  assert.deepEqual(all[1].blocks.map((b) => [b.level, b.text]), [[3, "Състояния"], [undefined, NOT_WRITTEN]]);
});

test("check: too few figures and missing parts", () => {
  const outline = "| Part | Pages | Figures |\n| --- | ---: | ---: |\n| 2.1 Анализ на проблема | 4 | 2 |\n| 2.2 Решения | 4 | 1 |\n";
  const found = (final) => messages(run([section(GOOD)], { outline, final }));
  assert.deepEqual(found(false), ["chapters/2.1-analiz.md:1: warning: 0 figures, the outline plans at least 2"]);
  assert.ok(found(true).includes("outline.md:1: error: 2.2 Решения is not written"));
  assert.ok(found(true).includes("chapters/2.1-analiz.md:1: error: 0 figures, the outline plans at least 2"));
});

test("table columns are wide enough for their longest word and fill the page", () => {
  const widths = columnWidths([["№", "Предназначение", "Описание"], ["1", "да", "Дълъг текст, който се нуждае от повече място от останалите колони"]]);
  assert.ok(widths[1] > 14 * 130 && widths[0] < widths[1] && widths[2] > widths[1], widths.join());
  const sum = widths.reduce((a, b) => a + b);
  assert.ok(sum <= 9026 && sum > 9000);
  assert.ok(columnWidths([Array(8).fill("университет")]).reduce((a, b) => a + b) <= 9026);
});

test("a listing is copied from the code between its two lines, without the common indentation", () => {
  const section = parseSection('---\nsection: "4.3"\n---\nListing: Rule {#lst:rule}\n```java include=src/A.java from="int a" to="}"\n```\n', "4.3.md");
  const files = { "src/A.java": "class A {\n    int a() {\n        return 1;\n    }\n}\n" };
  resolveListings([section], (path) => { if (!(path in files)) throw new Error("missing"); return files[path]; });
  const listing = section.blocks.find((b) => b.type === "listing");
  assert.deepEqual(listing.code, ["int a() {", "    return 1;", "}"]);
  assert.equal(listing.id, "lst:rule");
});

test("the build fails when a listing refers to code that no longer exists", () => {
  const read = (path) => { if (path !== "src/A.java") throw new Error("missing"); return "class A {\n}\n"; };
  const of = (fence) => [parseSection(`---\nsection: "4.3"\n---\n${fence}\n\`\`\`\n`, "4.3.md")];
  assert.throws(() => resolveListings(of('```java include=src/Gone.java'), read), /4\.3\.md:4: .*src\/Gone\.java, which does not exist/);
  assert.throws(() => resolveListings(of('```java include=src/A.java from="int a"'), read), /starts at "int a"/);
  assert.throws(() => resolveListings(of('```java include=src/A.java from="class A" to="return"'), read), /ends at "return"/);
});

test("a listing copies at most 60 lines, with and without its first line", () => {
  assert.equal(LISTING_LINES, 60);
  const read = (count) => () => Array.from({ length: count }, (_, i) => `line ${i + 1};`).join("\n") + "\n";
  const of = (fence) => [parseSection(`---\nsection: "4.3"\n---\n${fence}\n\`\`\`\n`, "4.3.md")];
  const copied = (fence, count) => resolveListings(of(fence), read(count))[0].blocks[0].code.length;
  const whole = "```java include=src/A.java";
  assert.equal(copied(whole, 60), 60);
  assert.throws(() => copied(whole, 61), /4\.3\.md:4: .*61 lines of src\/A\.java.* 60/);
  assert.equal(copied(`${whole} from="line 2;" to="line 61;"`, 99), 60);
  assert.throws(() => copied(`${whole} from="line 2;" to="line 62;"`, 99), /4\.3\.md:4: .*61 lines of src\/A\.java.* 60.*"line 62;"/);
});

test("every listing of the thesis that is copied from the code finds its file and lines", () => {
  const sections = readSections(join(thesis, "chapters"), join(thesis, "chapters"));
  const root = join(thesis, "..");
  resolveListings(sections, (path) => readFileSync(join(root, path), "utf8"));
  for (const section of sections) {
    for (const block of section.blocks.filter((b) => b.type === "listing" && b.include)) assert.ok(block.code.length > 0, `${section.file}:${block.line}`);
  }
});

test("check: appendix А of the source code has at most 30 pages", () => {
  const code = Array.from({ length: 800 }, (_, i) => `int x${i} = ${i};`).join("\n");
  const appendix = (lines) => parseSection(`---\nsection: 'А'\nsources: []\n---\n# Изходен код\n\nЛистинг @lst:a.\n\nListing: Код {#lst:a}\n\`\`\`java\n${lines}\n\`\`\`\n`, "chapters/А-source-code.md");
  const long = appendix(code);
  assert.ok(estimatePages(long) > SOURCE_CODE_PAGES);
  assert.ok(messages(run([long])).some((m) => /^chapters\/А-source-code\.md:1: error: appendix А is about [\d.]+ pages, at most 30 are allowed$/.test(m)));
  assert.ok(!messages(run([appendix("int x = 1;")])).some((m) => m.includes("appendix А")));
});

test("the appendix А of the thesis, with its listings copied from the code, stays within 30 pages", () => {
  const sections = resolveListings(readSections(join(thesis, "chapters"), join(thesis, "chapters")), (path) => readFileSync(join(thesis, "..", path), "utf8"));
  const appendix = sections.find((s) => s.section === "А");
  assert.ok(appendix, "thesis/chapters has a section 'А'");
  assert.ok(appendix.blocks.filter((b) => b.type === "listing").length >= 5);
  assert.ok(estimatePages(appendix) <= SOURCE_CODE_PAGES, `about ${estimatePages(appendix).toFixed(1)} pages`);
});

test("objects of an appendix are numbered by its letter, not by the last chapter", () => {
  const chapter = parseSection("---\nsection: '4.3'\n---\n## Алгоритми\n\nListing: Едно {#lst:one}\n```java\nint a;\n```\n", "chapters/4.3.md");
  const appendix = parseSection("---\nsection: 'А'\n---\n# Изходен код\n\nListing: Две {#lst:two}\n```java\nint b;\n```\n\nListing: Три {#lst:three}\n```java\nint c;\n```\n", "chapters/А.md");
  const template = loadTemplate(templateBuffer);
  const { buffer } = buildDocx({ template, sections: [chapter, appendix], sources: new Map(), cover: {}, readImage: () => null });
  const document = readZip(buffer).get("word/document.xml").toString("utf8");
  assert.ok(document.includes("SEQ Листинг \\r 2 \\* ARABIC"));
  const text = [...document.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
  assert.ok(text.includes("Листинг А.1"), "first listing of the appendix");
  assert.ok(text.includes("Листинг А.2"));
  assert.ok(text.includes("Листинг 4.1"));
});
