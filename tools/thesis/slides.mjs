#!/usr/bin/env node
// Builds thesis/presentation/defence.pptx, the slides of the defence with the notes of the speaker, from
// thesis/presentation/slides.md (format: thesis/presentation/README.md) and the figures of the thesis (#120).
// PresentationML is written directly with node alone, for the reasons of ADR 0013.
// Usage: node tools/thesis/slides.mjs [--check]   (--check only compares the stored file with the text)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { escapeXml, number } from "./docx.mjs";
import { readSections } from "./sections.mjs";
import { readZip, writeZip } from "./zip.mjs";

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE = "application/vnd.openxmlformats-officedocument.presentationml";
/** Sizes in EMU: a slide of 16:9, notes on A4. */
const SLIDE = { cx: 12192000, cy: 6858000 };
const NOTES = { cx: 6858000, cy: 9906000 };
/** A figure drawn with fewer pixels than this gets its SVG as well, so that it stays sharp on a projector. */
const SHARP_PX = 1000;

const TITLE = { x: 500000, y: 300000, cx: 11192000, cy: 950000 };
const SOURCE = { x: 500000, y: 6370000, cx: 9500000, cy: 300000 };
const PAGE = { x: 10792000, y: 6370000, cx: 900000, cy: 300000 };
/** Where the figure and the text stand, per layout. */
const LAYOUTS = {
  side: { figure: { x: 500000, y: 1400000, cx: 7100000, cy: 4800000 }, body: { x: 7850000, y: 1400000, cx: 3842000, cy: 4800000 }, size: 2000 },
  wide: { figure: { x: 500000, y: 1330000, cx: 11192000, cy: 3950000 }, body: { x: 500000, y: 5350000, cx: 11192000, cy: 980000 }, size: 1800 },
  text: { body: { x: 500000, y: 1500000, cx: 11192000, cy: 4600000 }, size: 2400 },
  cover: { body: { x: 1000000, y: 4000000, cx: 10192000, cy: 1900000 }, size: 2000 },
};

/** Seconds of `m:ss`. */
export const seconds = (time) => {
  const [m, s] = time.split(":").map(Number);
  return m * 60 + s;
};

/**
 * Reads the text of the slides: `## title`, then the lines `time:`, `layout:`, `figure:` and `crop:`, the points
 * (`- `) and the notes (`> `, an empty `>` between paragraphs).
 */
export function parseSlides(text) {
  const slides = [];
  text.replace(/\r\n/g, "\n").split("\n").forEach((line, index) => {
    const slide = slides.at(-1);
    const wrong = () => new Error(`slides.md:${index + 1}: not understood: ${line}`);
    if (line.startsWith("## ")) return void slides.push({ title: line.slice(3).trim(), points: [], notes: [""], line: index + 1 });
    if (!slide || !line.trim()) return;
    const field = /^(time|layout|figure|crop): (.+)$/.exec(line);
    if (field) slide[field[1]] = field[2].trim();
    else if (line.startsWith("- ")) slide.points.push(line.slice(2).trim());
    else if (line.trim() === ">") slide.notes.push("");
    else if (line.startsWith("> ")) slide.notes[slide.notes.length - 1] = `${slide.notes.at(-1)} ${line.slice(2)}`.trim();
    else throw wrong();
  });
  for (const slide of slides) {
    slide.layout ??= slide.figure ? "side" : "text";
    if (!LAYOUTS[slide.layout]) throw new Error(`slides.md:${slide.line}: no layout ${slide.layout}`);
    slide.crop = (slide.crop ?? "0 0 0 0").split(" ").map(Number); // percent cut off: left, top, right, bottom
  }
  return slides;
}

/** The figures of the thesis by path: `diagrams/x.png` to `{ label: "Фиг. 2.1", section, caption }`. */
export function thesisFigures(sections) {
  number(sections);
  const figures = new Map();
  for (const section of sections) {
    for (const block of section.blocks) {
      if (block.type === "figure") figures.set(block.path, { label: `Фиг. ${block.number.value}`, section: section.section, caption: block.caption });
    }
  }
  return figures;
}

const box = ({ x, y, cx, cy }) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;

function runs(text, props = "") {
  return text.split("**").map((part, i) => (part ? `<a:r><a:rPr lang="bg-BG"${i % 2 ? ' b="1"' : ""} dirty="0"${props}/><a:t>${escapeXml(part)}</a:t></a:r>` : "")).join("");
}

/** A text shape; `ph` makes it a placeholder of the layout. */
function shape(id, name, ph, area, paragraphs, { body = "<a:bodyPr/>", geometry = false } = {}) {
  const place = area ? `<p:spPr>${box(area)}${geometry ? '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' : ""}</p:spPr>` : "<p:spPr/>";
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr>${ph ? '<a:spLocks noGrp="1"/>' : ""}</p:cNvSpPr><p:nvPr>${ph ? `<p:ph ${ph}/>` : ""}</p:nvPr></p:nvSpPr>` +
    `${place}<p:txBody>${body}<a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
}

const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const pageNumber = (value) => `<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="bg-BG" sz="1200"><a:latin typeface="+mn-lt"/></a:rPr><a:t>${value}</a:t></a:fld><a:endParaRPr lang="bg-BG"/></a:p>`;

/** The picture inside its area, with its proportions kept after cropping. */
function picture(id, area, size, crop, alt, svg) {
  const [left, top, right, bottom] = crop;
  const ratio = (size.width * (100 - left - right)) / (size.height * (100 - top - bottom));
  const cx = Math.round(Math.min(area.cx, area.cy * ratio));
  const cy = Math.round(cx / ratio);
  const place = { x: area.x + Math.round((area.cx - cx) / 2), y: area.y, cx, cy }; // at the top, level with the text
  const vector = svg ? '<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId4"/></a:ext></a:extLst>' : "";
  const cut = crop.some(Boolean) ? `<a:srcRect l="${left * 1000}" t="${top * 1000}" r="${right * 1000}" b="${bottom * 1000}"/>` : "";
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Фигура" descr="${escapeXml(alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="rId3">${vector}</a:blip>${cut}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${box(place)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

const rels = (list) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${type.startsWith("http") ? type : `${REL}/${type}`}" Target="${target}"/>`).join("") + "</Relationships>";

const level = (tag, align, size, color, { bullet = "", bold = false, indent = "" } = {}) =>
  `<a:${tag}${indent} algn="${align}">${tag === "lvl1pPr" && bullet ? '<a:spcBef><a:spcPts val="900"/></a:spcBef>' : ""}${bullet || "<a:buNone/>"}` +
  `<a:defRPr sz="${size}"${bold ? ' b="1"' : ""}><a:solidFill><a:schemeClr val="${color}"/></a:solidFill><a:latin typeface="+mn-lt"/><a:cs typeface="+mn-cs"/></a:defRPr></a:${tag}>`;

const BULLET = '<a:buFont typeface="Arial"/><a:buChar char="•"/>';
const INDENT = ' marL="260000" indent="-260000"';

function theme(name) {
  const colors = { dk1: "1B1F24", lt1: "FFFFFF", dk2: "1F3864", lt2: "EDF2FA", accent1: "1F3864", accent2: "2E5E8E", accent3: "F2B233", accent4: "2E7D4F", accent5: "B3261E", accent6: "9FB6D3", hlink: "2E5E8E", folHlink: "5B6472" };
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = (w) => `<a:ln w="${w}">${fill}</a:ln>`;
  const effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  return `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${name}"><a:themeElements><a:clrScheme name="${name}">` +
    Object.entries(colors).map(([key, value]) => `<a:${key}><a:srgbClr val="${value}"/></a:${key}>`).join("") +
    `</a:clrScheme><a:fontScheme name="${name}"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="${name}"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst>` +
    `<a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

const COLOR_MAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';
const FILL = (color) => `<a:solidFill><a:schemeClr val="${color}"/></a:solidFill>`;
const BACKGROUND = (color) => `<p:bg><p:bgPr>${FILL(color)}<a:effectLst/></p:bgPr></p:bg>`;
const EMPTY = '<a:p><a:endParaRPr lang="bg-BG"/></a:p>';
const bar = (id, area) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Линия"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${box(area)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${FILL("accent3")}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;

const MASTER = `${HEAD}<p:sldMaster ${NS}><p:cSld>${BACKGROUND("bg1")}<p:spTree>${TREE}` +
  shape(2, "Заглавие", 'type="title"', TITLE, EMPTY, { geometry: true, body: '<a:bodyPr lIns="0" rIns="0" anchor="ctr"><a:normAutofit/></a:bodyPr>' }) +
  shape(3, "Текст", 'type="body" idx="1"', LAYOUTS.text.body, EMPTY, { geometry: true, body: '<a:bodyPr lIns="0" rIns="0"><a:normAutofit/></a:bodyPr>' }) +
  shape(4, "Номер", 'type="sldNum" sz="quarter" idx="4"', PAGE, pageNumber("‹#›"), { geometry: true, body: '<a:bodyPr lIns="0" rIns="0" anchor="ctr"/>' }) +
  bar(5, { x: 500000, y: 1250000, cx: 900000, cy: 40000 }) +
  `</p:spTree></p:cSld><p:clrMap ${COLOR_MAP}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst>` +
  `<p:txStyles><p:titleStyle>${level("lvl1pPr", "l", 2800, "tx2", { bold: true })}</p:titleStyle>` +
  `<p:bodyStyle>${level("lvl1pPr", "l", 2400, "tx1", { bullet: BULLET, indent: INDENT })}</p:bodyStyle>` +
  `<p:otherStyle>${level("lvl1pPr", "r", 1200, "folHlink")}</p:otherStyle></p:txStyles></p:sldMaster>`;

const layout = (name, attributes, background, content, master = "") =>
  `${HEAD}<p:sldLayout ${NS} ${attributes} preserve="1"${master}><p:cSld name="${name}">${background}<p:spTree>${TREE}${content}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const white = (size, bold) => `<a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="l"><a:buNone/><a:defRPr sz="${size}"${bold ? ' b="1"' : ""}>${FILL("bg1")}</a:defRPr></a:lvl1pPr></a:lstStyle>`;
const COVER_LAYOUT = layout("Заглавен", 'type="title"', BACKGROUND("tx2"),
  shape(2, "Заглавие", 'type="ctrTitle"', { x: 1000000, y: 1100000, cx: 10192000, cy: 2500000 }, EMPTY, { body: '<a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>' }).replace("<a:lstStyle/>", white(3400, true)) +
  shape(3, "Автор", 'type="subTitle" idx="1"', LAYOUTS.cover.body, EMPTY, { body: "<a:bodyPr><a:normAutofit/></a:bodyPr>" }).replace("<a:lstStyle/>", white(2000)) +
  bar(4, { x: 1000000, y: 3760000, cx: 1500000, cy: 50000 }), ' showMasterSp="0"');
const TEXT_LAYOUT = layout("Заглавие и текст", 'type="obj"', "",
  shape(2, "Заглавие", 'type="title"', null, EMPTY) + shape(3, "Текст", 'idx="1"', null, EMPTY) + shape(4, "Номер", 'type="sldNum" sz="quarter" idx="4"', null, pageNumber("‹#›")));

const NOTES_IMAGE = { x: 685800, y: 700000, cx: 5486400, cy: 3086100 };
const NOTES_BODY = { x: 685800, y: 4000000, cx: 5486400, cy: 5300000 };
const image = (area) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Слайд"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"${area ? ' idx="2"' : ""}/></p:nvPr></p:nvSpPr><p:spPr>${area ? `${box(area)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` : ""}</p:spPr></p:sp>`;
const NOTES_MASTER = `${HEAD}<p:notesMaster ${NS}><p:cSld>${BACKGROUND("bg1")}<p:spTree>${TREE}${image(NOTES_IMAGE)}` +
  shape(3, "Бележки", 'type="body" sz="quarter" idx="3"', NOTES_BODY, EMPTY, { geometry: true }) +
  `</p:spTree></p:cSld><p:clrMap ${COLOR_MAP}/><p:notesStyle>${level("lvl1pPr", "l", 1400, "tx1")}</p:notesStyle></p:notesMaster>`;

function slideXml(slide, index, figure) {
  const areas = LAYOUTS[slide.layout];
  const cover = slide.layout === "cover";
  const points = (slide.points.length ? slide.points : [""]).map((point) => {
    const size = cover ? "" : ` sz="${areas.size}"`;
    return `<a:p>${runs(point).replaceAll("<a:rPr lang=\"bg-BG\"", `<a:rPr lang="bg-BG"${size}`) || '<a:endParaRPr lang="bg-BG"/>'}</a:p>`;
  }).join("");
  const source = figure ? shape(5, "Източник", "", SOURCE, `<a:p><a:r><a:rPr lang="bg-BG" sz="1200" dirty="0">${FILL("folHlink")}<a:latin typeface="+mn-lt"/></a:rPr><a:t>${escapeXml(`${figure.label} от дипломната работа, раздел ${figure.section}`)}</a:t></a:r></a:p>`, { geometry: true, body: '<a:bodyPr wrap="square" lIns="0" rIns="0" anchor="ctr"/>' }) : "";
  return `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${TREE}` +
    shape(2, "Заглавие", cover ? 'type="ctrTitle"' : 'type="title"', null, `<a:p>${runs(slide.title)}</a:p>`) +
    shape(3, "Текст", cover ? 'type="subTitle" idx="1"' : 'idx="1"', cover || slide.layout === "text" ? null : areas.body, points) +
    (figure ? picture(4, areas.figure, figure.size, slide.crop, figure.caption, figure.svg) : "") + source +
    (cover ? "" : shape(6, "Номер", 'type="sldNum" sz="quarter" idx="4"', null, pageNumber(index + 1))) +
    "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>";
}

function notesXml(slide) {
  const paragraphs = [`**Време: ${slide.time}**`, ...slide.notes].filter(Boolean).map((note) => `<a:p>${runs(note)}</a:p>`).join("");
  return `${HEAD}<p:notes ${NS}><p:cSld><p:spTree>${TREE}${image()}${shape(3, "Бележки", 'type="body" idx="1"', null, paragraphs)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

/** Writes the package. `figures` comes from thesisFigures, `read` returns a file of the thesis or null. */
export function buildSlides({ slides, figures, read, cover }) {
  const parts = new Map();
  const media = new Map();
  const add = (path) => {
    if (!media.has(path)) media.set(path, `image${media.size + 1}.${path.split(".").at(-1)}`);
    return media.get(path);
  };
  const types = [];
  const part = (name, type, content) => {
    parts.set(name, content);
    types.push(`<Override PartName="/${name}" ContentType="${type}"/>`);
  };
  const ids = slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("");
  part("ppt/presentation.xml", `${TYPE}.presentation.main+xml`, `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst><p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${SLIDE.cx}" cy="${SLIDE.cy}"/><p:notesSz cx="${NOTES.cx}" cy="${NOTES.cy}"/></p:presentation>`);
  parts.set("ppt/_rels/presentation.xml.rels", rels([["slideMaster", "slideMasters/slideMaster1.xml"], ["notesMaster", "notesMasters/notesMaster1.xml"],
    ...slides.map((_, i) => ["slide", `slides/slide${i + 1}.xml`]), ["presProps", "presProps.xml"], ["viewProps", "viewProps.xml"], ["theme", "theme/theme1.xml"], ["tableStyles", "tableStyles.xml"]]));
  part("ppt/presProps.xml", `${TYPE}.presProps+xml`, `${HEAD}<p:presentationPr ${NS}/>`);
  part("ppt/viewProps.xml", `${TYPE}.viewProps+xml`, `${HEAD}<p:viewPr ${NS}/>`);
  part("ppt/tableStyles.xml", `${TYPE}.tableStyles+xml`, `${HEAD}<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);
  for (const n of [1, 2]) part(`ppt/theme/theme${n}.xml`, "application/vnd.openxmlformats-officedocument.theme+xml", theme(n === 1 ? "Защита" : "Бележки"));
  part("ppt/slideMasters/slideMaster1.xml", `${TYPE}.slideMaster+xml`, MASTER);
  parts.set("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["slideLayout", "../slideLayouts/slideLayout2.xml"], ["theme", "../theme/theme1.xml"]]));
  [COVER_LAYOUT, TEXT_LAYOUT].forEach((xml, i) => {
    part(`ppt/slideLayouts/slideLayout${i + 1}.xml`, `${TYPE}.slideLayout+xml`, xml);
    parts.set(`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, rels([["slideMaster", "../slideMasters/slideMaster1.xml"]]));
  });
  part("ppt/notesMasters/notesMaster1.xml", `${TYPE}.notesMaster+xml`, NOTES_MASTER);
  parts.set("ppt/notesMasters/_rels/notesMaster1.xml.rels", rels([["theme", "../theme/theme2.xml"]]));
  slides.forEach((slide, i) => {
    const links = [["slideLayout", `../slideLayouts/slideLayout${slide.layout === "cover" ? 1 : 2}.xml`], ["notesSlide", `../notesSlides/notesSlide${i + 1}.xml`]];
    let figure = null;
    if (slide.figure) {
      const path = `diagrams/${slide.figure}.png`;
      const known = figures.get(path);
      if (!known) throw new Error(`slides.md:${slide.line}: ${path} is not a figure of the thesis`);
      const png = read(path);
      const size = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
      const vector = path.replace(/png$/, "svg");
      const svg = size.width < SHARP_PX && read(vector) !== null;
      figure = { ...known, size, svg };
      links.push(["image", `../media/${add(path)}`]);
      if (svg) links.push(["image", `../media/${add(vector)}`]);
    }
    part(`ppt/slides/slide${i + 1}.xml`, `${TYPE}.slide+xml`, slideXml(slide, i, figure));
    parts.set(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels(links));
    part(`ppt/notesSlides/notesSlide${i + 1}.xml`, `${TYPE}.notesSlide+xml`, notesXml(slide));
    parts.set(`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, rels([["notesMaster", "../notesMasters/notesMaster1.xml"], ["slide", `../slides/slide${i + 1}.xml`]]));
  });
  part("docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml", `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(cover.title)}</dc:title><dc:creator>${escapeXml(cover.author)}</dc:creator><dc:language>bg-BG</dc:language></cp:coreProperties>`);
  part("docProps/app.xml", "application/vnd.openxmlformats-officedocument.extended-properties+xml", `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Slides>${slides.length}</Slides><Notes>${slides.length}</Notes></Properties>`);
  parts.set("_rels/.rels", rels([["officeDocument", "ppt/presentation.xml"], ["http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"], ["extended-properties", "docProps/app.xml"]]));
  for (const [path, name] of media) parts.set(`ppt/media/${name}`, read(path));
  const content = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/>${types.join("")}</Types>`;
  return writeZip(new Map([["[Content_Types].xml", content], ...parts]));
}

/** The names of the parts in which two packages differ; the bytes of the archive may depend on the zlib of Node. */
export function differences(a, b) {
  const [left, right] = [readZip(a), readZip(b)];
  return [...new Set([...left.keys(), ...right.keys()])].filter((name) => !left.has(name) || !right.has(name) || !left.get(name).equals(right.get(name)));
}

/** Builds the slides of a thesis directory. */
export function presentation(dir) {
  const sections = readSections(join(dir, "chapters"), "chapters");
  const slides = parseSlides(readFileSync(join(dir, "presentation", "slides.md"), "utf8"));
  const read = (path) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path)) : null);
  const buffer = buildSlides({ slides, figures: thesisFigures(sections), read, cover: JSON.parse(readFileSync(join(dir, "cover.json"), "utf8")) });
  return { buffer, slides, sections };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "thesis");
  const file = join(dir, "presentation", "defence.pptx");
  const { buffer, slides } = presentation(dir);
  if (process.argv.includes("--check")) {
    const changed = existsSync(file) ? differences(readFileSync(file), buffer) : ["the file"];
    if (changed.length) console.error(`defence.pptx is out of date (${changed.join(", ")}): run node tools/thesis/slides.mjs`);
    process.exitCode = changed.length ? 1 : 0;
  } else {
    writeFileSync(file, buffer);
    console.log(`wrote ${file}: ${slides.length} slides, ${Math.round(buffer.length / 1024)} KB`);
  }
}
