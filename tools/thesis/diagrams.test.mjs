import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkSvg, crossedTexts, download, fillExtensionHeads, renderDiagrams } from "./diagrams.mjs";

const svg = (width, text, fill = "#000000") => `<svg width="${width}px"><text fill="${fill}" font-size="13">${text}</text></svg>`;

test("text of a narrow diagram prints at 9.75 pt and passes", () => assert.deepEqual(checkSvg(svg(600, "Решател")), []));
test("a wide diagram prints below 9 pt and fails", () => assert.match(checkSvg(svg(900, "Решател"))[0], /prints at 6\.5 pt/));
test("a diagram higher than a page is made smaller by the build, so its text fails too", () => {
  const high = (height) => `<svg width="300px" height="${height}px"><text fill="#000000" font-size="13">Решател</text></svg>`;
  assert.deepEqual(checkSvg(high(930)), []);
  assert.match(checkSvg(high(1249))[0], /prints at 6\.7 pt/);
});
test("coloured text fails", () => assert.ok(checkSvg(svg(600, "Решател", "#FF0000")).some((p) => /not black/.test(p))));
test("English words fail, UML keywords and code names pass", () => {
  assert.ok(checkSvg(svg(600, "solve the plan")).some((p) => /not Bulgarian/.test(p)));
  assert.deepEqual(checkSvg(svg(600, "ref Решаване «extend» TimetableSolver JDBC")), []);
});
test("extension heads are filled", () => {
  const out = fillExtensionHeads('<polygon points="1,2" fill="none" style="stroke:#010101;stroke-width:1;"/>');
  assert.equal(out, '<polygon points="1,2" fill="#000000" style="stroke:#000000;stroke-width:1;"/>');
});
const port = (label) =>
  `<svg width="600px"><rect x="46" y="9" width="400" height="102" style="stroke:#000;"/><text x="${46 - label.length * 4.035}" y="102.067" font-size="13" textLength="${label.length * 8.07}">${label}</text></svg>`;
test("a label cut by the border of a rectangle fails, one padded outside passes", () => {
  assert.match(crossedTexts(port("вход"))[0], /"вход" is cut by the border/);
  assert.ok(checkSvg(port("вход")).some((p) => /cut by the border/.test(p)));
  assert.deepEqual(crossedTexts(port("вход" + "\u00a0".repeat(10))), []);
  assert.deepEqual(crossedTexts(port("вход").replace("stroke:#000;", "")), []);
});
const java = spawnSync("java", ["-version"]).status === 0;
test("a broken diagram makes the render fail", { skip: !java && "no Java" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "diagrams-"));
  writeFileSync(join(dir, "bad.puml"), "@startuml\nclass A {\n@enduml\n");
  const { problems } = await renderDiagrams(dir);
  assert.match(problems[0], /PlantUML failed/);
});

const answers = (...list) => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const next = list.shift();
    if (next instanceof Error) throw next;
    return typeof next === "number"
      ? { ok: false, status: next, headers: new Headers() }
      : { ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => new TextEncoder().encode(next).buffer };
  };
  return { calls, fetchImpl };
};
test("a rate limit or a lost connection is tried again with growing waits", async () => {
  const { calls, fetchImpl } = answers(429, new Error("socket hang up"), 503, "jar");
  const waits = [];
  const bytes = await download("u", { fetchImpl, wait: async (ms) => waits.push(ms) });
  assert.equal(bytes.toString(), "jar");
  assert.equal(calls.length, 4);
  assert.deepEqual(waits, [1000, 2000, 4000]);
});
test("a missing file is not tried again, and the last answer is named after the last try", async () => {
  const missing = answers(404);
  await assert.rejects(download("u", { ...missing, wait: async () => {} }), /download of PlantUML failed: 404 u/);
  assert.equal(missing.calls.length, 1);
  const limited = answers(429, 429, 429, 429, 429, 429);
  const waits = [];
  await assert.rejects(download("u", { ...limited, wait: async (ms) => waits.push(ms) }), /failed: 429 u/);
  assert.equal(limited.calls.length, 6);
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 16000]);
});

test("initial and final nodes of the rendered diagrams are filled, as UML 2.5.1 draws them (#119)", () => {
  const dir = new URL("../../thesis/diagrams/", import.meta.url);
  let nodes = 0;
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".svg"))) {
    // PlantUML draws the initial node with radius 10 and the inside of the final node with radius 6
    for (const [node, fill] of readFileSync(new URL(file, dir), "utf8").matchAll(/<ellipse [^>]*rx="(?:10|6)" ry="(?:10|6)" fill="([^"]*)"[^>]*>/g)) {
      nodes++;
      assert.match(fill, /^#0{3}(0{3})?$/, `${file}: ${node}`);
    }
  }
  assert.ok(nodes > 20, `${nodes} nodes found`);
});
