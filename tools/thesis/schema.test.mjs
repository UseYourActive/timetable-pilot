import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FIGURES, generatedPart, migrationFiles, readSchema, schemaDiagram, schemaMarkdown, SECTION, staleRanges } from "./schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const diagrams = join(here, "..", "..", "thesis", "diagrams");

test("the tables of section 4.1 equal the migrations (node tools/thesis/schema.mjs --write)", () => {
  assert.equal(generatedPart(readFileSync(SECTION, "utf8")), schemaMarkdown(readSchema()));
});

test("the diagrams of the physical schema equal the migrations and show every table", () => {
  const tables = readSchema();
  for (const name of Object.keys(FIGURES)) assert.equal(readFileSync(join(diagrams, `${name}.puml`), "utf8"), schemaDiagram(tables, name), name);
  const drawn = Object.values(FIGURES).flatMap((figure) => figure.tables);
  assert.deepEqual([...drawn].sort(), [...tables.keys()].sort());
});

test("every range of migrations in the thesis ends at the newest migration: correct it, and explain what the new one adds", () => {
  const thesis = join(here, "..", "..", "thesis");
  const files = readdirSync(thesis, { recursive: true }).filter((name) => /\.(md|puml|json)$/.test(name));
  assert.ok(files.some((name) => /V1\s*до\s*V\d/u.test(readFileSync(join(thesis, name), "utf8"))), "no range found: does the text word it in another way?");
  assert.deepEqual(files.flatMap((name) => staleRanges(readFileSync(join(thesis, name), "utf8")).map((range) => `thesis/${name}:${range}`)), []);
});

test("a range that ends before or after the newest migration is stale, a single migration is not", () => {
  assert.deepEqual(staleRanges("миграциите (V1 до V17)\nв V1–V18 и V1-V19\nколоната (миграция V16)", 18), ["1: V1 до V17", "2: V1-V19"]);
  assert.deepEqual(staleRanges("V1 до V18, V1–V18", 18), []);
});

test("a unique index for some rows only is named with its condition", () => {
  const dir = mkdtempSync(join(tmpdir(), "schema-"));
  writeFileSync(join(dir, "V1__a.sql"), "CREATE TABLE room (id UUID PRIMARY KEY, state TEXT);\nCREATE UNIQUE INDEX room_one_idx ON room (id)\n  WHERE state = 'X';\n");
  const tables = readSchema(dir);
  assert.deepEqual(tables.get("room").indexes, [{ name: "room_one_idx", unique: true, columns: ["id"], where: "state = 'X'" }]);
  assert.match(schemaMarkdown(tables), /уникален индекс `room_one_idx` \(id\) само за редовете с `state = 'X'`/);
});

test("migrations are read in Flyway order with later changes of columns, keys and indexes", () => {
  const dir = mkdtempSync(join(tmpdir(), "schema-"));
  writeFileSync(join(dir, "V10__b.sql"), "ALTER TABLE a ALTER COLUMN b DROP NOT NULL, ADD COLUMN c UUID REFERENCES a (id) ON DELETE SET NULL;\nCREATE INDEX a_c_idx ON a (c);\n");
  writeFileSync(join(dir, "V2__a.sql"), "-- the first; with a semicolon\nCREATE TABLE a (\n  id UUID NOT NULL PRIMARY KEY,\n  b VARCHAR(20) NOT NULL,\n  CONSTRAINT a_b_key UNIQUE (b)\n);\nINSERT INTO a VALUES ('x;y', 'z');\n");
  assert.deepEqual(migrationFiles(dir), ["V2__a.sql", "V10__b.sql"]);
  const a = readSchema(dir).get("a");
  assert.deepEqual(a.primaryKey, ["id"]);
  assert.equal(a.columns.find((c) => c.name === "b").notNull, false);
  assert.deepEqual(a.columns.find((c) => c.name === "c").reference, { table: "a", column: "id", onDelete: "SET NULL" });
  assert.deepEqual(a.unique, [{ name: "a_b_key", columns: ["b"] }]);
  assert.deepEqual(a.indexes, [{ name: "a_c_idx", unique: false, columns: ["c"] }]);
});
