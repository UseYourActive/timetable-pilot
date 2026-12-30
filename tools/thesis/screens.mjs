#!/usr/bin/env node
// Screenshots of the running client for section 4.4 of the thesis (#115), always with the same data and size.
//
//   node tools/thesis/screens.mjs [--base http://localhost:5173] [--api http://localhost:8095] [--seconds 30] [--visitor | --rules]
//
// --visitor takes only the pictures of the visitor again, from the timetable an earlier execution on the same server
// planned and published; the record in thesis/data/4.4-screens.txt then stays and must name that timetable.
// --rules takes only the picture of the table of rules again. It shows no timetable, so it needs no application of main
// and no recorded run, and a branch that adds a rule can take it from its own server; the record stays.
//
// Needs the server with the sample (node tools/workspace/setup.mjs) and the client dev server
// (cd frontend && npx vite, port 5173, which forwards /api to the server). The workspace has no Keycloak, so the
// script answers the two calls of the authentication service itself: /auth/refresh and /auth/login return the
// week-long staff token of the setup (.run/staff-token) for the planner, and 401 for the visitor. Every other call
// goes to the real server. Data are prepared the way deploy/sample.sh prepares the online example: the sample
// data/ai-sit.json, the made-up students of data/synthetic/students.csv and the synthetic exam session
// data/synthetic/exam-session-regular.json; the timetable itself is planned, published and exported in the browser.
// thesis/data/4.4-screens.txt records the execution: the list of pictures and, for the planned timetable they show, the
// commit of main, the time limit, the score and each broken hard rule with its matches, causes and examples as
// GET /api/timetables/{id}/violations gives them. The text of 4.4 quotes these numbers (runs.test.mjs compares them).
// The pictures go to thesis/diagrams/4.4-*.png, 1280 x 800 CSS pixels at scale 1.5. The browser is the Chromium of
// Playwright or PLAYWRIGHT_CHROMIUM (default /usr/bin/chromium when it exists).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(join(root, 'frontend', 'package.json'));
const { chromium } = require('@playwright/test');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg('base', 'http://localhost:5173');
const API = arg('api', 'http://localhost:8095');
const SECONDS = Number(arg('seconds', '30'));
const OUT = join(root, 'thesis', 'diagrams');
const VIEWPORT = { width: 1280, height: 800 };
const SCALE = 1.5;
const token = readFileSync(join(root, '.run', 'staff-token'), 'utf8').trim();

async function api(method, path, body, type = 'application/json') {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': type } : {}) },
    body,
  });
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : undefined;
}

async function waitSolved(path) {
  for (let i = 0; i < 120; i++) {
    const run = await api('GET', path);
    if (run.status !== 'SOLVING') return run;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`${path} still solving`);
}

/** The sample dataset, its students and a planned, published exam schedule; created once, reused after. */
async function prepare() {
  const datasets = await api('GET', '/api/datasets');
  const dataset = datasets.find((d) => d.lessons === 251) ?? datasets[0];
  if (!dataset) throw new Error('no dataset: run node tools/workspace/setup.mjs first');
  await api('PUT', `/api/datasets/${dataset.id}/students`, readFileSync(join(root, 'data/synthetic/students.csv')), 'text/csv; charset=UTF-8');
  let sessions = await api('GET', '/api/exam-sessions');
  if (sessions.length === 0) {
    await api('POST', `/api/exam-sessions?name=${encodeURIComponent('Пример: изпитна сесия')}`,
      readFileSync(join(root, 'data/synthetic/exam-session-regular.json')));
    sessions = await api('GET', '/api/exam-sessions');
  }
  const schedules = await api('GET', '/api/exam-schedules');
  if (!schedules.some((s) => s.status === 'SOLVED')) {
    const run = await api('POST', '/api/exam-schedules', JSON.stringify({ sessionId: sessions[0].id, timeLimitSeconds: SECONDS }));
    const solved = await waitSolved(`/api/exam-schedules/${run.id}`);
    if (solved.status !== 'SOLVED') throw new Error(`exam schedule ${run.id} is ${solved.status}`);
    await api('POST', `/api/exam-schedules/${run.id}/publish`);
  }
  return dataset;
}

/** A third-year student of Софтуерни и интернет технологии, taught in Bulgarian: this group has classes on every day. */
function exampleNumber() {
  const line = readFileSync(join(root, 'data/synthetic/students.csv'), 'utf8')
    .split('\n')
    .map((l) => l.split(';'))
    .find((f) => f[1] === 'Софтуерни и интернет технологии' && f[2] === '3' && f[3] === 'BULGARIAN');
  return line[0];
}

async function session(browser, staff) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE, locale: 'bg-BG', timezoneId: 'Europe/Sofia' });
  const answer = (route) =>
    staff
      ? route.fulfill({ json: { accessToken: token, expiresIn: 3600, roles: ['staff'] } })
      : route.fulfill({ status: 401, json: { title: 'Unauthorized' } });
  await context.route('**/auth/refresh', answer);
  await context.route('**/auth/login', (route) => route.fulfill({ json: { accessToken: token, expiresIn: 3600, roles: ['staff'] } }));
  await context.route('**/auth/logout', (route) => route.fulfill({ status: 204 }));
  return context;
}

/** Scrolls so that the card with this heading starts 16 px below the top of the window; nothing above it is cut. */
async function cardOnTop(page, name) {
  const card = page.locator('.MuiPaper-root', { has: page.getByRole('heading', { name }) }).last();
  await card.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 16));
}

/** The option of a select for this dataset: its name, then a bracket that starts with `detail`. */
const optionOf = (dataset, detail = '') => new RegExp(`^${dataset.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(${detail}`);

const shots = [];
async function shot(page, name, options = {}) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.mouse.move(0, 0); // no field looks hovered
  await page.waitForTimeout(400);
  const file = join(OUT, `4.4-${name}.png`);
  // 'disabled' ends running transitions: a label must not be caught halfway to its place.
  await page.screenshot({ path: file, animations: 'disabled', ...options });
  shots.push(file);
  console.log(`thesis/diagrams/4.4-${name}.png`);
}

/**
 * The second way to an exam session (#884): the exams proposed from the imported sample, filtered to one specialty and
 * course and all ticked. The session is not created, so the pictures of the visitor stay as they are.
 */
async function proposalShot(page, dataset) {
  const choose = async (select, option) => {
    await page.getByRole('combobox', { name: select, exact: true }).click();
    await page.getByRole('option', { name: option }).first().click();
    await page.getByRole('listbox').waitFor({ state: 'detached' });
  };
  await page.getByRole('button', { name: 'Състави от импортирани данни' }).click();
  await page.getByText(/^Избрани: 0 от \d+$/).waitFor();
  await choose('Импорт', optionOf(dataset));
  await page.getByText(/^Избрани: 0 от \d+$/).waitFor();
  await choose('Специалност', /^Софтуерни и интернет технологии$/);
  await choose('Курс', /^2$/);
  await page.getByRole('checkbox', { name: 'Избери всички показани' }).click();
  await page.getByText('Избрани: 19 от 104', { exact: true }).waitFor();
  await cardOnTop(page, 'Нова изпитна сесия');
  await shot(page, 'exams-proposal');
}

/**
 * The published timetable of the example group in a calendar. The workspace runs no export service, so the .ics is
 * written by its CalendarBuilder through tools/thesis/GroupCalendar.java (classpath of timetable-export, built with
 * ./mvnw -pl timetable-export -am compile) and shown in FullCalendar with its iCalendar plugin, in the week view of
 * the second teaching week. FullCalendar 6 and ical.js 1 come from --calendar-libs (default ~/.cache/thesis-calendar,
 * filled once by: npm i --prefix ~/.cache/thesis-calendar fullcalendar@6 @fullcalendar/icalendar@6 ical.js@1).
 * The day ends at 20:00, as the last class does, and the rows fill the height, so that six lines fit into 90 minutes.
 */
async function calendarShot(browser) {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir, homedir } = await import('node:os');
  const libs = join(arg('calendar-libs', join(homedir(), '.cache', 'thesis-calendar')), 'node_modules');
  const work = mkdtempSync(join(tmpdir(), 'thesis-calendar-'));
  const timetables = await api('GET', '/api/timetables');
  const published = timetables.find((t) => t.status === 'PUBLISHED') ?? timetables[0];
  const sheets = await api('GET', `/api/timetables/${published.id}/sheets`);
  // The group with the most classes of the timetable, so the week shows a full picture.
  const sheet = sheets.reduce((best, s) => (s.entries.length > best.entries.length ? s : best));
  const settings = await api('GET', '/api/settings');
  writeFileSync(join(work, 'sheets.json'), JSON.stringify(sheets));
  writeFileSync(join(work, 'grid.json'), JSON.stringify(await api('GET', '/api/time-grid')));
  writeFileSync(join(work, 'settings.json'), JSON.stringify(settings));
  const cpFile = join(work, 'cp.txt');
  execFileSync(join(root, 'mvnw'), ['-q', '-B', '-pl', 'timetable-export', 'dependency:build-classpath', `-Dmdep.outputFile=${cpFile}`], { cwd: root, stdio: 'inherit' });
  const classpath = `${join(root, 'timetable-export', 'target', 'classes')}:${readFileSync(cpFile, 'utf8').trim()}`;
  const ics = join(work, 'group.ics');
  execFileSync('java', ['-cp', classpath, join(root, 'tools', 'thesis', 'GroupCalendar.java'),
    join(work, 'sheets.json'), join(work, 'grid.json'), join(work, 'settings.json'), sheet.key, ics], { stdio: 'inherit' });
  // The Monday of the second teaching week: week 1 may start in the middle of a week.
  const start = new Date(`${settings.termStartDate}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7) + 7);
  const week = start.toISOString().slice(0, 10);
  const html = `<!doctype html><html lang="bg"><head><meta charset="utf-8">
<script src="ical.js"></script><script src="fullcalendar.js"></script><script src="icalendar.js"></script><script src="bg.js"></script>
<style>body{font-family:Roboto,Arial,sans-serif;margin:8px 16px} .fc .fc-timegrid-event{font-size:12.5px;line-height:1.05}</style></head>
<body><div id="cal"></div><script>
const cal = new FullCalendar.Calendar(document.getElementById('cal'), {
  initialView: 'timeGridWeek', initialDate: '${week}', locale: 'bg', firstDay: 1, height: 784,
  slotMinTime: '07:00', slotMaxTime: '20:00', expandRows: true, allDaySlot: false, nowIndicator: false, slotEventOverlap: false,
  headerToolbar: { left: '', center: 'title', right: '' }, hiddenDays: [0, 6],
  eventContent: (arg) => ({ html: '<b>' + arg.timeText + '</b><br>' + arg.event.title
    + (arg.event.extendedProps.location ? '<br>' + arg.event.extendedProps.location : '') }),
  events: { url: 'group.ics', format: 'ics' },
  eventsSet: () => { document.body.dataset.events = String(cal.getEvents().length); }
});
cal.render();
</script></body></html>`;
  const files = {
    '/index.html': ['text/html', html],
    '/group.ics': ['text/calendar', readFileSync(ics)],
    '/ical.js': ['text/javascript', readFileSync(join(libs, 'ical.js', 'build', 'ical.js'))],
    '/fullcalendar.js': ['text/javascript', readFileSync(join(libs, 'fullcalendar', 'index.global.min.js'))],
    '/bg.js': ['text/javascript', readFileSync(join(libs, '@fullcalendar', 'core', 'locales', 'bg.global.min.js'))],
    '/icalendar.js': ['text/javascript', readFileSync(join(libs, '@fullcalendar', 'icalendar', 'index.global.min.js'))],
  };
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE, locale: 'bg-BG', timezoneId: 'Europe/Sofia' });
  await context.route('http://calendar.local/**', (route) => {
    const [type, body] = files[new URL(route.request().url()).pathname] ?? ['text/plain', ''];
    return route.fulfill({ contentType: type, body });
  });
  const page = await context.newPage();
  await page.goto('http://calendar.local/index.html');
  await page.waitForFunction(() => Number(document.body.dataset.events) > 0);
  await page.locator('.fc-timegrid-event').first().waitFor();
  await shot(page, 'calendar');
  console.log(`calendar: ${await page.evaluate(() => document.body.dataset.events)} events of ${sheet.key}, week of ${week}`);
  await context.close();
}

/**
 * The commit of main whose application the pictures show. The branch of a ticket disappears when it is merged, so
 * its own commits are no use in the record; the application must therefore be the same as on main.
 */
function commitOfMain() {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const commit = git('merge-base', 'HEAD', 'origin/main');
  const changed = git('diff', '--name-only', commit, '--', 'timetable-*', 'frontend/src', 'pom.xml', 'data/ai-sit.json', 'data/synthetic');
  if (changed) throw new Error(`the application differs from ${commit} of main:\n${changed}`);
  return commit;
}

/**
 * The newest timetable, which the browser has just planned, as lines for thesis/data/4.4-screens.txt. `shown` is the
 * path and answer of the last /violations request of the page: the server may choose other examples for a new request.
 */
async function recordRun(commit, shown) {
  const timetables = await api('GET', '/api/timetables');
  const run = timetables.reduce((a, b) => (Date.parse(b.createdAt) > Date.parse(a.createdAt) ? b : a));
  if (!shown.path?.includes(run.id)) throw new Error(`the page shows ${shown.path}, not the newest timetable ${run.id}`);
  const violations = shown.answer;
  return [
    '# The planned timetable of the pictures, from GET /api/timetables and the /violations answer the page shows; one execution of screens.mjs',
    `commit: ${commit}`,
    `timetable: ${run.id}`,
    `started: ${run.createdAt}`,
    `seconds: ${run.timeLimitSeconds}`,
    `score: ${run.score}`,
    `unassigned: ${run.unassigned}`,
    ...violations.filter((v) => v.hard).flatMap((v) => [
      `hard rule: ${v.rule} ${v.constraint}, ${v.matches} matches, ${v.score}`,
      ...(v.causes ?? []).map((c) => `  cause: ${c}`),
      ...v.examples.map((e) => `  example: ${e}`),
    ]),
  ];
}

/** The newest timetable of the server is the published one that the record names, planned by the same application. */
async function requireRecorded(commit) {
  const record = readFileSync(join(root, 'thesis', 'data', '4.4-screens.txt'), 'utf8');
  const [newest] = (await api('GET', '/api/timetables')).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (!record.includes(`timetable: ${newest?.id}\n`) || newest.publication !== 'PUBLISHED' || !record.includes(`commit: ${commit}\n`)) {
    throw new Error('the recorded timetable is not the newest published one of this server: run without --visitor');
  }
}

/** The table of rules on the settings page, which depends on the catalogue of rules and on no timetable. */
async function rulesShot(page) {
  await cardOnTop(page, 'Правила на планирането');
  await shot(page, 'rules');
}

async function openSettings(page) {
  await page.goto(`${BASE}/#settings`);
  await page.getByRole('heading', { name: 'Настройки' }).waitFor();
}

function launch() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  return chromium.launch(executablePath ? { executablePath } : {});
}

async function rulesOnly() {
  const browser = await launch();
  try {
    const page = await (await session(browser, true)).newPage();
    await openSettings(page);
    await page.getByRole('heading', { name: /^Задължителни правила/ }).waitFor();
    await rulesShot(page);
  } finally {
    await browser.close();
  }
}

async function main() {
  if (process.argv.includes('--rules')) return rulesOnly();
  const commit = commitOfMain();
  const visitorOnly = process.argv.includes('--visitor');
  if (visitorOnly) await requireRecorded(commit);
  const dataset = await prepare();
  let record;
  const shown = {};
  const browser = await launch();
  try {
    // The planner: import, plan, explanation, teachers, settings, publish, export.
    if (!visitorOnly) {
      const staff = await session(browser, true);
      const page = await staff.newPage();
      page.on('response', async (res) => {
        const path = new URL(res.url()).pathname;
        if (!/^\/api\/timetables\/[^/]+\/violations$/.test(path) || !res.ok()) return;
        const answer = await res.json().catch(() => undefined);
        if (answer) Object.assign(shown, { path, answer });
      });
      await page.goto(`${BASE}/#import`);
      await page.getByRole('heading', { name: 'Импорт на перфокарти' }).waitFor();
      await shot(page, 'import');

      await page.goto(`${BASE}/#generate`);
      await page.getByRole('heading', { name: /Генериране на разпис/ }).waitFor();
      await page.getByRole('combobox', { name: 'Данни' }).click();
      await page.getByRole('option', { name: optionOf(dataset, '251') }).first().click();
      await page.getByLabel('Време (секунди)').fill(String(SECONDS));
      await page.getByRole('button', { name: 'Генерирай' }).click();
      const started = page.locator('tr.Mui-selected');
      await started.waitFor();
      await page.waitForTimeout(4000);
      await shot(page, 'generate-running');
      await started.getByRole('cell', { name: /^Готов, / }).waitFor({ timeout: (SECONDS + 60) * 1000 });
      await shot(page, 'generate');
      // The explanation is already visible in the picture above, so open its first rule and bring the card to the
      // top of the window: the second picture then shows every broken rule and the lessons that break the first one.
      const rule = page.locator('.MuiAccordionSummary-root').first();
      await rule.click();
      await page.locator('.MuiAccordionDetails-root li').first().waitFor();
      await page.waitForTimeout(500);
      await cardOnTop(page, 'Обяснение на оценката');
      await shot(page, 'explanation');
      record = await recordRun(commit, shown);

      await page.getByRole('tab', { name: 'Разписи' }).click();
      await page.getByRole('region', { name: /^Разпис .+ курс група / }).first().waitFor();
      await page.getByRole('button', { name: 'Публикувай' }).click();
      const dialog = page.getByRole('dialog', { name: 'Публикуване на разписа' });
      await dialog.waitFor();
      await shot(page, 'publish');
      await dialog.getByRole('button', { name: 'Публикувай' }).click();
      await page.getByText(/^Публикуван /).waitFor();
      await shot(page, 'timetables-staff');

      const opened = page.waitForEvent('popup');
      await page.getByRole('button', { name: 'HTML експорт' }).click();
      const exported = await opened;
      await exported.setViewportSize(VIEWPORT);
      await exported.locator('section.sheet table').first().waitFor();
      await shot(exported, 'html-export');
      await exported.close();
      await calendarShot(browser);

      await page.goto(`${BASE}/#teachers`);
      await page.waitForLoadState('networkidle');
      const teacher = page.getByRole('combobox').first();
      await teacher.click();
      await page.getByRole('option').first().click();
      await shot(page, 'teachers');

      await openSettings(page);
      await shot(page, 'settings');
      await rulesShot(page);

      await page.goto(`${BASE}/#exams`);
      await page.getByRole('heading', { name: /Изпит/ }).first().waitFor();
      await shot(page, 'exams-staff');
      await proposalShot(page, dataset);
      await staff.close();
    }

    // The visitor: the public search, the timetables and the exams, without login.
    const visitor = await session(browser, false);
    const guest = await visitor.newPage();
    await guest.goto(`${BASE}/#search`);
    await guest.getByRole('heading', { name: 'Намерете своя разпис' }).waitFor();
    await guest.getByLabel('Факултетен номер').fill(exampleNumber());
    await guest.getByRole('button', { name: 'Покажи разписа' }).click();
    await guest.getByRole('region', { name: /^Разпис / }).first().waitFor();
    // The page opens on the week of today; the picture shows the second one, as the calendar does, on every day of the year.
    const week = guest.getByRole('region', { name: 'Учебна седмица' });
    while (!(await week.getByText(/^Седмица 2 /).isVisible())) await week.getByRole('button', { name: 'Предишна седмица' }).click();
    // The client scrolls to the result; go back up to the search card, so both the number and the result are seen.
    await guest.waitForTimeout(1000);
    await guest.getByRole('heading', { name: 'Намерете своя разпис' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot(guest, 'search');
    await guest.goto(`${BASE}/#timetables`);
    await guest.getByRole('region', { name: /^Разпис .+ курс група / }).first().waitFor();
    await shot(guest, 'timetables-visitor');
    await guest.goto(`${BASE}/#exams`);
    await guest.getByRole('heading', { name: /^Редовна сесия/ }).first().waitFor().catch(() => undefined);
    await shot(guest, 'exams-visitor');
    await guest.goto(`${BASE}/#generate`);
    await guest.getByLabel('Потребителско име').waitFor();
    await shot(guest, 'login');
    await visitor.close();
  } finally {
    await browser.close();
  }
  if (!visitorOnly) writeFileSync(join(root, 'thesis', 'data', '4.4-screens.txt'), [...shots.map((f) => f.slice(root.length + 1)), ...record].join('\n') + '\n');
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
