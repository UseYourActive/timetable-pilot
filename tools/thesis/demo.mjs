#!/usr/bin/env node
// Prepares the demonstration of the defence (thesis/presentation/demo.md, #120) on a running system, and rehearses it.
//
//   node tools/thesis/demo.mjs [--base http://localhost:8088] [--user staff.dev] [--rehearse] [--pictures <directory>]
//
// The password is read from DEMO_PASSWORD, so that it is not in the history of the shell; for staff.dev on a local
// system the public one of compose.override.yaml is the default.
//
// Prepared through the public API: the sample data/ai-sit.json, the made-up students of data/synthetic/students.csv,
// a published timetable and a published exam schedule of data/synthetic/exam-session-regular.json. What exists is used
// again. A server with another dataset or exam session is left alone; the students of the sample are replaced.
//
// --rehearse goes through the steps of the demonstration in Chromium (Playwright of frontend/) and prints when each
// was reached; it leaves one more published timetable of the same data. --token-file <file> takes the token of the
// workspace (.run/staff-token), which has no Keycloak; the script then answers the calls of the authentication itself.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The weekly classes of data/ai-sit.json, by which the sample is recognised. */
export const SAMPLE_LESSONS = 251;
/** The exams of data/synthetic/exam-session-regular.json, by which the sample session is recognised. */
export const SAMPLE_EXAMS = 11;
/** The time limit typed in the demonstration, in seconds. */
export const DEMO_SECONDS = 30;

/** The dataset to use, null when the server is empty; throws when the server holds other data. */
export function sampleOf(datasets) {
  const other = datasets.find((d) => d.lessons !== SAMPLE_LESSONS);
  if (other) throw new Error(`the server holds the dataset "${other.name}", which is not the sample; nothing was changed`);
  return datasets[0] ?? null;
}

/** The exam session to use, null when there is none; throws when the server holds another one. */
export function sampleSessionOf(sessions) {
  const other = sessions.find((s) => s.exams !== SAMPLE_EXAMS);
  if (other) throw new Error(`the server holds the exam session "${other.name}", which is not the sample; nothing was changed`);
  return sessions[0] ?? null;
}

/** The first made-up student of the third year of Софтуерни и интернет технологии. */
export function studentNumber(csv) {
  const fields = csv.split("\n").map((line) => line.split(";")).find((f) => f[1] === "Софтуерни и интернет технологии" && f[2] === "3" && f[3] === "BULGARIAN");
  return fields[0];
}

/** Calls of the API with a token that is taken again when it has run out. */
function client(base, token) {
  let current;
  const call = async (method, path, body, type = "application/json", again = true) => {
    current ??= await token();
    const res = await fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${current}`, ...(body ? { "Content-Type": type } : {}) }, body });
    if (res.status === 401 && again) {
      current = undefined;
      return call(method, path, body, type, false);
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${text}`);
    return text ? JSON.parse(text) : undefined;
  };
  return call;
}

/** Plans, waits and publishes, unless something is published already. */
async function publish(api, path, request) {
  if ((await api("GET", path)).some((run) => run.publication === "PUBLISHED")) return "was published before";
  const { id } = await api("POST", path, JSON.stringify({ ...request, timeLimitSeconds: DEMO_SECONDS }));
  let run;
  do {
    await new Promise((r) => setTimeout(r, 2000));
    run = await api("GET", `${path}/${id}`);
  } while (run.status === "SOLVING");
  if (run.status !== "SOLVED") throw new Error(`${path}/${id} is ${run.status}: ${run.error ?? "no reason given"}`);
  await api("POST", `${path}/${id}/publish`);
  return `published with ${run.score}`;
}

async function prepare(api) {
  const file = (path) => readFileSync(join(root, path));
  const name = (text) => encodeURIComponent(text);
  // Both are looked at before the first change.
  let dataset = sampleOf(await api("GET", "/api/datasets"));
  let session = sampleSessionOf(await api("GET", "/api/exam-sessions"));
  dataset ??= await api("POST", `/api/datasets?name=${name("Примерни данни")}`, file("data/ai-sit.json"));
  await api("PUT", `/api/datasets/${dataset.id}/students`, file("data/synthetic/students.csv"), "text/csv; charset=UTF-8");
  session ??= await api("POST", `/api/exam-sessions?name=${name("Пример: изпитна сесия")}`, file("data/synthetic/exam-session-regular.json"));
  const [timetable, exams] = await Promise.all([
    publish(api, "/api/timetables", { datasetId: dataset.id }),
    publish(api, "/api/exam-schedules", { sessionId: session.id }),
  ]);
  console.log(`timetable: ${timetable}\nexam schedule: ${exams}`);
}

/** The steps of demo.md in the browser, with the second at which each was reached. */
async function rehearse({ base, number, token, user, password, pictures }) {
  const { chromium } = createRequire(join(root, "frontend", "package.json"))("@playwright/test");
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const open = async (staff) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "bg-BG", timezoneId: "Europe/Sofia" });
    const session = { json: { accessToken: token, expiresIn: 3600, roles: ["staff"] } };
    if (token) await context.route("**/auth/refresh", (route) => route.fulfill(staff ? session : { status: 401, json: { title: "Unauthorized" } }));
    return context.newPage();
  };
  if (pictures) mkdirSync(pictures, { recursive: true });
  let started;
  let step = 0;
  const reached = async (page, text) => {
    console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} s  ${text}`);
    if (pictures) await page.screenshot({ path: join(pictures, `demo-${++step}.png`), animations: "disabled" });
  };
  try {
    // Before the talk: two tabs, the visitor and the logged in member of staff.
    const [visitor, staff] = [await open(false), await open(true)];
    await visitor.goto(`${base}/#search`);
    await staff.goto(`${base}/#generate`);
    if (!token) {
      await staff.getByLabel("Потребителско име").fill(user);
      await staff.getByLabel("Парола").fill(password);
      await staff.getByRole("button", { name: "Вход" }).last().click();
    }
    await staff.getByRole("heading", { name: /Генериране на разпис/ }).waitFor();
    await staff.getByLabel("Време (секунди)").fill(String(DEMO_SECONDS));

    started = Date.now();
    await staff.getByRole("button", { name: "Генерирай" }).click();
    const run = staff.locator("tr.Mui-selected");
    await run.waitFor();
    await reached(staff, "generating has started");
    await visitor.getByLabel("Факултетен номер").fill(number);
    await visitor.getByRole("button", { name: "Покажи разписа" }).click();
    await visitor.getByRole("region", { name: /^Разпис / }).first().waitFor();
    await reached(visitor, `the timetable of student ${number} is shown`);
    await visitor.getByRole("button", { name: "Предишна седмица" }).click();
    await reached(visitor, "the week before is shown");
    await visitor.getByRole("tab", { name: "Изпити" }).click();
    await visitor.getByRole("heading", { name: /^Редовна сесия/ }).first().waitFor();
    await reached(visitor, "the exam schedule is shown");
    await run.getByRole("cell", { name: /^Готов/ }).waitFor({ timeout: (DEMO_SECONDS + 30) * 1000 });
    await staff.locator(".MuiAccordionSummary-root").first().waitFor();
    await reached(staff, "generating has ended, the explanation is shown");
    await staff.getByRole("tab", { name: "Разписи" }).click();
    await staff.getByRole("button", { name: "Публикувай" }).click();
    await staff.getByRole("dialog").getByRole("button", { name: "Публикувай" }).click();
    await staff.getByText(/^Публикуван /).waitFor();
    await reached(staff, "the new timetable is published");
  } finally {
    await browser.close();
  }
}

async function main(args) {
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const base = option("--base", "http://localhost:8088");
  const user = option("--user", "staff.dev");
  const password = process.env.DEMO_PASSWORD ?? (user === "staff.dev" ? "dev-staff-password" : undefined);
  const tokenFile = option("--token-file");
  const token = tokenFile && readFileSync(tokenFile, "utf8").trim();
  if (!token && !password) throw new Error("set DEMO_PASSWORD to the password of the user");
  const login = async () => {
    const res = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: user, password }) });
    if (!res.ok) throw new Error(`login as ${user}: HTTP ${res.status}`);
    return (await res.json()).accessToken;
  };
  await prepare(client(base, token ? async () => token : login));
  const number = studentNumber(readFileSync(join(root, "data/synthetic/students.csv"), "utf8"));
  console.log(`ready at ${base}; faculty number for the demonstration: ${number}`);
  if (args.includes("--rehearse")) await rehearse({ base, number, token, user, password, pictures: option("--pictures") });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message ?? e);
    process.exitCode = 1;
  });
}
