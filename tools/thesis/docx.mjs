// Writes the thesis as WordprocessingML into a copy of the official template.
// Styles are used by their names from the template; their settings are never copied.
import { citations } from "./sections.mjs";
import { readZip, writeZip } from "./zip.mjs";

const TEXT_WIDTH_EMU = 9026 * 635; // A4 minus the margins of the template, 159.2 mm
const EMU_PER_PIXEL = 9525; // 96 dpi
/** The text of an A4 page is 930 px high at 96 dpi; a figure leaves room for a caption of two lines, or the page would cut it. */
export const MAX_FIGURE_HEIGHT_PX = 864;
const KINDS = {
  fig: { label: "Фиг.", sequence: "Фигура" },
  tbl: { label: "Таблица", sequence: "Таблица" },
  lst: { label: "Листинг", sequence: "Листинг" },
  eq: { label: "", sequence: "Уравнение" },
};
const COVER_FIELDS = {
  "[Тема на дипломната работа]": "title",
  "[трите имена на дипломанта]": "author",
  "[наименование на специалността]": "specialty",
  "[факултетен номер]": "facultyNumber",
  "[бакалавър / магистър]": "degree",
  "[длъжност, научна степен и имена]": "supervisor",
  "[година на защитата]": "year",
};

export const escapeXml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const stripIds = (xml) => xml.replace(/ (?:w14:paraId|w14:textId|w:rsid\w*)="[^"]*"/g, "");

/** Loads the parts of the template that the build reuses. */
export function loadTemplate(buffer) {
  const entries = readZip(buffer);
  const styles = entries.get("word/styles.xml").toString("utf8");
  const styleIds = new Map();
  for (const match of styles.matchAll(/<w:style [^>]*w:styleId="([^"]+)"[^>]*>.*?<w:name w:val="([^"]+)"/gs)) {
    styleIds.set(match[2], match[1]);
  }
  const document = entries.get("word/document.xml").toString("utf8");
  const bodyStart = document.indexOf("<w:body>") + "<w:body>".length;
  const body = document.slice(bodyStart);
  const paragraphs = body.match(/<w:p[ >].*?<\/w:p>/gs);
  const front = styleIds.get("Front Heading");
  const firstFront = paragraphs.findIndex((p) => p.includes(`<w:pStyle w:val="${front}"/>`));
  const table = /<w:tbl>.*?<\/w:tbl>/s.exec(body)[0];
  return {
    entries,
    styleIds,
    head: document.slice(0, bodyStart),
    titlePage: paragraphs.slice(0, firstFront).map(stripIds),
    sectPr: stripIds(/<w:sectPr[ >].*<\/w:sectPr>/s.exec(body)[0]),
    tblPr: /<w:tblPr>.*?<\/w:tblPr>/s.exec(table)[0],
    headerCell: /<w:tcPr>.*?<\/w:tcPr>/s.exec(table)[0].replace(/<w:tcW [^>]*\/>/, ""),
  };
}

/** Numbers the objects and sources in the order of the document. */
export function number(sections) {
  const objects = new Map();
  const order = [];
  let chapter = 0;
  const counters = {};
  for (const section of sections) {
    {
      // An appendix numbers its objects by its letter (Листинг А.1), not by the last chapter.
      const head = section.appendix ? section.section : Number(section.section.split(".")[0]);
      if (head !== chapter) {
        chapter = head;
        for (const kind of Object.keys(KINDS)) counters[kind] = 0;
      }
    }
    for (const block of section.blocks) {
      const id = block.id;
      if (block.type === "heading" && block.level === 1 && !section.appendix) continue;
      if (!id && !["figure", "table", "listing", "equation"].includes(block.type)) continue;
      if (block.type === "listing" && !block.caption) continue;
      if (block.type === "table" && !block.caption) continue;
      const kind = { figure: "fig", table: "tbl", listing: "lst", equation: "eq" }[block.type];
      counters[kind] = (counters[kind] ?? 0) + 1;
      const value = `${chapter}.${counters[kind]}`;
      block.number = { kind, chapter, index: counters[kind], value };
      if (id) objects.set(id, { kind, value, label: KINDS[kind].label ? `${KINDS[kind].label} ${value}` : value, file: section.file, line: block.line });
    }
    for (const key of citations(section.text)) if (!order.includes(key)) order.push(key);
  }
  return { objects, sourceOrder: order };
}

class Writer {
  constructor(template, context) {
    this.template = template;
    this.context = context;
    this.parts = [];
    this.bookmark = 100;
    this.relations = [];
    this.media = new Map();
  }

  style(name) {
    const id = this.template.styleIds.get(name);
    if (!id) throw new Error(`template has no style "${name}"`);
    return id;
  }

  paragraph(styleName, runs, props = "") {
    const style = styleName ? `<w:pStyle w:val="${this.style(styleName)}"/>` : "";
    const pPr = style || props ? `<w:pPr>${style}${props}</w:pPr>` : "";
    this.parts.push(`<w:p>${pPr}${runs}</w:p>`);
  }

  relation(type, target, external) {
    const id = `rIdThesis${this.relations.length + 1}`;
    this.relations.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ""}/>`);
    return id;
  }

  bookmarkName(id) {
    return `Ref_${id.replace(/[^\w]/g, "_")}`.slice(0, 40);
  }

  wrapBookmark(name, inner) {
    const id = this.bookmark++;
    return `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${inner}<w:bookmarkEnd w:id="${id}"/>`;
  }
}

export const run = (text, props = "") =>
  text === "" ? "" : `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;

export function field(instruction, result) {
  return `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
}

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[@[\w-]+(?:\s*;\s*@[\w-]+)*\]|(?<!\w)@(?:fig|tbl|lst|eq):[\w-]+|https?:\/\/[^\s<>()]+[^\s<>().,;:])/;

function inline(writer, text, props = "") {
  const { objects, sourceNumbers } = writer.context;
  let xml = "";
  for (const token of text.split(INLINE)) {
    if (!token) continue;
    if (token.startsWith("**") && token.length > 4) xml += run(token.slice(2, -2), props + "<w:b/>");
    else if (token.startsWith("*") && token.length > 2) xml += run(token.slice(1, -1), props + "<w:i/>");
    else if (token.startsWith("`")) xml += run(token.slice(1, -1), props);
    else if (token.startsWith("[@")) {
      const numbers = citations(token).map((key) => sourceNumbers.get(key) ?? `?${key}`);
      xml += run(`[${numbers.join("; ")}]`, props);
    } else if (token.startsWith("@")) {
      const id = token.slice(1);
      const target = objects.get(id);
      xml += target ? field(`REF ${writer.bookmarkName(id)} \\h`, run(target.label, props)) : run(`?${id}`, props);
    } else if (/^https?:/.test(token)) {
      const rel = writer.relation("hyperlink", token, true);
      xml += `<w:hyperlink r:id="${rel}">${run(token, props + '<w:u w:val="single"/>')}</w:hyperlink>`;
    } else xml += run(token, props);
  }
  return xml;
}

function caption(writer, block, text) {
  const { kind, chapter, index } = block.number;
  const label = KINDS[kind].label;
  // Appendix Heading is not Heading 1, so in an appendix the letter is written and the sequence set to its index.
  const numberXml = typeof chapter === "string"
    ? run(chapter) + run(".") + field(`SEQ ${KINDS[kind].sequence} \\r ${index} \\* ARABIC`, run(String(index), "<w:noProof/>"))
    : field("STYLEREF 1 \\s", run(String(chapter), "<w:noProof/>")) + run(".") +
      field(`SEQ ${KINDS[kind].sequence} \\* ARABIC \\s 1`, run(String(index), "<w:noProof/>"));
  const labelled = run(`${label} `) + numberXml;
  const marked = block.id ? writer.wrapBookmark(writer.bookmarkName(block.id), labelled) : labelled;
  return marked + run(" ") + inline(writer, text ?? "");
}

function imageSize(buffer) {
  if (buffer.readUInt32BE(0) === 0x89504e47) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), type: "png" };
  if (buffer.readUInt16BE(0) === 0xffd8) {
    let offset = 2;
    while (offset < buffer.length) {
      const marker = buffer.readUInt16BE(offset);
      if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7), type: "jpeg" };
      }
      offset += 2 + buffer.readUInt16BE(offset + 2);
    }
  }
  throw new Error("only PNG and JPEG images are supported");
}

function vectorOf(writer, path) {
  if (!/\.png$/i.test(path)) return null;
  try {
    return writer.context.readImage(path.replace(/\.png$/i, ".svg"));
  } catch {
    return null;
  }
}

function drawing(writer, block) {
  const buffer = writer.context.readImage(block.path);
  const { width, height, type } = imageSize(buffer);
  let cx = width * EMU_PER_PIXEL;
  let cy = height * EMU_PER_PIXEL;
  if (cx > TEXT_WIDTH_EMU) {
    cy = Math.round((cy * TEXT_WIDTH_EMU) / cx);
    cx = TEXT_WIDTH_EMU;
  }
  const maxHeight = MAX_FIGURE_HEIGHT_PX * EMU_PER_PIXEL;
  if (cy > maxHeight) {
    cx = Math.round((cx * maxHeight) / cy);
    cy = maxHeight;
  }
  const id = writer.figures = (writer.figures ?? 0) + 1;
  const name = `media/thesis${id}.${type === "png" ? "png" : "jpeg"}`;
  writer.media.set(`word/${name}`, buffer);
  const rel = writer.relation("image", name, false);
  // A rendered diagram (ADR 0016) has an SVG next to its PNG: Word shows the vector, older readers the PNG.
  const svg = type === "png" ? vectorOf(writer, block.path) : null;
  let extension = "";
  if (svg) {
    const svgName = `media/thesis${id}.svg`;
    writer.media.set(`word/${svgName}`, svg);
    const svgRel = writer.relation("image", svgName, false);
    extension = `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRel}"/></a:ext></a:extLst>`;
  }
  const title = escapeXml(block.caption);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="${1000 + id}" name="Figure ${id}" descr="${title}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${1000 + id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rel}">${extension}</a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
    `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

/** Width of the text and of every table, in twips. */
export const TABLE_WIDTH = 9026;
/** Table Text is 13 pt Times New Roman: a letter is taken as 140 twips (about 0.54 em) wide. */
export const LETTER_TWIPS = 140;
/** A cell loses about 0.42 cm (240 twips) of its width to its margins. */
export const CELL_MARGIN_TWIPS = 240;

/**
 * The words of a cell as Word may break them: marks of emphasis and code, link targets and citations
 * are not printed as typed, and a line may break at white space and after a dash, which stays on the first line.
 */
export const tableWords = (text) =>
  text.replace(/[*`]|\]\([^)]*\)/g, "").replace(/\[@[^\]]*\]/g, "[1]").split(/\s+|(?<=[–-])/).filter(Boolean);
/** Letters of a word, counting code points. */
export const letters = (word) => [...word].length;
/** Twips a cell needs to hold a word of so many letters. */
export const cellWidth = (count) => CELL_MARGIN_TWIPS + LETTER_TWIPS * count;
/** Letters a column of so many twips holds without breaking a word. */
export const columnRoom = (width) => Math.floor((width - CELL_MARGIN_TWIPS) / LETTER_TWIPS);

/** Column widths: every column holds its longest word when there is room, the rest follows the amount of text. */
export function columnWidths(rows) {
  const columns = Math.max(...rows.map((row) => row.length));
  const cells = Array.from({ length: columns }, (_, c) => rows.map((row) => row[c] ?? ""));
  const least = cells.map((column) => cellWidth(Math.max(1, ...column.flatMap(tableWords).map(letters))));
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const free = TABLE_WIDTH - sum(least);
  if (free <= 0) return least.map((w) => Math.floor((w * TABLE_WIDTH) / sum(least)));
  const weight = cells.map((column) => Math.sqrt(sum(column.map((text) => text.replace(/[*`]|\]\([^)]*\)/g, "").length)) + 1));
  return least.map((w, c) => Math.floor(w + (free * weight[c]) / sum(weight)));
}

function table(writer, block) {
  const widths = columnWidths(block.rows);
  const columns = widths.length;
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`;
  const header = writer.template.headerCell;
  const body = header.replace(/<w:shd [^>]*\/>/, "");
  const style = writer.style("Table Text");
  const rows = block.rows.map((cells, rowIndex) => {
    const first = rowIndex === 0;
    const trPr = first ? "<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>" : "<w:trPr><w:cantSplit/></w:trPr>";
    const tcs = Array.from({ length: columns }, (_, c) => {
      const tcPr = (first ? header : body).replace("<w:tcPr>", `<w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/>`);
      return `<w:tc>${tcPr}<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${inline(writer, cells[c] ?? "", first ? "<w:b/>" : "")}</w:p></w:tc>`;
    }).join("");
    return `<w:tr>${trPr}${tcs}</w:tr>`;
  });
  writer.parts.push(`<w:tbl>${writer.template.tblPr}${grid}${rows.join("")}</w:tbl>`);
}

/** A paragraph that is only a bold title with an optional note in brackets. */
const TITLE = /^\*\*[^*]+\*\*(\s*\([^)]*\))?$/;
/** A path or test name this long cannot be broken, so justified text would tear the words of its line apart. */
const LONG_WORD = /[^\s]{40,}/;
/** Lines of code (14 pt each) that fit on a page together with a caption. */
const MAX_KEPT_LINES = 40;

function sectionBlocks(writer, section) {
  for (const block of section.blocks) {
    switch (block.type) {
      case "heading": {
        if (section.appendix) {
          if (block.level === 1) writer.paragraph("Appendix Heading", run(`Приложение ${section.section} `) + inline(writer, block.text));
          else writer.paragraph("Supplement Heading", inline(writer, block.text));
        } else {
          writer.paragraph(block.level === 4 ? "Supplement Heading" : `heading ${block.level}`, inline(writer, block.text));
        }
        break;
      }
      case "paragraph":
        // A bold title, such as "**ФИ-04 …** (F1; СУ-02)" or "**ТС-05 …**", stays on the page of what follows it.
        writer.paragraph(null, inline(writer, block.text), TITLE.test(block.text) ? "<w:keepNext/>" : "");
        break;
      case "item":
        if (block.numbered) writer.paragraph("List Number", run(`${block.marker} `) + inline(writer, block.text));
        else {
          // The numbering of List Bullet in the template shows "Глава 1"; its own bullet list is used instead.
          const pPr = `<w:pPr><w:pStyle w:val="${writer.style("List Bullet")}"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${BULLET_NUM}"/></w:numPr>${LONG_WORD.test(block.text) ? '<w:jc w:val="left"/>' : ""}</w:pPr>`;
          writer.parts.push(`<w:p>${pPr}${inline(writer, block.text)}</w:p>`);
        }
        break;
      case "figure":
        writer.paragraph("Figure Image", drawing(writer, block));
        writer.paragraph("Figure Caption", caption(writer, block, block.caption));
        break;
      case "table":
        if (block.number) writer.paragraph("Table Caption", caption(writer, block, block.caption));
        table(writer, block);
        break;
      case "listing": {
        if (block.number) writer.paragraph("Listing Caption", caption(writer, block, block.caption));
        const lines = block.code.map((line, i) => `<w:r>${i ? "<w:br/>" : ""}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`);
        // The style keeps the lines together; a listing longer than a page would leave its caption alone on the page before.
        writer.paragraph("Code Example", lines.join(""), lines.length > MAX_KEPT_LINES ? '<w:keepLines w:val="0"/>' : "");
        break;
      }
      case "equation": {
        const { chapter, index } = block.number;
        const numberXml = field("STYLEREF 1 \\s", run(String(chapter), "<w:noProof/>")) + run(".") +
          field("SEQ Уравнение \\* ARABIC \\s 1", run(String(index), "<w:noProof/>"));
        const marked = block.id ? writer.wrapBookmark(writer.bookmarkName(block.id), numberXml) : numberXml;
        writer.paragraph("Example Equation",
          `<w:r><w:tab/></w:r><m:oMath><m:r><m:t xml:space="preserve">${escapeXml(block.text)}</m:t></m:r></m:oMath><w:r><w:tab/><w:t>(</w:t></w:r>${marked}<w:r><w:t>)</w:t></w:r>`);
        break;
      }
      default:
        throw new Error(`unknown block ${block.type}`);
    }
  }
}

const BULLET_NUM = 901;

function addBulletList(numbering) {
  const bullets = [...numbering.matchAll(/<w:abstractNum [^>]*w:abstractNumId="(\d+)".*?<\/w:abstractNum>/gs)]
    .filter(([xml]) => /<w:lvl w:ilvl="0".*?<w:lvlText w:val="\uf0b7"\/>/s.exec(xml) && !xml.includes("<w:pStyle"));
  if (!bullets.length) throw new Error("template has no bullet list");
  return numbering.replace("</w:numbering>", `<w:num w:numId="${BULLET_NUM}"><w:abstractNumId w:val="${bullets.at(-1)[1]}"/></w:num></w:numbering>`);
}

const UPDATE_HINT = run("Обновете полетата, за да се покаже списъкът (F9).");

function lists(writer) {
  writer.paragraph("Supplement Heading", run("Списък на фигурите"));
  writer.paragraph("table of figures", field('TOC \\h \\z \\c "Фигура"', UPDATE_HINT));
  writer.paragraph("Supplement Heading", run("Списък на таблиците"), "<w:pageBreakBefore/>");
  writer.paragraph("table of figures", field('TOC \\h \\z \\c "Таблица"', UPDATE_HINT));
}

/**
 * Builds the .docx. `sections` come from readSections, `sources` from parseSources,
 * `readImage(path)` returns the bytes of an image named in a figure.
 */
export function buildDocx({ template, sections, sources, cover, readImage }) {
  const { objects, sourceOrder } = number(sections);
  const sourceNumbers = new Map(sourceOrder.filter((key) => sources.has(key)).map((key, i) => [key, i + 1]));
  const writer = new Writer(template, { objects, sourceNumbers, readImage });

  for (const p of template.titlePage) {
    writer.parts.push(p.replace(/\[[^\]<]+\]/g, (placeholder) => {
      const key = COVER_FIELDS[placeholder];
      return key && cover[key] ? escapeXml(cover[key]) : placeholder;
    }));
  }
  writer.paragraph("Front Heading", run("Оригинално задание за дипломна работа"));
  writer.paragraph("No Indent", run("Утвърденото задание се поставя на тази страница."));
  writer.paragraph("Front Heading", run("Съдържание"));
  writer.paragraph("toc 1", field('TOC \\o "1-3" \\h \\z \\t "Appendix Heading;1;References Heading;1"', run("Обновете полетата, за да се покаже съдържанието (F9).")));

  const chapters = sections.filter((s) => !s.appendix);
  const appendices = sections.filter((s) => s.appendix);
  for (const section of chapters) sectionBlocks(writer, section);

  writer.paragraph("References Heading", run("Използвани източници"));
  for (const [key, n] of sourceNumbers) writer.paragraph(null, inline(writer, `[${n}] ${sources.get(key).text}`));

  let listed = false;
  for (const section of appendices) {
    if (!listed && section.section.localeCompare("В", "bg") > 0) {
      writer.paragraph("Appendix Heading", run("Приложение В Допълнителни материали към записката"));
      lists(writer);
      listed = true;
    }
    sectionBlocks(writer, section);
    if (section.section === "В") {
      lists(writer);
      listed = true;
    }
  }
  if (!listed) {
    writer.paragraph("Appendix Heading", run("Приложение В Допълнителни материали към записката"));
    lists(writer);
  }

  const entries = new Map(template.entries);
  entries.set("word/document.xml", `${template.head}${writer.parts.join("")}${template.sectPr}</w:body></w:document>`);
  const rels = entries.get("word/_rels/document.xml.rels").toString("utf8");
  entries.set("word/_rels/document.xml.rels", rels.replace("</Relationships>", `${writer.relations.join("")}</Relationships>`));
  for (const [name, data] of writer.media) entries.set(name, data);
  let types = entries.get("[Content_Types].xml").toString("utf8");
  if (writer.media.size && !/Extension="jpeg"/.test(types)) {
    types = types.replace("<Default ", '<Default Extension="jpeg" ContentType="image/jpeg"/><Default ');
  }
  if ([...writer.media.keys()].some((name) => name.endsWith(".svg")) && !/Extension="svg"/.test(types)) {
    types = types.replace("<Default ", '<Default Extension="svg" ContentType="image/svg+xml"/><Default ');
  }
  entries.set("[Content_Types].xml", types);
  let settings = entries.get("word/settings.xml").toString("utf8");
  if (!settings.includes("<w:updateFields")) {
    settings = settings.replace(/(<w:(?:hdrShapeDefaults|footnotePr|endnotePr|compat)[ >\/])/, '<w:updateFields w:val="true"/>$1');
  }
  entries.set("word/settings.xml", settings);
  entries.set("word/numbering.xml", addBulletList(entries.get("word/numbering.xml").toString("utf8")));
  return { buffer: writeZip(entries), objects, sourceNumbers };
}

/**
 * A copy for LibreOffice: it cannot evaluate STYLEREF with an outline level, so the chapter numbers
 * become plain text there. The .docx that is handed in keeps the fields.
 */
export function flattenChapterFields(buffer) {
  const entries = readZip(buffer);
  const document = entries.get("word/document.xml").toString("utf8");
  const pattern = /<w:r><w:fldChar w:fldCharType="begin"\/><\/w:r><w:r><w:instrText xml:space="preserve"> STYLEREF 1 \\s <\/w:instrText><\/w:r><w:r><w:fldChar w:fldCharType="separate"\/><\/w:r>(.*?)<w:r><w:fldChar w:fldCharType="end"\/><\/w:r>/gs;
  // LibreOffice also ignores the restart per chapter (\\s 1); an explicit value (\\r) keeps the number.
  const sequence = /( SEQ \S+ \\\* ARABIC) \\s 1 (<\/w:instrText><\/w:r><w:r><w:fldChar w:fldCharType="separate"\/><\/w:r><w:r><w:rPr><w:noProof\/><\/w:rPr><w:t xml:space="preserve">)(\d+)/g;
  entries.set("word/document.xml", document.replace(pattern, "$1").replace(sequence, "$1 \\r $3 $2$3"));
  return writeZip(entries);
}

/** Lists the paragraphs of a document as style name, text and field instructions, for tests and checks. */
export function describe(buffer) {
  const entries = readZip(buffer);
  const styles = entries.get("word/styles.xml").toString("utf8");
  const names = new Map();
  for (const match of styles.matchAll(/<w:style [^>]*w:styleId="([^"]+)"[^>]*>.*?<w:name w:val="([^"]+)"/gs)) names.set(match[1], match[2]);
  const document = entries.get("word/document.xml").toString("utf8");
  const body = document.slice(document.indexOf("<w:body>"));
  return [...body.matchAll(/<w:p[ >].*?<\/w:p>|<w:tbl>/gs)].map(([p]) => {
    if (p === "<w:tbl>") return { style: "table", text: "", fields: [] };
    const id = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1];
    const visible = p.replace(/<w:instrText[^>]*>.*?<\/w:instrText>/gs, "");
    return {
      style: id ? names.get(id) : "Normal",
      text: [...visible.matchAll(/<(?:w|m):t(?: [^>]*)?>([^<]*)</g)].map((m) => m[1]).join(""),
      fields: [...p.matchAll(/<w:instrText[^>]*>([^<]*)</g)].map((m) => m[1].trim()),
      image: p.includes("<w:drawing>"),
    };
  });
}
