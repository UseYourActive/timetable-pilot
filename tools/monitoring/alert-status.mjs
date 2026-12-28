// The internal alert status (#317): which alerts of monitoring/prometheus/rules fire now, as JSON with their
// names only, for example {"alerts":["ExportServiceDown"]}. Labels, values and annotations of Prometheus stay
// out: they hold addresses (instance), paths and numbers of the system. Pending alerts (still within their
// waiting time) do not count. Usage: node tools/monitoring/alert-status.mjs [--prometheus <URL>] [--out <file>]
import { writeFileSync } from 'node:fs';

/** The name of an alert rule: letters only, so no address, user or number can be in it. */
export const ALERT_NAME = /^[A-Z][A-Za-z]*$/;

/**
 * @param {{status?: string, data?: {alerts?: {labels?: {alertname?: string}, state?: string}[]}}} answer
 *   the answer of Prometheus to GET /api/v1/alerts
 * @returns {{alerts: string[]}} the sorted names of the firing alerts, each once
 */
export function status(answer) {
  if (answer?.status !== 'success') throw new Error('Prometheus did not answer the alerts');
  const names = new Set();
  for (const a of answer.data?.alerts ?? []) {
    const name = a.labels?.alertname;
    // A name that is not a plain word is left out rather than published.
    if (a.state === 'firing' && typeof name === 'string' && ALERT_NAME.test(name)) names.add(name);
  }
  return { alerts: [...names].sort() };
}

async function main(args) {
  let prometheus = process.env.PROMETHEUS_URL ?? `http://127.0.0.1:${process.env.PROMETHEUS_PORT ?? '9090'}`;
  let out = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--prometheus') prometheus = args[++i];
    else if (args[i] === '--out') out = args[++i];
    else throw new Error(`unknown argument ${args[i]}`);
  }
  const res = await fetch(`${prometheus.replace(/\/$/, '')}/api/v1/alerts`);
  if (!res.ok) throw new Error(`Prometheus answers ${res.status}`);
  const json = `${JSON.stringify(status(await res.json()))}\n`;
  if (out) writeFileSync(out, json);
  process.stdout.write(json);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(2);
  });
}
