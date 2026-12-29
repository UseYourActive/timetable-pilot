// A page with planted faults goes through the same chain as the real pages (Chromium, DevTools port,
// `impeccable detect --cdp`, report.mjs) and must come out reported (#217). Needs the client packages and a
// browser: the job `design` of ci.yml installs both and runs this file first. Without them (its job
// `tools`) the test says so and is skipped.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { comment } from './report.mjs';
import { detect, launch } from './scan.mjs';

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
const browserPath = () => {
  try {
    return process.env.PLAYWRIGHT_CHROMIUM || createRequire(`${frontend}package.json`)('playwright').chromium.executablePath();
  } catch {
    return '';
  }
};
const ready = existsSync(`${frontend}node_modules/impeccable/package.json`) && existsSync(browserPath());

// About 120 characters a line in 960 px at 14 px: the hint of Настройки that #218 shortened (D4.2).
const LONG = 'Подсказката върви през цялата карта, вместо да спре на шестстотин и четиридесет пиксела, и окото губи началото на следващия ред. '.repeat(3);

const PLANTED = `<!doctype html><html lang="bg"><head><title>planted-fault</title></head>
<body style="margin:0;background:#ffffff;font-family:sans-serif">
<main style="padding:24px">
<div style="max-width:640px">
<h1 style="font-size:28px">Заглавие</h1>
<p style="color:#cccccc;font-size:16px">Бледосив текст върху бял фон, който почти не се чете на екрана на телефона.</p>
<p style="font-size:10px;color:#222">Твърде дребен текст на тялото, който се чете трудно от всеки потребител.</p>
</div>
<section style="max-width:640px;padding:16px;background:#ffffff;border:1px solid #d0d5dd;border-radius:4px">
<h2 style="font-size:18px">Външна карта</h2>
<div style="padding:16px;background:#ffffff;border:1px solid #d0d5dd;border-radius:4px">
<h3 style="font-size:16px">Вътрешна карта</h3>
<p style="font-size:16px;color:#222">Рамка в рамката за една и съща задача.</p>
</div>
</section>
<p style="width:960px;font-size:14px;color:#222">${LONG}</p>
</main></body></html>`;

test('a page with low contrast, tiny text, a nested card and too long lines is reported', { skip: ready ? false : 'needs frontend/node_modules and a Chromium (job design of ci.yml)', timeout: 180_000 }, async () => {
  const port = 9334;
  const browser = await launch(port);
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    await page.setContent(PLANTED);
    const findings = await detect(port, 'about:blank');
    const rules = findings.map((f) => f.antipattern);
    assert.ok(rules.includes('low-contrast'), `low contrast is found, got ${rules.join(', ')}`);
    assert.ok(rules.includes('tiny-text'), `tiny text is found, got ${rules.join(', ')}`);
    assert.ok(rules.includes('nested-cards'), `a card in a card is found, got ${rules.join(', ')}`);
    assert.ok(rules.includes('line-length'), `too long lines are found, got ${rules.join(', ')}`);
    const md = comment({ results: [{ page: 'planted', role: 'visitor', viewport: 'desktop', findings }] });
    assert.match(md, /`low-contrast` Low contrast text \| block \|/);
    assert.match(md, /#cccccc on #ffffff/);
    for (const rule of ['tiny-text', 'nested-cards', 'line-length']) assert.match(md, new RegExp(`\\| \`${rule}\` [^|]*\\| block \\|`));
  } finally {
    await browser.close();
  }
});
