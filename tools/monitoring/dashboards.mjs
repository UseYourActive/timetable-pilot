#!/usr/bin/env node
// Check of the Grafana dashboards of #313 (monitoring/grafana/dashboards/*.json):
//  - every panel has a title, a unit and a description, and reads the provisioned data source;
//  - every metric a panel asks for is published by the application: it is in the names of /q/metrics
//    (a scrape in Prometheus text format, or Prometheus' list of names it scraped), or it is one of the
//    meters of docs/architecture/08-concepts.md that appear only at their first event (a failed export);
//  - with --data, every query of every panel returns at least one series from Prometheus.
// Usage:
//   node tools/monitoring/dashboards.mjs --metrics <file or URL> [--metrics ...]
//   node tools/monitoring/dashboards.mjs --prometheus http://localhost:9090 [--data]
// Exit 0 passed, 1 problems found (one per line on stderr).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const DASHBOARD_DIR = join(ROOT, 'monitoring/grafana/dashboards');
const CONCEPTS = join(ROOT, 'docs/architecture/08-concepts.md');
/** Data sources provisioned in monitoring/grafana/provisioning/datasources. */
const SOURCES = new Set(['prometheus', 'loki']);
/** Series Prometheus writes for every target itself, not read from /q/metrics. */
const PROMETHEUS_OWN = ['up', 'scrape_duration_seconds', 'scrape_samples_scraped'];

const KEYWORDS = new Set(['by', 'without', 'on', 'ignoring', 'group_left', 'group_right', 'bool', 'and', 'or', 'unless', 'offset', 'inf', 'nan']);

/** The metric names a PromQL expression reads. */
export function metricsOf(expr) {
  const plain = expr
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(by|without|on|ignoring|group_left|group_right)\s*\([^)]*\)/g, ' ')
    .replace(/\$\{?\w+\}?/g, ' ');
  const names = new Set();
  for (const m of plain.matchAll(/[A-Za-z_:][A-Za-z0-9_:]*(?=\s*(\()?)/g)) {
    if (m[1] || KEYWORDS.has(m[0].toLowerCase())) continue;
    const before = plain[m.index - 1];
    if (before && /[0-9.]/.test(before)) continue; // the exponent or unit of a number, 1e3 or 5m
    names.add(m[0]);
  }
  return [...names];
}

/** Metric names of a Prometheus text exposition (what /q/metrics answers). */
export function namesOfExposition(text) {
  const names = new Set();
  for (const line of text.split('\n')) {
    const m = /^([A-Za-z_:][A-Za-z0-9_:]*)(?:\{|\s)/.exec(line);
    if (m) names.add(m[1]);
  }
  return names;
}

/** The meters documented in the metric table of 08-concepts.md, as Prometheus names its series. */
export function documentedNames(markdown) {
  const names = new Set();
  for (const m of markdown.matchAll(/^\|\s*(?:server|export|auth|db|keycloak)\s*\|\s*`([a-z_]+)`\s*\|\s*(counter|timer|gauge)\s*\|/gm)) {
    const [, name, type] = m;
    if (type === 'timer') for (const s of ['_count', '_sum', '_max']) names.add(name + s);
    else names.add(name);
  }
  return names;
}

export function loadDashboards(dir = DASHBOARD_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => ({ file, dashboard: JSON.parse(readFileSync(join(dir, file), 'utf8')) }));
}

const panelsOf = (d) => (d.panels ?? []).flatMap((p) => (p.type === 'row' ? p.panels ?? [] : [p]));

/** Problems of the dashboards against the published names; an empty list means they pass. */
export function check(dashboards, published) {
  const problems = [];
  const uids = new Set();
  for (const { file, dashboard } of dashboards) {
    if (!dashboard.uid || !dashboard.title) problems.push(`${file}: the dashboard needs a uid and a title`);
    if (uids.has(dashboard.uid)) problems.push(`${file}: uid ${dashboard.uid} is used twice`);
    uids.add(dashboard.uid);
    for (const p of panelsOf(dashboard)) {
      const where = `${file}: panel ${p.id} "${p.title ?? ''}"`;
      if (!p.title?.trim()) problems.push(`${where} has no title`);
      if (!p.description?.trim()) problems.push(`${where} has no description`);
      if (!p.fieldConfig?.defaults?.unit) problems.push(`${where} has no unit`);
      if (!p.targets?.length) problems.push(`${where} has no query`);
      for (const t of p.targets ?? []) {
        const uid = t.datasource?.uid ?? p.datasource?.uid;
        if (!SOURCES.has(uid)) problems.push(`${where} reads the data source "${uid}", which is not provisioned`);
        for (const name of metricsOf(t.expr ?? '')) {
          if (!published.has(name)) problems.push(`${where} asks for ${name}, which the application does not publish`);
        }
      }
    }
  }
  return problems;
}

/** Replaces Grafana's variables so that Prometheus can run the query by itself. */
export const runnable = (expr) => expr.replace(/\$__rate_interval|\$__interval/g, '1m').replace(/\$__range/g, '1h');

/** Problems of the panels whose queries return no series from Prometheus. */
export async function emptyPanels(dashboards, prometheus, fetchJson = getJson) {
  const problems = [];
  for (const { file, dashboard } of dashboards) {
    for (const p of panelsOf(dashboard)) {
      for (const t of p.targets ?? []) {
        const answer = await fetchJson(`${prometheus}/api/v1/query?query=${encodeURIComponent(runnable(t.expr))}`);
        if (answer.status !== 'success') problems.push(`${file}: panel ${p.id} "${p.title}" query ${t.refId} fails: ${answer.error}`);
        else if (!answer.data.result.length) problems.push(`${file}: panel ${p.id} "${p.title}" query ${t.refId} is empty`);
      }
    }
  }
  return problems;
}

async function getJson(url) {
  const res = await fetch(url);
  return res.json();
}

async function readSource(source) {
  if (/^https?:/.test(source)) {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`${source} answers ${res.status}`);
    return res.text();
  }
  return readFileSync(source, 'utf8');
}

async function main(args) {
  const published = new Set([...PROMETHEUS_OWN, ...documentedNames(readFileSync(CONCEPTS, 'utf8'))]);
  let prometheus = null;
  let data = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--metrics') for (const n of namesOfExposition(await readSource(args[++i]))) published.add(n);
    else if (args[i] === '--prometheus') prometheus = args[++i].replace(/\/$/, '');
    else if (args[i] === '--data') data = true;
    else throw new Error(`unknown argument ${args[i]}`);
  }
  if (prometheus) {
    // The names Prometheus scraped from server, export, auth, Keycloak and the databases.
    const answer = await getJson(`${prometheus}/api/v1/label/__name__/values`);
    for (const n of answer.data) published.add(n);
  } else if (data) throw new Error('--data needs --prometheus');
  if (!prometheus && !args.includes('--metrics')) {
    throw new Error('give the names of /q/metrics with --metrics <file or URL> or --prometheus <URL>');
  }
  const dashboards = loadDashboards();
  const problems = check(dashboards, published);
  if (data) problems.push(...(await emptyPanels(dashboards, prometheus)));
  for (const p of problems) console.error(p);
  const panels = dashboards.reduce((n, { dashboard }) => n + panelsOf(dashboard).length, 0);
  if (!problems.length) console.log(`${dashboards.length} dashboards, ${panels} panels: every metric is published${data ? ' and every panel has data' : ''}`);
  return problems.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e.message);
      process.exit(2);
    },
  );
}
