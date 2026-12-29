import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkSvg, crossedTexts, download, fillExtensionHeads, hollowSymbols, renderDiagrams } from "./diagrams.mjs";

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

const circle = (radius, fill) => `<ellipse cx="50" cy="40" rx="${radius}" ry="${radius}" fill="${fill}" style="stroke:#000;stroke-width:1;"/>`;
const drawing = (...shapes) => `<svg width="600px">${shapes.join("")}<text fill="#000" font-size="13">Вход</text></svg>`;
test("a hollow start or end symbol fails and is named, filled ones pass (#728)", () => {
  for (const fill of ["none", "#FFF", "#FFFFFF"]) {
    const start = checkSvg(drawing(circle(10, fill)));
    assert.equal(start.length, 1);
    assert.match(start[0], /start symbol at x=50, y=40 is not filled black/);
    const end = checkSvg(drawing(circle(11, "none"), circle(6, fill)));
    assert.equal(end.length, 1);
    assert.match(end[0], /end symbol at x=50, y=40 is not filled black/);
  }
  assert.deepEqual(checkSvg(drawing(circle(10, "#000"), circle(11, "none"), circle(6, "#000000"))), []);
});
test("white use cases, actors and interfaces are no start or end symbols (#728)", () => {
  const useCase = (rx, ry) => `<ellipse cx="90" cy="90" rx="${rx}" ry="${ry}" fill="#FFF" style="stroke:#000;"/>`;
  assert.deepEqual(checkSvg(drawing(circle(8, "#FFF"), useCase(69.392, 16.278), useCase(20, 10), useCase(10, 6))), []);
});

const diagrams = new URL("../../thesis/diagrams/", import.meta.url);
test("initial and final nodes of the stored diagrams and examples are filled, as UML 2.5.1 draws them (#119, #728)", () => {
  for (const [dir, least] of [[diagrams, 20], [new URL("examples/", diagrams), 5]]) {
    let nodes = 0;
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".svg"))) {
      const content = readFileSync(new URL(file, dir), "utf8");
      nodes += [...content.matchAll(/<ellipse [^>]*rx="(10|6)" ry="\1"/g)].length;
      assert.deepEqual(hollowSymbols(content), [], file);
    }
    assert.ok(nodes > least, `${nodes} nodes found in ${dir}`);
  }
});

const attribute = (attributes, name) => Number(new RegExp(`\\s${name}="([\\d.-]+)"`).exec(attributes)?.[1]);
/** The composite states of an SVG with the box of their visible title: only they have a frame without filling over a title bar. */
function compositeStates(content) {
  const states = [];
  for (const [, frame, texts] of content.matchAll(/<rect([^>]*fill="none"[^>]*)\/><line[^>]*\/>((?:<text[^>]*>[^<]*<\/text>)+)/g)) {
    const lines = [...texts.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)]
      .map(([, attributes, raw]) => ({ attributes, raw: raw.replace(/&#160;/g, "\u00a0") }))
      .filter(({ raw }) => raw.trim()); // trim() also removes non-breaking spaces
    const [{ attributes, raw }] = lines;
    const baseline = attribute(attributes, "y");
    const perChar = attribute(attributes, "textLength") / raw.length;
    const left = attribute(attributes, "x") + perChar * (raw.length - raw.trimStart().length);
    states.push({
      title: raw.trim(), room: baseline - attribute(frame, "y"), left, right: left + perChar * raw.trim().length,
      top: baseline - attribute(attributes, "font-size") * 0.75, bottom: baseline + 3,
    });
  }
  return states;
}
/** Points along the arrows: PlantUML writes each as one M and cubic curves, and its head as a polygon. */
function arrowPoints(content) {
  const points = [];
  const numbers = (text) => text.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const line = (list) => {
    for (let i = 0; i + 7 < list.length; i += 6) {
      const [x0, y0, x1, y1, x2, y2, x3, y3] = list.slice(i, i + 8);
      for (let step = 0; step <= 500; step++) {
        const t = step / 500, u = 1 - t;
        const at = (a, b, c, d) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d;
        points.push([at(x0, x1, x2, x3), at(y0, y1, y2, y3)]);
      }
    }
  };
  for (const [, link] of content.matchAll(/<g class="link"[^>]*>([\s\S]*?)<\/g>/g)) {
    for (const [, d] of link.matchAll(/<path d="([^"]*)"/g)) {
      assert.match(d, /^M[\d.,-]+ C[\d., C-]+$/, "an arrow of cubic curves");
      line(numbers(d));
    }
    for (const [, corners] of link.matchAll(/<polygon points="([^"]*)"/g)) {
      const list = numbers(corners);
      for (let i = 0; i < list.length; i += 2) points.push([list[i], list[i + 1]]);
    }
  }
  return points;
}
const crossed = (state, points) => points.some(([x, y]) => x > state.left && x < state.right && y > state.top && y < state.bottom);

for (const [file, titles] of [["3.7-navigation", ["Изгледи за всички", "Изгледи на служителя"]], ["3.4-state-timetable", ["SOLVED"]]]) {
  test(`the titles of the composite states of ${file} are clear of borders and arrows (#728)`, () => {
    const content = readFileSync(new URL(`${file}.svg`, diagrams), "utf8");
    const states = compositeStates(content);
    assert.deepEqual(states.map(({ title }) => title).sort(), titles);
    const points = arrowPoints(content);
    assert.ok(points.length > 1000, "arrows found");
    for (const state of states) {
      assert.ok(state.room >= 17, `"${state.title}" is ${state.room.toFixed(1)} px below its border`);
      assert.ok(!crossed(state, points), `an arrow runs through "${state.title}"`);
    }
  });
}
test("an arrow through the title of a composite state is found (#728)", () => {
  const state = `<rect x="0" y="0" width="200" height="90" fill="none" style="stroke:#000;"/><line x1="0" y1="35" x2="200" y2="35"/><text x="40" y="12" font-size="13">\u00a0</text><text x="20" y="27" font-size="13" textLength="100">Вход\u00a0\u00a0\u00a0\u00a0</text>`;
  const arrow = (x) => `<g class="link" id="a"><path d="M${x},-50 C${x},-20 ${x},20 ${x},60" fill="none"/></g>`;
  const [title] = compositeStates(state);
  assert.deepEqual([title.title, title.room, title.left, title.right], ["Вход", 27, 20, 70]);
  assert.ok(crossed(title, arrowPoints(arrow(60))));
  assert.ok(!crossed(title, arrowPoints(arrow(90)))); // over the spaces behind the title
});
