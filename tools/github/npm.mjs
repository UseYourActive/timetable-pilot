// npm may only install what a lock file pins by hash (OpenSSF Scorecard, Pinned-Dependencies, #466): a version such
// as tool@1.2.3 says which release is wanted, only the hash says which content. `npm ci` checks every hash of the lock file.
import { execFileSync } from 'node:child_process';

/** The subcommands of npm that Scorecard reports, with their aliases and `add`; `npm ci` and `npm run` are fine. */
const INSTALL = /^(?:install|i|add|install-test|it|update|up|upgrade)$/i;

/** The npm commands of a workflow, action, script or Dockerfile that install without a lock file, as { line, command }. */
export function unpinnedNpm(text) {
  const found = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    if (/^\s*#/.test(lines[i])) continue;
    let whole = lines[i];
    while (/\\\s*$/.test(whole) && i + 1 < lines.length) whole = `${whole.replace(/\\\s*$/, '')} ${lines[++i].trim()}`;
    for (const part of whole.replace(/\s#.*$/, '').split(/&&|\|\|?|;|\$\(/)) {
      // Also through the wrapper of scripts/_lib.ps1 (Invoke-Npm install) or a variable ($npm install)
      const command = part.match(/(?:^|[\s"'/@(&{])((?:Invoke-|\$)?npm(?:\.cmd)?\s.*)$/i)?.[1].trim();
      if (!command) continue;
      const words = command.split(/\s+/).slice(1).map((w) => w.replace(/^[@("']+|["'),]+$/g, ''));
      // `npm run <script>` and `npm root` may carry any later word; an option may stand before the subcommand.
      if (words.some((w) => /^(?:ci|run|run-script|exec|test|root)$/.test(w))) continue;
      if (words.some((w) => INSTALL.test(w))) found.push({ line, command });
    }
  }
  return found;
}

/** The files git knows of whose commands are run: workflows, actions, scripts, Dockerfiles and cloud-init. */
export function commandFiles(cwd) {
  return execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8' })
    .split('\n')
    .filter((f) => /\.(?:ya?ml|sh|ps1)$|(^|\/)(?:Dockerfile|Containerfile)[^/]*$/.test(f));
}
