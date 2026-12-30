#!/usr/bin/env node
// The physical schema of section 4.1, read from the Flyway migrations in their order.
// Usage: node tools/thesis/schema.mjs [--write]   (--write regenerates the tables of 4.1 between its markers)
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
export const MIGRATIONS = join(root, "timetable-app", "src", "main", "resources", "db", "migration");
export const SECTION = join(root, "thesis", "chapters", "4.1-physical-model.md");
export const BEGIN = "<!-- schema:begin (node tools/thesis/schema.mjs --write) -->";
export const END = "<!-- schema:end -->";

/** Migrations in the order Flyway applies them: V1, V2, ..., V10. */
export function migrationFiles(dir = MIGRATIONS) {
  return readdirSync(dir)
    .filter((name) => /^V\d+__.*\.sql$/.test(name))
    .sort((a, b) => Number(/^V(\d+)/.exec(a)[1]) - Number(/^V(\d+)/.exec(b)[1]));
}

/**
 * The ranges of migrations in a text („V1 до V20“, „V1–V20“) that do not end at the newest one, each as "<line>: <range>".
 * A new migration makes them false, and no generated table shows it.
 */
export function staleRanges(text, newest = Number(/^V(\d+)/.exec(migrationFiles().at(-1))[1])) {
  return text.split("\n").flatMap((line, i) => [...line.matchAll(/V1\s*(?:до|[-–—])\s*V(\d+)/gu)]
    .filter((match) => Number(match[1]) !== newest)
    .map((match) => `${i + 1}: ${match[0]}`));
}

/** Splits at commas that are not inside parentheses. */
function splitTop(text) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) { parts.push(current.trim()); current = ""; continue; }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const TYPE = /^(BIGSERIAL|UUID|TEXT|JSONB|BOOLEAN|INTEGER|DATE|TIMESTAMP WITH TIME ZONE|VARCHAR\s*\(\d+\))/i;

function parseColumn(definition) {
  const match = /^(\w+)\s+(.*)$/s.exec(definition.trim());
  const name = match[1];
  const rest = match[2].replace(/\s+/g, " ").trim();
  const type = TYPE.exec(rest)?.[1].replace(/\s+/g, "").replace("TIMESTAMPWITHTIMEZONE", "TIMESTAMP WITH TIME ZONE");
  if (!type) throw new Error(`unknown type of column ${name}: ${rest}`);
  const reference = /REFERENCES (\w+) \((\w+)\)(?: ON DELETE (CASCADE|SET NULL))?/i.exec(rest);
  return {
    name,
    type,
    notNull: /NOT NULL/i.test(rest) || /PRIMARY KEY/i.test(rest) || /^BIGSERIAL/i.test(type),
    primary: /PRIMARY KEY/i.test(rest),
    default: /DEFAULT (\S+)/i.exec(rest)?.[1],
    reference: reference && { table: reference[1], column: reference[2], onDelete: reference[3]?.toUpperCase() },
  };
}

/** Statements of a migration without comments and data changes. */
function statements(sql) {
  return sql
    .split("\n").map((line) => line.replace(/--.*$/, "")).join("\n")
    .match(/(?:'[^']*'|[^;'])+/g).map((s) => s.trim()).filter(Boolean);
}

/** The tables after all migrations: columns, primary key, foreign keys, unique and check constraints, indexes. */
export function readSchema(dir = MIGRATIONS) {
  const tables = new Map();
  for (const file of migrationFiles(dir)) {
    for (const statement of statements(readFileSync(join(dir, file), "utf8"))) {
      let match;
      if ((match = /^CREATE TABLE (\w+) \(([\s\S]*)\)$/i.exec(statement))) {
        const table = { name: match[1], migration: file.replace(/__.*/, ""), columns: [], primaryKey: [], unique: [], checks: [], indexes: [] };
        for (const part of splitTop(match[2])) {
          let inner;
          if ((inner = /^PRIMARY KEY \(([^)]+)\)$/i.exec(part))) table.primaryKey = inner[1].split(",").map((c) => c.trim());
          else if ((inner = /^CONSTRAINT (\w+) UNIQUE \(([^)]+)\)$/i.exec(part))) table.unique.push({ name: inner[1], columns: inner[2].split(",").map((c) => c.trim()) });
          else if ((inner = /^CONSTRAINT (\w+) CHECK (.+)$/is.exec(part))) table.checks.push({ name: inner[1], expression: inner[2].replace(/\s+/g, " ") });
          else table.columns.push(parseColumn(part));
        }
        for (const column of table.columns) if (column.primary) table.primaryKey.push(column.name);
        tables.set(table.name, table);
      } else if ((match = /^ALTER TABLE (\w+)\s+([\s\S]*)$/i.exec(statement))) {
        const table = tables.get(match[1]);
        for (const action of splitTop(match[2]).map((a) => a.replace(/\s+/g, " "))) {
          let inner;
          if ((inner = /^ADD COLUMN (.+)$/is.exec(action))) table.columns.push(parseColumn(inner[1]));
          else if ((inner = /^ALTER COLUMN (\w+) DROP NOT NULL$/i.exec(action))) table.columns.find((c) => c.name === inner[1]).notNull = false;
          else if ((inner = /^ADD CONSTRAINT (\w+) CHECK (.+)$/is.exec(action))) table.checks.push({ name: inner[1], expression: inner[2].replace(/\s+/g, " ") });
          else throw new Error(`${file}: unknown change ${action}`);
        }
      } else if ((match = /^CREATE (UNIQUE )?INDEX (\w+) ON (\w+) \(([^)]+)\)(?:\s+WHERE\s+([\s\S]+))?$/i.exec(statement))) {
        tables.get(match[3]).indexes.push({ name: match[2], unique: Boolean(match[1]), columns: match[4].split(",").map((c) => c.trim()), ...(match[5] && { where: match[5].replace(/\s+/g, " ") }) });
      } else if (!/^(INSERT|UPDATE|DELETE)\b/i.test(statement)) {
        throw new Error(`${file}: statement not understood: ${statement.slice(0, 60)}`);
      }
    }
  }
  return tables;
}

/** The keys and constraints of one column, in Bulgarian. */
function keys(table, column) {
  const out = [];
  if (table.primaryKey.includes(column.name)) out.push(table.primaryKey.length > 1 ? "PK (съставен)" : "PK");
  if (column.reference) out.push(`FK → ${column.reference.table}.${column.reference.column}${column.reference.onDelete ? `, ON DELETE ${column.reference.onDelete}` : ""}`);
  for (const unique of table.unique) if (unique.columns.includes(column.name)) out.push(`UNIQUE (${unique.columns.join(", ")})`);
  if (column.default) out.push(`DEFAULT ${column.default}`);
  return out.join("; ") || "–";
}

const TITLES = {
  room: "аудитории",
  dataset: "импортирани данни от перфокартите",
  timetable: "изпълнения на седмичния решател",
  app_setting: "настройки",
  outbox_event: "събития за другите модули (outbox)",
  export_file: "готови експорти",
  calendar_file: "календарни файлове",
  exam_calendar_file: "календарни файлове на изпитния разпис",
  student: "факултетни номера",
  teacher_availability: "желания и забрани на преподавателите",
  lifted_commitment: "заетости, които не блокират преподавателя",
  non_teaching_day: "неучебни дни",
  exam_session: "импортирани изпитни сесии",
  exam_schedule: "изпълнения на изпитния решател",
  lesson_cancellation: "отпаднали занятия",
};

/** The Markdown of the generated part of 4.1: one table per database table, with its constraints and indexes. */
export function schemaMarkdown(tables) {
  const out = [];
  for (const table of tables.values()) {
    const title = TITLES[table.name];
    if (!title) throw new Error(`table ${table.name} has no Bulgarian title in tools/thesis/schema.mjs`);
    out.push(`Table: ${table.name} – ${title} (създадена в ${table.migration}) {#tbl:schema-${table.name.replace(/_/g, "-")}}`, "");
    out.push("| Колона | Тип | NULL | Ключ и ограничение |", "| --- | --- | --- | --- |");
    for (const column of table.columns) {
      out.push(`| ${column.name} | ${column.type} | ${column.notNull ? "не" : "да"} | ${keys(table, column)} |`);
    }
    out.push("");
    const extra = [
      ...table.checks.map((check) => `проверка \`${check.name}\`: \`${check.expression}\``),
      ...table.indexes.map((index) => `${index.unique ? "уникален " : ""}индекс \`${index.name}\` (${index.columns.join(", ")})${index.where ? ` само за редовете с \`${index.where}\`` : ""}`),
    ];
    const ref = `@tbl:schema-${table.name.replace(/_/g, "-")}`;
    out.push(extra.length ? `Освен ключовете ${ref} има: ${extra.join("; ")}.` : `Освен ключовете ${ref} няма индекси и проверки.`, "");
  }
  return out.join("\n").trimEnd();
}

/** The three figures of 4.1: which tables each shows. A table of another figure is drawn without columns. */
export const FIGURES = {
  "4.1-schema-timetable": { title: "Физическа схема: седмичен разпис", tables: ["dataset", "timetable", "export_file", "calendar_file", "lesson_cancellation"], others: [] },
  "4.1-schema-exams": { title: "Физическа схема: изпити и събития", tables: ["exam_session", "exam_schedule", "exam_calendar_file", "outbox_event"], others: ["timetable"] },
  "4.1-schema-catalogs": { title: "Физическа схема: каталози и настройки без външни ключове", tables: ["room", "app_setting", "student", "teacher_availability", "lifted_commitment", "non_teaching_day"], others: [],
    below: [["room", "teacher_availability"], ["app_setting", "student"], ["student", "non_teaching_day"], ["teacher_availability", "lifted_commitment"]] },
};

const SHORT = { "TIMESTAMP WITH TIME ZONE": "TIMESTAMPTZ" };

/** PlantUML of one figure: tables as classes «table», columns with type and key, foreign keys as associations. */
export function schemaDiagram(tables, name) {
  const figure = FIGURES[name];
  const shown = [...figure.tables, ...figure.others];
  const out = ["@startuml", "!include style.iuml", `' ${figure.title}. Генерирано от миграциите: node tools/thesis/schema.mjs --write`, `' латиница: table PK FK ${[...new Set(shown.flatMap((t) => [t, ...tables.get(t).columns.map((c) => c.name)]))].join(" ")}`, "hide circle", "hide methods"];
  for (const tableName of shown) {
    const table = tables.get(tableName);
    if (!figure.tables.includes(tableName)) { out.push(`class ${tableName} <<table>>`, `hide ${tableName} members`); continue; }
    out.push(`class ${tableName} <<table>> {`);
    for (const column of table.columns) {
      const marks = [table.primaryKey.includes(column.name) && "PK", column.reference && "FK"].filter(Boolean);
      out.push(`  {field} ${column.name} : ${SHORT[column.type] ?? column.type}${column.notNull ? "" : " [0..1]"}${marks.length ? ` {${marks.join(", ")}}` : ""}`);
    }
    out.push("}");
  }
  for (const tableName of figure.tables) {
    for (const column of tables.get(tableName).columns) {
      // A table that refers to itself (timetable.source_timetable_id) keeps only its mark FK: the loop makes the figure too wide.
      if (!column.reference || !shown.includes(column.reference.table) || column.reference.table === tableName) continue;
      const many = column.notNull ? "1" : "0..1";
      out.push(`${column.reference.table} "${many}" -- "0..*" ${tableName} : по ${column.name}`);
    }
  }
  // Tables without keys between them stand side by side; these pairs put the second below the first.
  for (const [upper, lower] of figure.below ?? []) out.push(`${upper} -[hidden]-> ${lower}`);
  out.push("legend bottom", "PK първичен ключ, FK външен ключ, [0..1] допуска NULL", "endlegend", "@enduml");
  return out.join("\n") + "\n";
}

/** The generated part of the section text, between the markers. */
export function generatedPart(text) {
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start === -1 || end === -1) throw new Error(`4.1 has no markers ${BEGIN} ... ${END}`);
  return text.slice(start + BEGIN.length, end).trim();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const markdown = schemaMarkdown(readSchema());
  if (process.argv.includes("--write")) {
    const text = readFileSync(SECTION, "utf8");
    const start = text.indexOf(BEGIN) + BEGIN.length;
    writeFileSync(SECTION, `${text.slice(0, start)}\n\n${markdown}\n\n${text.slice(text.indexOf(END))}`);
    for (const name of Object.keys(FIGURES)) writeFileSync(join(root, "thesis", "diagrams", `${name}.puml`), schemaDiagram(readSchema(), name));
    console.log(`wrote the tables of ${SECTION} and the diagrams ${Object.keys(FIGURES).join(", ")}`);
  } else {
    console.log(markdown);
  }
}
