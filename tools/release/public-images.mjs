// Can everybody pull the images of a version from ghcr.io without an account (#516)? release.yml asks this before
// latest moves; the servers and the readers of README.md pull without logging in.
// Usage: node tools/release/public-images.mjs ghcr.io/<owner>/<repo> <version>   exits 1 when one image is not public
// It sends no credentials: the only Authorization header is the anonymous token that ghcr.io itself hands out.
import { setTimeout as sleep } from 'node:timers/promises';

export const IMAGES = ['server', 'export', 'auth', 'client'];
const USAGE = 'Usage: node tools/release/public-images.mjs ghcr.io/<owner>/<repo> <version>';
const TRIES = 3;
const PAUSE_MS = 5_000;
const TIMEOUT_MS = 15_000;
const ACCEPT = 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json';

/** One try. @returns {Promise<{ state: 'public' | 'private' | 'silent', why: string }>} silent: no usable answer */
async function ask(path, version, fetch) {
  const get = (url, headers = {}) => fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  try {
    const login = await get(`https://ghcr.io/token?scope=repository:${path}:pull&service=ghcr.io`);
    if ([401, 403].includes(login.status)) return { state: 'private', why: `HTTP ${login.status} for the anonymous token` };
    if (login.status !== 200) return { state: 'silent', why: `HTTP ${login.status} for the anonymous token` };
    const { token } = await login.json();
    const manifest = await get(`https://ghcr.io/v2/${path}/manifests/${version}`, { Accept: ACCEPT, Authorization: `Bearer ${token}` });
    const why = `HTTP ${manifest.status} for the manifest`;
    if (manifest.status === 200) return { state: 'public', why };
    return { state: [401, 403, 404].includes(manifest.status) ? 'private' : 'silent', why };
  } catch (error) {
    return { state: 'silent', why: error.cause?.code ?? error.message };
  }
}

/** The answer for one image; an answer that stays away is asked for three times. */
export async function check(path, version, { fetch, pause }) {
  for (let tries = 1; ; tries++) {
    const answer = await ask(path, version, fetch);
    if (answer.state !== 'silent' || tries === TRIES) return answer;
    await pause();
  }
}

/** Checks every image, prints one line for each. @returns {Promise<number>} the exit code */
export async function main(args, { fetch = globalThis.fetch, pause = () => sleep(PAUSE_MS), log = console.log } = {}) {
  const [registry, version] = args;
  const [, owner, repo] = /^ghcr\.io\/([^/]+)\/([^/]+)$/.exec(registry?.toLowerCase() ?? '') ?? [];
  if (!repo || !version) {
    log(USAGE);
    return 1;
  }
  const states = await Promise.all(IMAGES.map(async (image) => {
    const { state, why } = await check(`${owner}/${repo}/${image}`, version, { fetch, pause });
    const name = `ghcr.io/${owner}/${repo}/${image}:${version}`;
    if (state === 'public') log(`${name}: public`);
    else if (state === 'silent') log(`${name}: no answer from ghcr.io after ${TRIES} tries (${why}); run it again later`);
    else log(`${name}: not public (${why}); make it public at https://github.com/users/${owner}/packages/container/${repo}%2F${image}/settings`);
    return state;
  }));
  if (states.includes('private')) log('What to do: docs/operations/server.md, "When the images of a release are not public"');
  return states.every((state) => state === 'public') ? 0 : 1;
}

if (process.argv[1]?.endsWith('public-images.mjs')) process.exitCode = await main(process.argv.slice(2));
