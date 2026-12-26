import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkSvg, fillExtensionHeads, renderDiagrams } from "./diagrams.mjs";

const svg = (width, text, fill = "#000000") => `<svg width="${width}px"><text fill="${fill}" font-size="13">${text}</text></svg>`;

test("text of a narrow diagram prints at 9.75 pt and passes", () => assert.deepEqual(checkSvg(svg(600, "Решател")), []));
test("a wide diagram prints below 9 pt and fails", () => assert.match(checkSvg(svg(900, "Решател"))[0], /prints at 6\.5 pt/));
test("coloured text fails", () => assert.ok(checkSvg(svg(600, "Решател", "#FF0000")).some((p) => /not black/.test(p))));
test("English words fail, UML keywords and code names pass", () => {
  assert.ok(checkSvg(svg(600, "solve the plan")).some((p) => /not Bulgarian/.test(p)));
  assert.deepEqual(checkSvg(svg(600, "ref Решаване «extend» TimetableSolver JDBC")), []);
});
test("extension heads are filled", () => {
  const out = fillExtensionHeads('<polygon points="1,2" fill="none" style="stroke:#010101;stroke-width:1;"/>');
  assert.equal(out, '<polygon points="1,2" fill="#000000" style="stroke:#000000;stroke-width:1;"/>');
});
const java = spawnSync("java", ["-version"]).status === 0;
test("a broken diagram makes the render fail", { skip: !java && "no Java" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "diagrams-"));
  writeFileSync(join(dir, "bad.puml"), "@startuml\nclass A {\n@enduml\n");
  const { problems } = await renderDiagrams(dir);
  assert.match(problems[0], /PlantUML failed/);
});
