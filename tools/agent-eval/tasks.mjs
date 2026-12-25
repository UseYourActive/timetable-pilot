// Reads the example tasks: one folder per task under tasks/, each with a task.json.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function loadTasks(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(folder, d.name, 'task.json')))
    .map((d) => ({ id: d.name, dir: resolve(folder, d.name), ...JSON.parse(readFileSync(join(folder, d.name, 'task.json'), 'utf8')) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
